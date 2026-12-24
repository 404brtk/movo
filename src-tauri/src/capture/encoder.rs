use super::{
    mixer::{self, Layout, Levels, Meters, Mixer},
    sink::{Input, Message, QUEUED_MESSAGES, Sink},
    track::RATE,
};
use std::{
    io::{self, Read},
    path::Path,
    process::{Child, Command, Stdio},
    sync::{
        Arc,
        atomic::{AtomicBool, Ordering},
        mpsc::{self, SyncSender},
    },
    thread::{self, JoinHandle},
    time::Duration,
};

const MICROPHONE_TRACK: &str = "movo microphone";
const COMPUTER_TRACK: &str = "movo computer";
const MIX_AND_SOURCES: &str = "[0:a]asplit=3[sum][voice][played];\
    [sum]pan=stereo|c0=c0+c2|c1=c1+c2,alimiter=limit=0.95:level=disabled:latency=1[mix];\
    [voice]pan=mono|c0=c2[microphone];\
    [played]pan=mono|c0=0.5*c0+0.5*c1[computer]";

impl Layout {
    fn encode(self, command: &mut Command) {
        match self {
            Self::Computer => command.args(["-b:a", "160k"]),
            Self::Microphone => command.args(["-b:a", "96k"]),
            Self::ComputerAndMicrophone => command
                .args(["-filter_complex", MIX_AND_SOURCES])
                .args(["-map", "[mix]", "-b:a:0", "160k"])
                .args(["-disposition:a:0", "default"])
                .args(["-map", "[microphone]", "-map", "[computer]"])
                .args(["-b:a:1", "64k", "-b:a:2", "64k"])
                .args(["-disposition:a:1", "0", "-disposition:a:2", "0"])
                .arg("-metadata:s:a:1")
                .arg(format!("handler_name={MICROPHONE_TRACK}"))
                .arg("-metadata:s:a:2")
                .arg(format!("handler_name={COMPUTER_TRACK}")),
        };
    }
}

pub struct Encoder {
    sender: SyncSender<Message>,
    writer: JoinHandle<io::Result<()>>,
    child: Child,
    errors: JoinHandle<String>,
    meters: Arc<Meters>,
    overflowed: Arc<AtomicBool>,
}

impl Encoder {
    pub fn start(ffmpeg: &Path, output: &Path, layout: Layout) -> Result<Self, String> {
        let mut command = Command::new(ffmpeg);
        command
            .args(["-hide_banner", "-nostdin", "-loglevel", "error"])
            .args(["-f", "f32le", "-ar", &RATE.to_string()])
            .args(["-ac", &layout.channels().to_string(), "-i", "pipe:0"]);
        layout.encode(&mut command);
        command
            .args(["-c:a", "aac", "-movflags", "+faststart", "-y"])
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
        let (sender, receiver) = mpsc::sync_channel(QUEUED_MESSAGES);
        let meters = Arc::new(Meters::new(layout));
        let mixer = Mixer::new(meters.clone());
        let writer = thread::spawn(move || mixer::write(input, &receiver, mixer));
        Ok(Self {
            sender,
            writer,
            child,
            errors,
            meters,
            overflowed: Arc::default(),
        })
    }

    pub fn sink(&self, input: Input) -> Sink {
        Sink::new(self.sender.clone(), input, self.overflowed.clone())
    }

    pub fn begin(&self, origin: Duration) -> Result<(), String> {
        self.send(Message::Begin(origin))
    }

    pub fn mute(&self, at: Duration, muted: bool) -> Result<(), String> {
        self.send(Message::Mute { at, muted })
    }

    fn send(&self, message: Message) -> Result<(), String> {
        self.sender
            .try_send(message)
            .map_err(|_| "The audio encoder does not accept commands.".into())
    }

    pub fn take_levels(&self) -> Levels {
        self.meters.take()
    }

    pub fn failed(&self) -> bool {
        self.kept_up().is_err() || self.writer.is_finished()
    }

    pub fn kept_up(&self) -> Result<(), String> {
        if self.overflowed.load(Ordering::Relaxed) {
            return Err("The audio encoder could not keep up.".into());
        }
        Ok(())
    }

    pub fn end_at(&self, stopped: Duration) {
        let _ = self.sender.send(Message::End(stopped));
    }

    pub fn finish(mut self) -> Result<(), String> {
        let _ = self.sender.send(Message::Finish);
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

#[cfg(test)]
#[path = "../../../tests/integration/desktop/capture/encoder.rs"]
mod tests;
