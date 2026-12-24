use super::Stream;
use std::{
    sync::{
        Arc,
        atomic::{AtomicBool, Ordering},
    },
    thread,
    time::{Duration, Instant},
};

#[derive(Clone, Default)]
pub struct FakeStream {
    ended: Arc<AtomicBool>,
    stopped: Arc<AtomicBool>,
}

impl FakeStream {
    pub fn end(&self) {
        self.ended.store(true, Ordering::Relaxed);
    }

    pub fn stopped(&self) -> bool {
        self.stopped.load(Ordering::Relaxed)
    }
}

impl Stream for FakeStream {
    fn ended(&self) -> bool {
        self.ended.load(Ordering::Relaxed)
    }

    fn stop(self: Box<Self>) -> Result<(), String> {
        self.stopped.store(true, Ordering::Relaxed);
        Ok(())
    }
}

pub fn eventually(condition: impl Fn() -> bool) -> bool {
    let started = Instant::now();
    while started.elapsed() < Duration::from_secs(10) {
        if condition() {
            return true;
        }
        thread::sleep(Duration::from_millis(5));
    }
    false
}
