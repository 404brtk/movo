use super::*;
use crate::capture::sink::{Format, samples_from_le_bytes};

const COMFORT_NOISE: f32 = 0.03;
const ORIGIN: Duration = Duration::from_secs(100);

struct Session {
    mixer: Mixer,
    meters: Arc<Meters>,
    written: Vec<u8>,
}

impl Session {
    fn new(layout: Layout) -> Self {
        let meters = Arc::new(Meters::new(layout));
        let mut session = Self {
            mixer: Mixer::new(meters.clone()),
            meters,
            written: Vec::new(),
        };
        session.receive(Message::Begin(ORIGIN));
        session
    }

    fn receive(&mut self, message: Message) {
        self.mixer.receive(message, &mut self.written).unwrap();
    }

    fn hear(&mut self, input: Input, from: u64, to: u64) {
        self.hear_at(0.5, input, from, to);
    }

    fn hear_at(&mut self, loudness: f32, input: Input, from: u64, to: u64) {
        let channels = if input == Input::Computer { 2 } else { 1 };
        let format = Format {
            rate: RATE,
            channels,
        };
        for start in (from..to).step_by(10) {
            self.receive(Message::Heard(
                input,
                Sound::Chunk {
                    start: at(start),
                    format,
                    samples: vec![loudness; FRAME * usize::from(channels)],
                },
            ));
        }
    }

    fn advance(&mut self, now: u64) {
        self.mixer.advance(at(now), &mut self.written).unwrap();
    }

    fn finish(&mut self, stopped: u64) {
        self.receive(Message::End(at(stopped)));
        self.receive(Message::Finish);
    }

    fn channel(&self, index: usize) -> Vec<f32> {
        samples_from_le_bytes(&self.written)
            .into_iter()
            .skip(index)
            .step_by(self.meters.layout.channels())
            .collect()
    }

    fn milliseconds(&self) -> usize {
        self.channel(0).len() / 48
    }
}

fn at(milliseconds: u64) -> Duration {
    ORIGIN + Duration::from_millis(milliseconds)
}

fn between(samples: &[f32], from: usize, to: usize) -> &[f32] {
    &samples[from * 48..to * 48]
}

fn silent(samples: &[f32]) -> bool {
    peak(samples) == 0.0
}

#[test]
fn waits_for_both_streams_and_for_the_reference_that_precedes_the_microphone() {
    let mut session = Session::new(Layout::ComputerAndMicrophone);
    session.hear(Input::Microphone, 0, 500);
    session.advance(500);
    assert_eq!(session.milliseconds(), 0);
    session.hear(Input::Computer, 0, 500);
    session.advance(500);
    assert_eq!(session.milliseconds(), 450);
}

#[test]
fn a_stalled_stream_becomes_silence_after_a_second_without_blocking_the_other() {
    let mut session = Session::new(Layout::ComputerAndMicrophone);
    session.hear(Input::Computer, 0, 3_000);
    session.advance(2_500);
    assert_eq!(session.milliseconds(), 1_510);
    assert!(peak(between(&session.channel(0), 100, 1_500)) > 0.49);
    assert!(peak(&session.channel(2)) < COMFORT_NOISE);
}

#[test]
fn late_sound_for_written_positions_is_dropped() {
    let mut session = Session::new(Layout::Microphone);
    session.advance(2_000);
    assert_eq!(session.milliseconds(), 1_010);
    session.hear(Input::Microphone, 500, 2_000);
    session.advance(2_000);
    let microphone = session.channel(0);
    assert!(silent(between(&microphone, 0, 1_010)));
    assert!(peak(between(&microphone, 1_010, 1_050)) > 0.49);
    assert!(session.milliseconds() >= 1_980);
}

