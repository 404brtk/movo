use super::*;
use crate::capture::{Kind, MicrophoneStatus};
use serde_json::json;

#[test]
fn delivers_a_startup_request_once_even_if_navigation_starts_after_it() {
    let panel = CapturePanel::default();
    assert!(!panel.request());
    panel.loading();
    assert!(!panel.request());
    assert!(panel.ready());
    assert!(!panel.ready());
    assert!(panel.request());
    panel.loading();
    assert!(!panel.ready());
    assert!(panel.request());
}

fn recording_with(microphone: bool) -> Status {
    Status::Recording {
        kind: Kind::System,
        title: "Call".into(),
        source: None,
        started_at: 1,
        pauses_playback: false,
        microphone: microphone.then_some(MicrophoneStatus {
            muted: false,
            connected: true,
        }),
    }
}

fn recording() -> Status {
    recording_with(false)
}

#[test]
fn widens_the_pill_for_the_mute_button_of_a_microphone() {
    assert_eq!(pill_width(&recording()), PILL_WIDTH);
    assert_eq!(
        pill_width(&recording_with(true)),
        PILL_WIDTH_WITH_MICROPHONE
    );
}

#[test]
fn shows_the_recording_pill_only_while_movo_is_not_in_front() {
    for current in [Mode::Hidden, Mode::Picker, Mode::Pill] {
        assert_eq!(next_mode(current, &recording(), true, false), Mode::Pill);
        assert_eq!(next_mode(current, &recording(), true, true), Mode::Hidden);
        assert_eq!(next_mode(current, &recording(), false, false), Mode::Hidden);
    }
    let saving = Status::Saving {
        title: "Call".into(),
        pauses_playback: false,
    };
    assert_eq!(next_mode(Mode::Pill, &saving, true, false), Mode::Pill);
}

#[test]
fn keeps_an_open_picker_until_the_capture_records_and_never_opens_it_by_itself() {
    let starting = Status::Starting {
        pauses_playback: false,
    };
    assert_eq!(
        next_mode(Mode::Picker, &Status::Idle, true, false),
        Mode::Picker
    );
    assert_eq!(next_mode(Mode::Picker, &starting, true, true), Mode::Picker);
    assert_eq!(
        next_mode(Mode::Hidden, &Status::Idle, true, false),
        Mode::Hidden
    );
    assert_eq!(
        next_mode(Mode::Pill, &Status::Idle, true, false),
        Mode::Hidden
    );
    let failed = Status::Failed {
        title: "Call".into(),
        error: json!({}),
        retryable: true,
    };
    assert_eq!(next_mode(Mode::Pill, &failed, true, false), Mode::Hidden);
    assert_eq!(next_mode(Mode::Picker, &failed, true, false), Mode::Hidden);
}

#[test]
fn lets_a_failed_transition_be_tried_again() {
    assert_eq!(
        settled_mode(Mode::Hidden, Mode::Pill, true, false),
        Mode::Pill
    );
    assert_eq!(
        settled_mode(Mode::Picker, Mode::Pill, false, true),
        Mode::Hidden
    );
    assert_eq!(
        settled_mode(Mode::Hidden, Mode::Picker, false, false),
        Mode::Hidden
    );
    assert_eq!(
        settled_mode(Mode::Pill, Mode::Hidden, false, false),
        Mode::Pill
    );
    for previous in [Mode::Hidden, Mode::Picker] {
        assert_ne!(settled_mode(previous, Mode::Pill, false, false), Mode::Pill);
    }
}
