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
    preview.keep(replaced, microphone(&late));
    preview.keep(current, microphone(&kept));
    assert!(eventually(|| late.stopped()));
    assert!(!kept.stopped());
    preview.close();
    assert!(eventually(|| kept.stopped()));
}

#[test]
fn reports_the_loudest_sample_since_the_last_report_until_the_microphone_closes() {
    let (sender, messages) = mpsc::sync_channel(QUEUED_MESSAGES);
    let sink = Sink::new(sender, Input::Microphone, Arc::default());
    let format = Format {
        rate: 48_000,
        channels: 1,
    };
    sink.push_at(Duration::ZERO, format, vec![0.1, -0.6])
        .unwrap();
    sink.push_at(Duration::ZERO, format, vec![0.3]).unwrap();
    assert_eq!(next_peak(&messages), Some(0.6));
    assert_eq!(next_peak(&messages), Some(0.0));
    drop(sink);
    assert_eq!(next_peak(&messages), None);
}