#[test]
fn a_silent_computer_does_not_wait_for_the_deadline() {
    let mut session = Session::new(Layout::ComputerAndMicrophone);
    session.hear(Input::Microphone, 0, 300);
    session.receive(Message::Heard(
        Input::Computer,
        Sound::Silence { until: at(300) },
    ));
    session.advance(300);
    assert_eq!(session.milliseconds(), 260);
    assert!(silent(&session.channel(0)));
    assert!(peak(&session.channel(2)) > 0.0);
}

#[test]
fn mute_silences_the_muted_part_and_the_frames_delayed_by_voice_processing() {
    let mut session = Session::new(Layout::Microphone);
    session.hear(Input::Microphone, 0, 1_000);
    for (moment, muted) in [(305, true), (605, false)] {
        session.receive(Message::Mute {
            at: at(moment),
            muted,
        });
    }
    session.advance(1_000);
    let microphone = session.channel(0);
    assert!(!silent(between(&microphone, 290, 300)));
    assert!(silent(between(&microphone, 300, 630)));
    assert!(!silent(between(&microphone, 630, 640)));
}

#[test]
fn mute_covers_a_voice_that_follows_a_short_unreported_gap() {
    let mut session = Session::new(Layout::Microphone);
    session.hear_at(0.0, Input::Microphone, 0, 300);
    session.hear_at(0.0, Input::Microphone, 450, 600);
    session.receive(Message::Mute {
        at: at(600),
        muted: true,
    });
    session.hear(Input::Microphone, 600, 1_000);
    session.advance(1_000);
    assert!(peak(&session.channel(0)) < COMFORT_NOISE);
}

#[test]
fn mute_keeps_the_computer_sound_and_empties_the_microphone_meter() {
    let mut session = Session::new(Layout::ComputerAndMicrophone);
    session.receive(Message::Mute {
        at: at(0),
        muted: true,
    });
    session.hear(Input::Microphone, 0, 500);
    session.hear(Input::Computer, 0, 500);
    session.advance(500);
    assert!(silent(&session.channel(2)));
    let levels = session.meters.take();
    assert!(levels.computer.unwrap() > 0.49);
    assert_eq!(levels.microphone, Some(0.0));
    assert_eq!(session.meters.take().computer, Some(0.0));
}

#[test]
fn reports_no_level_for_an_input_that_is_not_recorded() {
    let levels = |layout| Meters::new(layout).take();
    assert_eq!(
        serde_json::to_value(levels(Layout::Computer)).unwrap(),
        serde_json::json!({"computer": 0.0, "microphone": null})
    );
    assert_eq!(levels(Layout::Microphone).computer, None);
}

#[test]
fn stopping_writes_everything_heard_until_then_and_nothing_later() {
    let mut session = Session::new(Layout::ComputerAndMicrophone);
    session.hear(Input::Computer, 0, 1_200);
    session.hear(Input::Microphone, 0, 700);
    session.finish(1_000);
    assert_eq!(session.milliseconds(), 1_000);
    assert!(peak(between(&session.channel(0), 990, 1_000)) > 0.49);
    assert!(peak(between(&session.channel(2), 800, 1_000)) < COMFORT_NOISE);
}

#[test]
fn sound_that_arrives_while_the_streams_close_is_not_recorded() {
    let mut session = Session::new(Layout::Microphone);
    session.hear(Input::Microphone, 0, 500);
    session.receive(Message::End(at(505)));
    session.hear(Input::Microphone, 500, 900);
    session.advance(900);
    session.receive(Message::Finish);
    assert_eq!(session.milliseconds(), 500);
}

#[test]
fn sound_from_before_the_session_is_not_recorded() {
    let mut session = Session::new(Layout::Microphone);
    session.mixer.origin = None;
    session.hear(Input::Microphone, 0, 100);
    session.receive(Message::Begin(at(100)));
    session.hear(Input::Microphone, 100, 200);
    session.finish(200);
    let microphone = session.channel(0);
    assert_eq!(microphone.len(), 100 * 48);
    assert!(peak(between(&microphone, 0, 10)) > 0.49);
}
