use super::{
    platform,
    sink::{Input, Message, Sound},
    track::{RATE, Track},
    voice::{DELAY_FRAMES, FRAME, LEAD_FRAMES, VoiceProcessing},
};
use serde::Serialize;
use std::{
    collections::VecDeque,
    io::{self, BufWriter, Write},
    sync::{
        Arc,
        atomic::{AtomicU32, Ordering},
        mpsc::{Receiver, RecvTimeoutError},
    },
    time::Duration,
};

const WAKE_INTERVAL: Duration = Duration::from_millis(100);
const DEADLINE: i64 = RATE as i64;
const FRAME_LENGTH: i64 = FRAME as i64;
const LEAD: i64 = LEAD_FRAMES as i64 * FRAME_LENGTH;
const DELAY: i64 = DELAY_FRAMES as i64 * FRAME_LENGTH;

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Layout {
    Computer,
    Microphone,
    ComputerAndMicrophone,
}

impl Layout {
    pub fn channels(self) -> usize {
        match self {
            Self::Microphone => 1,
            Self::Computer => 2,
            Self::ComputerAndMicrophone => 3,
        }
    }
}

#[derive(Clone, Copy, Debug, Serialize, PartialEq)]
pub struct Levels {
    pub computer: Option<f32>,
    pub microphone: Option<f32>,
}

#[derive(Default)]
struct Peak(AtomicU32);

impl Peak {
    fn raise(&self, samples: &[f32]) {
        self.0.fetch_max(peak(samples).to_bits(), Ordering::Relaxed);
    }

    fn take(&self) -> f32 {
        f32::from_bits(self.0.swap(0, Ordering::Relaxed))
    }
}

pub fn peak(samples: &[f32]) -> f32 {
    samples
        .iter()
        .fold(0.0, |peak, sample| peak.max(sample.abs()))
}

pub struct Meters {
    layout: Layout,
    computer: Peak,
    microphone: Peak,
}

impl Meters {
    pub fn new(layout: Layout) -> Self {
        Self {
            layout,
            computer: Peak::default(),
            microphone: Peak::default(),
        }
    }

    pub fn take(&self) -> Levels {
        Levels {
            computer: (self.layout != Layout::Microphone).then(|| self.computer.take()),
            microphone: (self.layout != Layout::Computer).then(|| self.microphone.take()),
        }
    }
}

#[derive(Default)]
struct Mute {
    active: bool,
    covered_until: i64,
    changes: VecDeque<(f64, bool)>,
}

impl Mute {
    fn covers_delayed_frame_until(&mut self, end: i64) -> bool {
        let mut covered = self.active;
        while let Some((_, muted)) = self
            .changes
            .pop_front_if(|(position, _)| *position < end as f64)
        {
            covered |= muted;
            self.active = muted;
        }
        if covered {
            self.covered_until = end + DELAY;
        }
        end <= self.covered_until
    }
}

pub struct Mixer {
    computer: Option<Track>,
    microphone: Option<Track>,
    voice: Option<VoiceProcessing>,
    mute: Mute,
    meters: Arc<Meters>,
    origin: Option<Duration>,
    position: i64,
    end: Option<i64>,
    late: bool,
}

impl Mixer {
    pub fn new(meters: Arc<Meters>) -> Self {
        let layout = meters.layout;
        let voice = match layout {
            Layout::Computer => None,
            Layout::Microphone => Some(VoiceProcessing::new(false)),
            Layout::ComputerAndMicrophone => Some(VoiceProcessing::new(true)),
        };
        Self {
            computer: (layout != Layout::Microphone).then(|| Track::new(2)),
            microphone: (layout != Layout::Computer).then(|| Track::new(1)),
            voice,
            mute: Mute::default(),
            meters,
            origin: None,
            position: 0,
            end: None,
            late: false,
        }
    }

    pub fn receive(&mut self, message: Message, output: &mut impl Write) -> io::Result<()> {
        match message {
            Message::Begin(origin) => self.origin = Some(origin),
            Message::Heard(input, sound) => self.hear(input, sound).map_err(io::Error::other)?,
            Message::Mute { at, muted } => {
                if let Some(origin) = self.origin {
                    self.mute.changes.push_back((position(at, origin), muted));
                    if let Some(track) = &mut self.microphone {
                        track.interrupt().map_err(io::Error::other)?;
                    }
                }
            }
            Message::End(stopped) => {
                self.end = self
                    .origin
                    .map(|origin| position(stopped, origin).round() as i64);
            }
            Message::Finish => self.finish(output)?,
        }
        Ok(())
    }

