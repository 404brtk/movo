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
        })
        .unwrap(),
        json!({"state": "recording", "title": "Call", "source": null, "startedAt": 5})
    );
    assert_eq!(
        serde_json::to_value(Status::Failed {
            title: "Call".into(),
            error: failure("captureFailed"),
        })
        .unwrap(),
        json!({"state": "failed", "title": "Call", "error": {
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
