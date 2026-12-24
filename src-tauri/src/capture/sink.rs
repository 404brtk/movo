use super::platform;
use std::{
    sync::{
        Arc,
        atomic::{AtomicBool, AtomicU64, Ordering},
        mpsc::{SyncSender, TrySendError},
    },
    time::Duration,
};

pub const QUEUED_MESSAGES: usize = 1_024;

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Format {
    pub rate: u32,
    pub channels: u16,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Input {
    Computer,
    Microphone,
}

pub enum Sound {
    Chunk {
        start: Duration,
        format: Format,
        samples: Vec<f32>,
    },
    Silence {
        until: Duration,
    },
    Interruption,
}

pub enum Message {
    Begin(Duration),
    Heard(Input, Sound),
    Mute { at: Duration, muted: bool },
    End(Duration),
    Finish,
}

#[derive(Clone)]
pub struct Sink {
    sender: SyncSender<Message>,
    input: Input,
    overflowed: Arc<AtomicBool>,
    delivered_at: Arc<AtomicU64>,
}

impl Sink {
    pub fn new(sender: SyncSender<Message>, input: Input, overflowed: Arc<AtomicBool>) -> Self {
        Self {
            sender,
            input,
            overflowed,
            delivered_at: Arc::default(),
        }
    }

    pub fn push_at(
        &self,
        start: Duration,
        format: Format,
        samples: Vec<f32>,
    ) -> Result<(), String> {
        self.delivered_at
            .store(platform::clock().as_nanos() as u64, Ordering::Relaxed);
        self.send(Sound::Chunk {
            start,
            format,
            samples,
        })
    }

    pub fn push_arrived(&self, format: Format, samples: Vec<f32>) -> Result<(), String> {
        let frames = samples.len() / usize::from(format.channels);
        let length = Duration::from_secs_f64(frames as f64 / f64::from(format.rate));
        self.push_at(platform::clock().saturating_sub(length), format, samples)
    }

    #[cfg_attr(not(windows), expect(dead_code))]
    pub fn silent_until(&self, until: Duration) -> Result<(), String> {
        self.send(Sound::Silence { until })
    }

    pub fn interrupted(&self) -> Result<(), String> {
        self.send(Sound::Interruption)
    }

    pub fn delivered_at(&self) -> Duration {
        Duration::from_nanos(self.delivered_at.load(Ordering::Relaxed))
    }

    fn send(&self, sound: Sound) -> Result<(), String> {
        self.sender
            .try_send(Message::Heard(self.input, sound))
            .map_err(|error| match error {
                TrySendError::Full(_) => {
                    self.overflowed.store(true, Ordering::Relaxed);
                    "The audio encoder cannot keep up.".into()
                }
                TrySendError::Disconnected(_) => "The audio encoder stopped.".into(),
            })
    }
}

#[cfg(any(not(target_os = "macos"), test))]
pub fn samples_from_le_bytes(bytes: &[u8]) -> Vec<f32> {
    bytes
        .as_chunks::<4>()
        .0
        .iter()
        .map(|sample| f32::from_le_bytes(*sample))
        .collect()
}

#[cfg(test)]
#[path = "../../../tests/unit/desktop/capture/sink.rs"]
mod tests;
