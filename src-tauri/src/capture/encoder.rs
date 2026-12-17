use super::timeline::Timeline;
use std::{
    io::{self, BufWriter, Read, Write},
    path::Path,
    process::{Child, ChildStdin, Command, Stdio},
    sync::{
        Arc,
        atomic::{AtomicU32, Ordering},
        mpsc::{self, Receiver, SyncSender},
    },
    thread::{self, JoinHandle},
    time::{Duration, Instant},
};

const QUEUED_CHUNKS: usize = 512;
const SILENCE_BLOCK_FRAMES: u64 = 4_800;

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Format {
    pub rate: u32,
    pub channels: u16,
}

enum Message {
    Chunk { start: Duration, samples: Vec<f32> },
    Finish(Duration),
}

#[derive(Clone)]
pub struct Sink {
    sender: SyncSender<Message>,
    started: Instant,
    format: Format,
    peak: Arc<AtomicU32>,
}

impl Sink {
    #[cfg(windows)]
    pub fn started(&self) -> Instant {
        self.started
    }

    pub fn push_at(&self, start: Duration, samples: Vec<f32>) -> Result<(), String> {
        let peak = samples
            .iter()
            .fold(0f32, |peak, sample| peak.max(sample.abs()));
        self.peak.fetch_max(peak.to_bits(), Ordering::Relaxed);
        self.sender
            .send(Message::Chunk { start, samples })
            .map_err(|_| "The audio encoder stopped.".into())
    }

    pub fn push_arrived(&self, samples: Vec<f32>) -> Result<(), String> {
        let frames = samples.len() / usize::from(self.format.channels);
        let length = Duration::from_secs_f64(frames as f64 / f64::from(self.format.rate));
        self.push_at(self.started.elapsed().saturating_sub(length), samples)
    }
}

pub fn samples_from_le_bytes(bytes: &[u8]) -> Vec<f32> {
    bytes
        .as_chunks::<4>()
        .0
        .iter()
        .map(|sample| f32::from_le_bytes(*sample))
        .collect()
}

pub struct Encoder {
    sender: SyncSender<Message>,
    writer: JoinHandle<io::Result<()>>,
    child: Child,
    errors: JoinHandle<String>,
    started: Instant,
    peak: Arc<AtomicU32>,
}

impl Encoder {
    pub fn start(ffmpeg: &Path, output: &Path, format: Format) -> Result<(Self, Sink), String> {
        let mut command = Command::new(ffmpeg);
        command
            .args([
                "-hide_banner",
                "-nostdin",
                "-loglevel",
                "error",
                "-f",
                "f32le",
            ])
            .args(["-ar", &format.rate.to_string()])
            .args(["-ac", &format.channels.to_string(), "-i", "pipe:0"])
            .args(["-ac", &format.channels.min(2).to_string()])
            .args([
                "-c:a",
                "aac",
                "-b:a",
                "160k",
                "-movflags",
                "+faststart",
                "-y",
            ])
            .arg(output)
            .stdin(Stdio::piped())
            .stdout(Stdio::null())
            .stderr(Stdio::piped());
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            command.creation_flags(0x08000000);
        }
        let mut child = command
            .spawn()
            .map_err(|error| format!("Could not start FFmpeg. {error}"))?;
        let input = child.stdin.take().ok_or("FFmpeg has no input.")?;
        let mut stderr = child.stderr.take().ok_or("FFmpeg has no error output.")?;
        let errors = thread::spawn(move || {
            let mut text = String::new();
            let _ = stderr.read_to_string(&mut text);
            text
        });
        let (sender, receiver) = mpsc::sync_channel(QUEUED_CHUNKS);
        let writer = thread::spawn(move || write(input, receiver, format));
        let peak = Arc::new(AtomicU32::new(0));
        let started = Instant::now();
        let sink = Sink {
            sender: sender.clone(),
            started,
            format,
            peak: peak.clone(),
        };
        Ok((
            Self {
                sender,
                writer,
                child,
                errors,
                started,
                peak,
            },
            sink,
        ))
    }

    pub fn take_peak(&self) -> f32 {
        f32::from_bits(self.peak.swap(0, Ordering::Relaxed))
    }

    pub fn failed(&self) -> bool {
        self.writer.is_finished()
    }

    pub fn finish(mut self) -> Result<(), String> {
        let stopped = self.started.elapsed();
        let _ = self.sender.send(Message::Finish(stopped));
        drop(self.sender);
        let written = self.writer.join().map_err(|_| "The audio writer failed.")?;
        let status = self.child.wait().map_err(|error| error.to_string())?;
        let errors = self.errors.join().unwrap_or_default();
        match written {
            Ok(()) if status.success() => Ok(()),
            Ok(()) => Err(format!(
                "FFmpeg could not encode the capture. {}",
                errors.trim()
            )),
            Err(error) => Err(format!(
                "Could not write the capture. {error}. {}",
                errors.trim()
            )),
        }
    }

    pub fn abort(mut self) {
        if let Err(error) = self.child.kill() {
            eprintln!("Could not stop FFmpeg: {error}");
        }
        drop(self.sender);
        let _ = self.writer.join();
        let _ = self.child.wait();
    }
}

fn write(input: ChildStdin, messages: Receiver<Message>, format: Format) -> io::Result<()> {
    let mut output = BufWriter::new(input);
    let mut timeline = Timeline::new(format.rate);
    let channels = usize::from(format.channels);
    let frame_bytes = channels * size_of::<f32>();
    let silence = vec![0u8; SILENCE_BLOCK_FRAMES as usize * frame_bytes];
    let write_silence = |output: &mut BufWriter<ChildStdin>, mut frames: u64| {
        while frames > 0 {
            let count = frames.min(SILENCE_BLOCK_FRAMES);
            output.write_all(&silence[..count as usize * frame_bytes])?;
            frames -= count;
        }
        io::Result::Ok(())
    };
    for message in messages {
        match message {
            Message::Chunk { start, samples } => {
                write_silence(&mut output, timeline.place(start, samples.len() / channels))?;
                for sample in samples {
                    output.write_all(&sample.to_le_bytes())?;
                }
            }
            Message::Finish(stopped) => {
                write_silence(&mut output, timeline.finish(stopped))?;
                break;
            }
        }
    }
    output.flush()
}

#[cfg(test)]
#[path = "../../../tests/integration/desktop/capture/encoder.rs"]
mod tests;
