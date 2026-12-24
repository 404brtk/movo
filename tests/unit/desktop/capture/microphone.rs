use super::*;
use crate::capture::{
    fake_stream::{FakeStream, eventually},
    sink::{Format, Input, QUEUED_MESSAGES},
};
use std::sync::{Arc, Mutex};

fn sink() -> Sink {
    let (sender, receiver) = mpsc::sync_channel(QUEUED_MESSAGES);
    std::mem::forget(receiver);
    Sink::new(sender, Input::Microphone, Arc::default())
}

type Openings = Arc<Mutex<Vec<Result<FakeStream, CaptureError>>>>;

fn opening(
    streams: Vec<Result<FakeStream, CaptureError>>,
) -> (Result<Microphone, CaptureError>, Openings) {
    let remaining = Arc::new(Mutex::new(streams));
    let openings = remaining.clone();
    let microphone = Microphone::supervised(sink(), move |_| {
        let next = openings.lock().unwrap().remove(0);
        next.map(|stream| Box::new(stream) as Box<dyn Stream>)
    });
    (microphone, remaining)
}

#[test]
fn a_microphone_that_cannot_open_at_the_start_reports_why() {
    let (microphone, _) = opening(vec![Err(CaptureError::MicrophoneDenied)]);
    assert_eq!(microphone.err(), Some(CaptureError::MicrophoneDenied));
}

#[test]
fn reopens_after_the_stream_ends_and_after_a_failed_attempt() {
    let [first, second] = [FakeStream::default(), FakeStream::default()];
    let (microphone, remaining) = opening(vec![
        Ok(first.clone()),
        Err(CaptureError::MicrophoneMissing),
        Ok(second.clone()),
    ]);
    let microphone = microphone.unwrap();
    assert!(!first.stopped());
    first.end();
    assert!(eventually(|| remaining.lock().unwrap().is_empty()));
    assert!(first.stopped() && !second.stopped());
    microphone.stop();
    assert!(second.stopped());
}

#[test]
fn stopping_does_not_wait_for_a_missing_microphone() {
    let first = FakeStream::default();
    let (microphone, remaining) = opening(vec![
        Ok(first.clone()),
        Err(CaptureError::MicrophoneMissing),
    ]);
    first.end();
    assert!(eventually(|| remaining.lock().unwrap().is_empty()));
    let started = platform::clock();
    microphone.unwrap().stop();
    assert!(platform::clock() - started < REOPEN_INTERVAL / 2);
}

#[test]
fn is_connected_only_while_sound_arrives() {
    let (microphone, _) = opening(vec![Ok(FakeStream::default())]);
    let mut microphone = microphone.unwrap();
    assert!(microphone.connected());
    microphone.opened_at = Duration::ZERO;
    assert!(!microphone.connected());
    let format = Format {
        rate: 48_000,
        channels: 1,
    };
    microphone
        .sink
        .push_arrived(format, vec![0.0; 480])
        .unwrap();
    assert!(microphone.connected());
}

#[test]
fn a_permission_request_is_pending_until_every_request_is_answered() {
    let requests = PermissionRequests::default();
    assert!(!requests.pending());
    let [first, second] = [requests.start(), requests.start()];
    drop(first);
    assert!(requests.pending());
    drop(second);
    assert!(!requests.pending());
}