    fn hear(&mut self, input: Input, sound: Sound) -> Result<(), String> {
        let Some(origin) = self.origin else {
            return Ok(());
        };
        let track = match input {
            Input::Computer => &mut self.computer,
            Input::Microphone => &mut self.microphone,
        }
        .as_mut()
        .expect("Only recorded inputs deliver sound");
        match sound {
            Sound::Chunk {
                start,
                format,
                samples,
            } => track.push(position(start, origin), format, &samples),
            Sound::Silence { until } => track.silent_until(position(until, origin)),
            Sound::Interruption => track.interrupt(),
        }
    }

    fn reached(&self) -> i64 {
        let lead = if self.voice.is_some() { LEAD } else { 0 };
        let computer = self.computer.iter().map(|track| track.end() - lead);
        let microphone = self.microphone.iter().map(Track::end);
        computer.chain(microphone).min().unwrap_or(0)
    }

    pub fn advance(&mut self, now: Duration, output: &mut impl Write) -> io::Result<()> {
        let Some(origin) = self.origin else {
            return Ok(());
        };
        let overdue = position(now, origin) as i64 - DEADLINE;
        while self.end.is_none_or(|end| self.precedes(end)) {
            let late = self.reached() < self.position + FRAME_LENGTH;
            if late && self.position > overdue {
                return Ok(());
            }
            if late && !self.late {
                eprintln!("An audio stream is more than a second late and records as silence.");
            }
            self.late = late;
            self.emit(output)?;
        }
        Ok(())
    }

    fn precedes(&self, end: i64) -> bool {
        self.position + FRAME_LENGTH <= end
    }

    fn finish(&mut self, output: &mut impl Write) -> io::Result<()> {
        let Some(end) = self.end else {
            return Ok(());
        };
        for track in self.computer.iter_mut().chain(&mut self.microphone) {
            track.interrupt().map_err(io::Error::other)?;
        }
        while self.precedes(end) {
            self.emit(output)?;
        }
        Ok(())
    }

    fn emit(&mut self, output: &mut impl Write) -> io::Result<()> {
        let next = self.position + FRAME_LENGTH;
        let mut computer = [0.0; 2 * FRAME];
        let mut microphone = [0.0; FRAME];
        if let Some(track) = &self.computer {
            track.copy_from(self.position, &mut computer);
        }
        if let Some(track) = &self.microphone {
            track.copy_from(self.position, &mut microphone);
        }
        if let Some(voice) = &mut self.voice {
            if let Some(reference) = &self.computer {
                let mut ahead = [0.0; 2 * FRAME];
                if self.position == 0 {
                    for start in (0..LEAD).step_by(FRAME) {
                        reference.copy_from(start, &mut ahead);
                        voice.expect_echo_of(&ahead);
                        voice.clean(&mut [0.0; FRAME]);
                    }
                }
                reference.copy_from(self.position + LEAD, &mut ahead);
                voice.expect_echo_of(&ahead);
            }
            voice.clean(&mut microphone);
        }
        if self.mute.covers_delayed_frame_until(next) {
            microphone.fill(0.0);
        }
        self.meters.computer.raise(&computer);
        self.meters.microphone.raise(&microphone);
        match self.meters.layout {
            Layout::Computer => write_samples(output, &computer)?,
            Layout::Microphone => write_samples(output, &microphone)?,
            Layout::ComputerAndMicrophone => {
                for ([left, right], voice) in computer.as_chunks::<2>().0.iter().zip(microphone) {
                    write_samples(output, &[*left, *right, voice])?;
                }
            }
        }
        for track in self.computer.iter_mut().chain(&mut self.microphone) {
            track.drop_before(next);
        }
        self.position = next;
        Ok(())
    }
}

fn position(moment: Duration, origin: Duration) -> f64 {
    let seconds = match moment.checked_sub(origin) {
        Some(after) => after.as_secs_f64(),
        None => -(origin - moment).as_secs_f64(),
    };
    seconds * f64::from(RATE)
}

fn write_samples(output: &mut impl Write, samples: &[f32]) -> io::Result<()> {
    samples
        .iter()
        .try_for_each(|sample| output.write_all(&sample.to_le_bytes()))
}

pub fn write(input: impl Write, messages: &Receiver<Message>, mut mixer: Mixer) -> io::Result<()> {
    let mut output = BufWriter::new(input);
    loop {
        let first = messages.recv_timeout(WAKE_INTERVAL);
        if matches!(first, Err(RecvTimeoutError::Disconnected)) {
            break;
        }
        let now = platform::clock();
        for message in first.into_iter().chain(messages.try_iter()) {
            let finished = matches!(message, Message::Finish);
            mixer.receive(message, &mut output)?;
            if finished {
                return output.flush();
            }
        }
        mixer.advance(now, &mut output)?;
    }
    output.flush()
}

#[cfg(test)]
#[path = "../../../tests/unit/desktop/capture/mixer.rs"]
mod tests;
