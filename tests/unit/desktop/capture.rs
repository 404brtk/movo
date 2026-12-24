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
            kind: Kind::Application,
            title: "Call".into(),
            source: Some("Teams".into()),
            started_at: 5,
            pauses_playback: true,
            microphone: Some(MicrophoneStatus {
                muted: false,
                connected: true,
            }),
        })
        .unwrap(),
        json!({
            "state": "recording",
            "kind": "application",
            "title": "Call",
            "source": "Teams",
            "startedAt": 5,
            "pausesPlayback": true,
            "microphone": {"muted": false, "connected": true}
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
        "microphoneDenied",
        "microphoneMissing",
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
        kind: Kind::System,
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
        announcing: Mutex::default(),
        preview: Preview::default(),
        permission_requests: PermissionRequests::default(),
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
    let (_, path) = kept.advance(saving_failed).unwrap();
    assert_eq!(path, PathBuf::from("call.m4a"));
    assert_eq!(
        status(&kept),
        Status::Saving {
            title: "Call".into(),
            pauses_playback: true,
        }
    );
}

#[test]
fn discards_only_a_recording_or_a_failed_capture() {
    let idle = captures(Phase::Idle);
    assert!(idle.advance(discarding).is_err());

    let failed = captures(failed_phase(None));
    failed.advance(discarding).unwrap();
    assert_eq!(status(&failed), Status::Idle);
}

#[test]
fn mutes_only_a_capture_that_records_a_microphone() {
    assert_eq!(
        captures(Phase::Idle).mute_microphone(true),
        Err(failure("captureMissing"))
    );
}

fn parts(source: Value) -> (Kind, Option<String>, Option<Target>) {
    serde_json::from_value::<Source>(source)
        .unwrap()
        .into_parts()
}

fn default_microphone() -> Option<microphone::Choice> {
    serde_json::from_value(json!({"id": null})).unwrap()
}

fn inputs(source: Value, microphone: Option<microphone::Choice>) -> Result<Inputs, String> {
    Inputs::new(parts(source).2, microphone)
}

#[test]
fn reads_each_source_and_names_only_an_application() {
    let (kind, name, _) = parts(json!({"kind": "application", "id": "1@2", "name": "Teams"}));
    assert_eq!((kind, name), (Kind::Application, Some("Teams".into())));
    for (source, expected) in [("system", Kind::System), ("microphone", Kind::Microphone)] {
        let (kind, name, _) = parts(json!({"kind": source}));
        assert_eq!((kind, name), (expected, None));
    }
}

#[test]
fn records_the_tracks_of_the_chosen_inputs_and_rejects_a_capture_of_nothing() {
    let layout = |source, microphone| inputs(source, microphone).map(|inputs| inputs.layout());
    let system = || json!({"kind": "system"});
    let microphone = || json!({"kind": "microphone"});
    assert_eq!(layout(system(), None), Ok(Layout::Computer));
    assert_eq!(
        layout(system(), default_microphone()),
        Ok(Layout::ComputerAndMicrophone)
    );
    assert_eq!(
        layout(microphone(), default_microphone()),
        Ok(Layout::Microphone)
    );
    assert!(layout(microphone(), None).is_err());
}

#[test]
fn pauses_playback_for_a_capture_that_would_record_movo() {
    let application = || json!({"kind": "application", "id": "spotify", "name": "Spotify"});
    let pauses =
        |source, microphone| inputs(source, microphone).map(|inputs| inputs.pauses_playback());
    assert_eq!(pauses(application(), None), Ok(false));
    assert_eq!(pauses(application(), default_microphone()), Ok(true));
    assert_eq!(
        pauses(json!({"kind": "microphone"}), default_microphone()),
        Ok(true)
    );
    assert_eq!(
        pauses(json!({"kind": "system"}), None),
        Ok(platform::SYSTEM_CAPTURE_HEARS_MOVO)
    );
}
