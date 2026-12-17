use super::*;

#[test]
fn accepts_only_titles_that_make_a_valid_file_name() {
    assert!(valid_title("Spotify 16.12.2026, 14:30"));
    assert!(valid_title(&"a".repeat(MAX_TITLE_CHARS)));
    for title in ["", " padded", "trailing ", "a/b", "a\\b", "line\nbreak"] {
        assert!(!valid_title(title), "{title:?}");
    }
    assert!(!valid_title(&"a".repeat(MAX_TITLE_CHARS + 1)));
}

#[test]
fn reports_each_phase_as_a_tagged_status() {
    assert_eq!(
        serde_json::to_value(Status::Recording {
            title: "Call".into(),
            source: None,
            started_at: 5,
            pauses_playback: true,
        })
        .unwrap(),
        json!({
            "state": "recording",
            "title": "Call",
            "source": null,
            "startedAt": 5,
            "pausesPlayback": true
        })
    );
    assert_eq!(
        serde_json::to_value(Status::Failed {
            title: "Call".into(),
            error: failure("captureFailed"),
            retryable: true,
        })
        .unwrap(),
        json!({"state": "failed", "title": "Call", "retryable": true, "error": {
            "code": "captureFailed",
            "error": "Could not capture the audio. Try again."
        }})
    );
    assert_eq!(
        serde_json::to_value(Status::Idle).unwrap(),
        json!({"state": "idle"})
    );
}

#[test]
fn every_capture_failure_carries_its_shared_diagnostic() {
    for code in [
        "captureFailed",
        "captureBusy",
        "captureTitle",
        "captureMissing",
    ] {
        assert!(
            failure(code)["error"]
                .as_str()
                .is_some_and(|text| !text.is_empty())
        );
    }
}

fn details() -> Details {
    Details {
        id: "capture".into(),
        title: "Call".into(),
        source: None,
        started_at: 0,
        transcribe: false,
        tag_ids: Vec::new(),
        pauses_playback: true,
    }
}

fn captures(phase: Phase) -> Captures {
    Captures {
        directory: PathBuf::new(),
        phase: Mutex::new(phase),
    }
}

fn failed_phase(path: Option<PathBuf>) -> Phase {
    Phase::Failed {
        details: details(),
        path,
        error: failure("captureFailed"),
    }
}

fn status(captures: &Captures) -> Status {
    captures.phase.lock().unwrap().status()
}

#[test]
fn keeps_a_failed_capture_when_asked_to_stop_a_recording() {
    let captures = captures(failed_phase(Some(PathBuf::from("call.m4a"))));
    let before = status(&captures);
    assert_eq!(
        captures.advance(saving_recording).err(),
        Some(failure("captureMissing"))
    );
    assert_eq!(status(&captures), before);
}

#[test]
fn retries_only_a_failed_capture_that_kept_its_file() {
    let lost = captures(failed_phase(None));
    assert!(lost.advance(saving_failed).is_err());
    assert!(matches!(
        status(&lost),
        Status::Failed {
            retryable: false,
            ..
        }
    ));

    let kept = captures(failed_phase(Some(PathBuf::from("call.m4a"))));
    let ((_, path), next) = kept.advance(saving_failed).unwrap();
    assert_eq!(path, PathBuf::from("call.m4a"));
    assert_eq!(
        next,
        Status::Saving {
            title: "Call".into(),
            pauses_playback: true,
        }
    );
    assert_eq!(status(&kept), next);
}

#[test]
fn discards_only_a_recording_or_a_failed_capture() {
    let idle = captures(Phase::Idle);
    assert!(idle.advance(discarding).is_err());

    let failed = captures(failed_phase(None));
    let (_, next) = failed.advance(discarding).unwrap();
    assert_eq!(next, Status::Idle);
}

#[test]
fn pauses_playback_only_for_a_capture_that_would_record_movo() {
    assert!(!Target::Application("spotify".into()).pauses_playback());
    assert_eq!(
        Target::System.pauses_playback(),
        platform::SYSTEM_CAPTURE_HEARS_MOVO
    );
}
