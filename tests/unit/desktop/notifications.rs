use super::*;

#[test]
fn only_background_windows_with_notifications_enabled_send_banners() {
    assert!(!should_notify(true, true, true, false));
    assert!(!should_notify(false, false, false, true));
    assert!(should_notify(true, true, false, false));
    assert!(should_notify(true, false, true, false));
    assert!(should_notify(true, true, true, true));
}

#[test]
fn renders_the_same_event_in_the_current_language_without_translating_recording_names() {
    let payload =
        r#"{"target":"library","status":"completed","mediaId":"abc","name":"R&D {{failed}}"}"#;
    let render = |language: language::Language| {
        serde_json::from_str::<Notice>(payload)
            .unwrap()
            .banner(language.messages())
    };
    let en = render(language::Language::En);
    let pl = render(language::Language::Pl);
    assert_eq!(en.title, "Transcription complete");
    assert_eq!(pl.title, "Ukończono transkrypcję");
    assert_eq!(pl.body, "R&D {{failed}}");
    assert_eq!(pl.media_id.as_deref(), Some("abc"));
    assert_eq!(pl.target, "library");
}

#[test]
fn localizes_queue_totals_failures_and_model_results() {
    let render = |payload| {
        serde_json::from_str::<Notice>(payload)
            .unwrap()
            .banner(language::Language::Pl.messages())
    };
    let queue = render(r#"{"target":"downloads","status":"finished","completed":12,"failed":3}"#);
    assert_eq!(queue.body, "Ukończono 12, z błędem 3.");
    assert_eq!(queue.target, "downloads");
    assert_eq!(queue.media_id, None);
    let failure = render(r#"{"target":"downloads","status":"failed"}"#);
    assert_eq!(failure.title, "Nie udało się pobrać pliku");
    let model = render(r#"{"target":"settings","name":"Parakeet","success":true}"#);
    assert_eq!(model.title, "Model jest gotowy");
    assert_eq!(model.body, "Parakeet");
}
