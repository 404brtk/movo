use std::time::Duration;

const ALLOWED_GAP: Duration = Duration::from_millis(200);

pub struct Timeline {
    rate: u32,
    end: Duration,
}

impl Timeline {
    pub fn new(rate: u32) -> Self {
        Self {
            rate,
            end: Duration::ZERO,
        }
    }

    pub fn place(&mut self, start: Duration, frames: usize) -> u64 {
        let silence = self.silence_until(start);
        self.end = start + self.duration(frames);
        silence
    }

    pub fn finish(&mut self, stopped: Duration) -> u64 {
        let silence = self.silence_until(stopped);
        self.end = self.end.max(stopped);
        silence
    }

    fn silence_until(&self, moment: Duration) -> u64 {
        match moment.checked_sub(self.end) {
            Some(gap) if gap > ALLOWED_GAP => {
                (gap.as_nanos() * u128::from(self.rate) / 1_000_000_000) as u64
            }
            _ => 0,
        }
    }

    fn duration(&self, frames: usize) -> Duration {
        Duration::from_secs_f64(frames as f64 / f64::from(self.rate))
    }
}

#[cfg(test)]
#[path = "../../../tests/unit/desktop/capture/timeline.rs"]
mod tests;
