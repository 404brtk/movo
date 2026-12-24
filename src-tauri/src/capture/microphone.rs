use super::{CaptureError, Captures, Stream, blocking, platform, sink::Sink};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::{
    sync::{
        atomic::{AtomicUsize, Ordering},
        mpsc::{self, Receiver, RecvTimeoutError, Sender},
    },
    thread::{self, JoinHandle},
    time::Duration,
};
use tauri::{AppHandle, Manager};

const CHECK_INTERVAL: Duration = Duration::from_millis(100);
const REOPEN_INTERVAL: Duration = Duration::from_secs(1);
const SILENT_FOR: Duration = Duration::from_secs(1);

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq)]
pub struct Device {
    pub id: String,
    pub name: String,
}

#[derive(Clone, Debug, Deserialize, PartialEq)]
pub struct Choice {
    id: Option<String>,
}

pub struct Microphone {
    stop: Sender<()>,
    supervisor: JoinHandle<()>,
    sink: Sink,
    opened_at: Duration,
}

impl Microphone {
    pub fn open(choice: Choice, sink: Sink) -> Result<Self, CaptureError> {
        Self::supervised(sink, move |sink| {
            platform::start_microphone(choice.id.as_deref(), sink)
        })
    }

    pub(super) fn supervised(
        sink: Sink,
        mut open: impl FnMut(Sink) -> Result<Box<dyn Stream>, CaptureError> + Send + 'static,
    ) -> Result<Self, CaptureError> {
        let stream = open(sink.clone())?;
        let (stop, stopped) = mpsc::channel();
        let supervised = sink.clone();
        Ok(Self {
            stop,
            supervisor: thread::spawn(move || {
                supervise(
                    stream,
                    || {
                        let _ = supervised.interrupted();
                        open(supervised.clone())
                    },
                    &stopped,
                );
            }),
            sink,
            opened_at: platform::clock(),
        })
    }

    pub fn connected(&self) -> bool {
        let delivered = self.sink.delivered_at().max(self.opened_at);
        platform::clock().saturating_sub(delivered) < SILENT_FOR
    }

    pub fn stop(self) {
        drop(self.stop);
        if self.supervisor.join().is_err() {
            eprintln!("The microphone supervisor panicked.");
        }
    }
}

fn supervise(
    stream: Box<dyn Stream>,
    mut open: impl FnMut() -> Result<Box<dyn Stream>, CaptureError>,
    stopped: &Receiver<()>,
) {
    let mut current = Some(stream);
    let mut interval = CHECK_INTERVAL;
    while stopped.recv_timeout(interval) == Err(RecvTimeoutError::Timeout) {
        if current.as_ref().is_some_and(|stream| !stream.ended()) {
            continue;
        }
        if let Some(ended) = current.take() {
            close(ended);
        }
        match open() {
            Ok(stream) => {
                current = Some(stream);
                interval = CHECK_INTERVAL;
            }
            Err(error) => {
                if interval != REOPEN_INTERVAL {
                    eprintln!("Could not reopen the microphone: {error}");
                }
                interval = REOPEN_INTERVAL;
            }
        }
    }
    if let Some(stream) = current {
        close(stream);
    }
}

fn close(stream: Box<dyn Stream>) {
    if let Err(error) = stream.stop() {
        eprintln!("The microphone stopped with an error: {error}");
    }
}

#[derive(Default)]
pub struct PermissionRequests(AtomicUsize);

impl PermissionRequests {
    fn start(&self) -> PermissionRequest<'_> {
        self.0.fetch_add(1, Ordering::Relaxed);
        PermissionRequest(self)
    }

    pub fn pending(&self) -> bool {
        self.0.load(Ordering::Relaxed) > 0
    }
}

struct PermissionRequest<'a>(&'a PermissionRequests);

impl Drop for PermissionRequest<'_> {
    fn drop(&mut self) {
        self.0.0.fetch_sub(1, Ordering::Relaxed);
    }
}

pub async fn request_permission(app: &AppHandle) -> Result<(), CaptureError> {
    let captures = app.state::<Captures>();
    let _pending = captures.permission_requests.start();
    blocking(platform::request_microphone).await
}

#[tauri::command]
pub async fn capture_microphones() -> Result<Vec<Device>, Value> {
    let mut microphones = blocking(platform::microphones)
        .await
        .map_err(CaptureError::Failed)?;
    microphones.sort_by_key(|microphone| microphone.name.to_lowercase());
    Ok(microphones)
}

#[cfg(test)]
#[path = "../../../tests/unit/desktop/capture/microphone.rs"]
mod tests;
