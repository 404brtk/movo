use super::*;
use std::sync::mpsc::{self, Receiver};

const FORMAT: Format = Format {
    rate: 48_000,
    channels: 2,
};

fn sink(capacity: usize) -> (Sink, Receiver<Message>, Arc<AtomicBool>) {
    let (sender, receiver) = mpsc::sync_channel(capacity);
    let overflowed = Arc::<AtomicBool>::default();
    let sink = Sink::new(sender, Input::Computer, overflowed.clone());
    (sink, receiver, overflowed)
}

#[test]
fn a_full_queue_fails_at_once_and_is_reported() {
    let (sink, _receiver, overflowed) = sink(1);
    sink.push_arrived(FORMAT, vec![0.0; 960]).unwrap();
    assert!(!overflowed.load(Ordering::Relaxed));
    assert!(sink.push_arrived(FORMAT, vec![0.0; 960]).is_err());
    assert!(overflowed.load(Ordering::Relaxed));
}

#[test]
fn a_stopped_encoder_is_an_error_but_not_an_overflow() {
    let (sink, receiver, overflowed) = sink(1);
    drop(receiver);
    assert!(sink.push_arrived(FORMAT, vec![0.0; 960]).is_err());
    assert!(!overflowed.load(Ordering::Relaxed));
}

#[test]
fn a_chunk_without_a_timestamp_starts_its_own_length_before_its_arrival() {
    let (sink, receiver, _) = sink(1);
    let earliest = platform::clock();
    sink.push_arrived(FORMAT, vec![0.0; 9_600]).unwrap();
    let latest = platform::clock();
    let Ok(Message::Heard(Input::Computer, Sound::Chunk { start, .. })) = receiver.try_recv()
    else {
        panic!("A computer chunk");
    };
    let arrived = start + Duration::from_millis(100);
    assert!((earliest..=latest).contains(&arrived));
    assert!((earliest..=latest).contains(&sink.delivered_at()));
}
