use super::*;

const GRAPH: &str = r#"[
  {"id": 30, "type": "PipeWire:Interface:Node", "info": {"state": "running", "props": {
    "media.class": "Stream/Output/Audio", "application.name": "Firefox",
    "application.icon-name": "org.mozilla.firefox",
    "application.process.binary": "firefox", "application.process.id": 100}}},
  {"id": 31, "type": "PipeWire:Interface:Node", "info": {"state": "running", "props": {
    "media.class": "Stream/Output/Audio", "application.name": "Firefox",
    "application.process.binary": "firefox", "application.process.id": 100}}},
  {"id": 32, "type": "PipeWire:Interface:Node", "info": {"state": "idle", "props": {
    "media.class": "Stream/Output/Audio", "application.name": "Rhythmbox",
    "application.process.binary": "rhythmbox", "application.process.id": 101}}},
  {"id": 33, "type": "PipeWire:Interface:Node", "info": {"state": "running", "props": {
    "media.class": "Stream/Output/Audio", "application.name": "WebKitWebProcess",
    "application.process.id": 102}}},
  {"id": 34, "type": "PipeWire:Interface:Node", "info": {"state": "running", "props": {
    "media.class": "Stream/Output/Audio", "application.name": "Speech Note",
    "application.process.binary": "dsnote", "application.process.id": 103}}},
  {"id": 35, "type": "PipeWire:Interface:Node", "info": {"state": "running", "props": {
    "media.class": "Stream/Output/Audio", "application.name": "Slack",
    "application.process.binary": "electron", "application.process.id": 104}}},
  {"id": 36, "type": "PipeWire:Interface:Node", "info": {"state": "running", "props": {
    "media.class": "Stream/Output/Audio", "application.name": "Discord",
    "application.process.binary": "electron", "application.process.id": 105}}},
  {"id": 40, "type": "PipeWire:Interface:Node", "info": {"state": "idle", "props": {
    "media.class": "Stream/Input/Audio", "node.name": "movo-capture-a"}}},
  {"id": 50, "type": "PipeWire:Interface:Port", "info": {"direction": "output", "props": {
    "node.id": 30, "audio.channel": "FL"}}},
  {"id": 51, "type": "PipeWire:Interface:Port", "info": {"direction": "output", "props": {
    "node.id": 30, "audio.channel": "FR"}}},
  {"id": 52, "type": "PipeWire:Interface:Port", "info": {"direction": "output", "props": {
    "node.id": 31, "audio.channel": "MONO"}}},
  {"id": 53, "type": "PipeWire:Interface:Port", "info": {"direction": "output", "props": {
    "node.id": 30, "audio.channel": "FL", "port.monitor": true}}},
  {"id": 54, "type": "PipeWire:Interface:Port", "info": {"direction": "output", "props": {
    "node.id": 34, "audio.channel": "FL"}}},
  {"id": 60, "type": "PipeWire:Interface:Port", "info": {"direction": "input", "props": {
    "node.id": 40, "audio.channel": "FL"}}},
  {"id": 61, "type": "PipeWire:Interface:Port", "info": {"direction": "input", "props": {
    "node.id": 40, "audio.channel": "FR"}}},
  {"id": 70, "type": "PipeWire:Interface:Link", "info": {
    "output-node-id": 30, "output-port-id": 50, "input-node-id": 40, "input-port-id": 60}},
  {"id": 80, "type": "PipeWire:Interface:Metadata", "props": {"metadata.name": "default"},
    "metadata": [{"subject": 0, "key": "default.audio.sink", "type": "Spa:String:JSON",
    "value": {"name": "speakers"}}]}
]"#;

fn objects() -> Vec<Object> {
    serde_json::from_str(GRAPH).unwrap()
}

#[test]
fn lists_each_playing_application_once_without_movo_or_idle_streams_even_on_a_shared_binary() {
    let applications = listed(
        &objects(),
        |process| process == 102,
        |name| Some(format!("icon of {name}")),
    );
    assert_eq!(
        applications,
        [
            Application {
                id: r#"["dsnote","Speech Note"]"#.into(),
                name: "Speech Note".into(),
                icon: Some("icon of dsnote".into()),
            },
            Application {
                id: r#"["electron","Discord"]"#.into(),
                name: "Discord".into(),
                icon: Some("icon of electron".into()),
            },
            Application {
                id: r#"["electron","Slack"]"#.into(),
                name: "Slack".into(),
                icon: Some("icon of electron".into()),
            },
            Application {
                id: r#"["firefox","Firefox"]"#.into(),
                name: "Firefox".into(),
                icon: Some("icon of org.mozilla.firefox".into()),
            },
        ]
    );
}

#[test]
fn looks_for_icons_in_each_theme_size_and_then_in_pixmaps() {
    let files = icon_files("org.mozilla.firefox", &[PathBuf::from("/usr/share")]);
    assert_eq!(
        files.first(),
        Some(&(
            PathBuf::from("/usr/share/icons/hicolor/48x48/apps/org.mozilla.firefox.png"),
            "image/png"
        ))
    );
    assert!(files.contains(&(
        PathBuf::from("/usr/share/icons/hicolor/scalable/apps/org.mozilla.firefox.svg"),
        "image/svg+xml"
    )));
    assert_eq!(
        files.last(),
        Some(&(
            PathBuf::from("/usr/share/pixmaps/org.mozilla.firefox.svg"),
            "image/svg+xml"
        ))
    );
}

#[test]
fn ignores_icon_names_that_could_leave_the_icon_directories() {
    let directories = [PathBuf::from("/usr/share")];
    for name in ["", "../secret", ".hidden", "a/b", "a\\b", "name with space"] {
        assert!(icon_files(name, &directories).is_empty(), "{name:?}");
    }
}

#[test]
fn links_every_stream_of_the_application_to_matching_capture_channels_once() {
    let firefox = r#"["firefox","Firefox"]"#;
    assert_eq!(
        missing_links(&objects(), "movo-capture-a", firefox),
        Ok(vec![(51, 61), (52, 60), (52, 61)])
    );
    assert!(missing_links(&objects(), "movo-capture-b", firefox).is_err());
}

#[test]
fn gives_up_linking_only_after_repeated_failures_in_a_row() {
    let (_running, stopped) = mpsc::channel();
    let mut rounds = 0;
    let result = keep_linking(
        || {
            rounds += 1;
            if rounds == LINK_ATTEMPTS {
                Ok(())
            } else {
                Err(format!("round {rounds}"))
            }
        },
        &stopped,
        Duration::ZERO,
    );
    assert_eq!(result, Err(format!("round {}", 2 * LINK_ATTEMPTS)));
}

#[test]
fn stops_linking_as_soon_as_the_capture_stops() {
    let (stop_linking, stopped) = mpsc::channel::<()>();
    drop(stop_linking);
    let mut rounds = 0;
    let result = keep_linking(
        || {
            rounds += 1;
            Err("unlinked".into())
        },
        &stopped,
        Duration::from_secs(60),
    );
    assert_eq!((result, rounds), (Ok(()), 1));
}

#[test]
fn folds_surround_channels_into_stereo_without_the_bass_channel() {
    assert_eq!(stereo_channels("RL"), ["FL"]);
    assert_eq!(stereo_channels("SR"), ["FR"]);
    assert_eq!(stereo_channels("FC"), ["FL", "FR"]);
    assert_eq!(stereo_channels("MONO"), ["FL", "FR"]);
    assert!(stereo_channels("LFE").is_empty());
}
