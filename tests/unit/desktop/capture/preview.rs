use super::*;
use crate::capture::{
    Stream,
    fake_stream::{FakeStream, eventually},
    sink::Format,
};
use std::time::Duration;

fn microphone(stream: &FakeStream) -> Microphone {
    let (sender, _) = mpsc::sync_channel(QUEUED_MESSAGES);
    let stream = stream.clone();
    Microphone::supervised(
        Sink::new(sender, Input::Microphone, Arc::default()),
        move |_| Ok(Box::new(stream.clone()) as Box<dyn Stream>),
    )
    .unwrap()
}

#[test]
fn closes_a_microphone_that_opened_after_its_preview_was_replaced() {
    let preview = Preview::default();
    let replaced = preview.close();
    let current = preview.close();
    assert!(!preview.awaits(replaced) && preview.awaits(current));

    let [late, kept] = [FakeStream::default(), FakeStream::default()];
    assert!(!preview.keep(replaced, microphone(&late)));
    assert!(preview.keep(current, microphone(&kept)));
    assert!(eventually(|| late.stopped()));
    assert!(!kept.stopped());
    preview.close();
    assert!(eventually(|| kept.stopped()));
}

#[test]
fn shows_a_quiet_microphone_as_loud_as_it_is_recorded_until_it_closes() {
    let (sender, messages) = mpsc::sync_channel(QUEUED_MESSAGES);
    let sink = Sink::new(sender, Input::Microphone, Arc::default());
    let format = Format {
        rate: 48_000,
        channels: 1,
    };
    let quiet: Vec<f32> = (0..24_000)
        .map(|frame| (std::f32::consts::TAU * 200.0 * frame as f32 / 48_000.0).sin() * 0.02)
        .collect();
    let mut recorded = RecordedLevel::since(Duration::ZERO).unwrap();
    sink.push_at(Duration::ZERO, format, quiet).unwrap();
    let half_a_second = Duration::from_millis(500);
    let level = recorded.next(&messages, half_a_second).unwrap().unwrap();
    assert!(level > 0.04, "{level}");
    assert_eq!(recorded.next(&messages, half_a_second).unwrap(), Some(0.0));
    drop(sink);
    assert_eq!(recorded.next(&messages, half_a_second).unwrap(), None);
}
