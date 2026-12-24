use super::*;
use crate::capture::sink::{Input, Message, QUEUED_MESSAGES, Sound};
use std::sync::Arc;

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
  {"id": 41, "type": "PipeWire:Interface:Node", "info": {"state": "suspended", "props": {
    "media.class": "Audio/Source", "node.name": "alsa_input.usb",
    "node.description": "USB Microphone", "node.nick": "USB"}}},
  {"id": 42, "type": "PipeWire:Interface:Node", "info": {"state": "suspended", "props": {
    "media.class": "Audio/Source/Virtual", "node.name": "clean_input",
    "node.description": "", "node.nick": "Clean"}}},
  {"id": 43, "type": "PipeWire:Interface:Node", "info": {"state": "suspended", "props": {
    "media.class": "Audio/Source", "node.name": "bare_input"}}},
  {"id": 44, "type": "PipeWire:Interface:Node", "info": {"state": "running", "props": {
    "media.class": "Audio/Sink", "node.name": "speakers", "node.description": "Speakers"}}},
  {"id": 45, "type": "PipeWire:Interface:Node", "info": {"state": "suspended", "props": {
    "media.class": "Audio/Source/Internal", "node.name": "bluez_input_internal"}}},
  {"id": 46, "type": "PipeWire:Interface:Node", "info": {"state": "suspended", "props": {
    "media.class": "Audio/Duplex", "node.name": "interface", "node.description": "Audio Interface"}}},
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
    "value": {"name": "speakers"}},
    {"subject": 0, "key": "default.audio.source", "type": "Spa:String:JSON",
    "value": {"name": "DEFAULT_SOURCE"}}]}
]"#;

fn objects_with_default_source(name: &str) -> Vec<Object> {
    serde_json::from_str(&GRAPH.replace("DEFAULT_SOURCE", name)).unwrap()
}

fn objects() -> Vec<Object> {
    objects_with_default_source("alsa_input.usb")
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
fn lists_physical_and_virtual_microphones_under_their_friendliest_name() {
    let microphone = |id: &str, name: &str| Device {
        id: id.into(),
        name: name.into(),
    };
    assert_eq!(
        listed_microphones(&objects()),
        [
            microphone("alsa_input.usb", "USB Microphone"),
            microphone("clean_input", "Clean"),
            microphone("bare_input", "bare_input"),
            microphone("interface", "Audio Interface"),
        ]
    );
}

#[test]
fn opens_the_chosen_microphone_or_the_default_one_only_while_it_is_connected() {
    let objects = objects();
    let connected = |chosen| connected_microphone(&objects, chosen);
    assert_eq!(connected(None), Some("alsa_input.usb"));
    assert_eq!(connected(Some("clean_input")), Some("clean_input"));
    assert_eq!(connected(Some("unplugged")), None);
}

#[test]
fn never_takes_speakers_for_the_default_microphone() {
    let speakers = objects_with_default_source("speakers");
    assert_eq!(connected_microphone(&speakers, None), None);
    assert_eq!(connected_microphone(&[], None), None);
}

fn assert_arguments(source: &Source, channels: &str, target: Option<&str>, properties: Value) {
    let arguments = source.arguments();
    let (before, after) = arguments.split_at(10);
    let common = ["--record", "--format", "f32", "--latency", "20ms", "--rate"];
    assert_eq!(before[..6], common);
    assert_eq!(
        before[6..],
        ["48000", "--channels", channels, "--properties"]
    );
    assert_eq!(
        serde_json::from_str::<Value>(&after[0]).unwrap(),
        properties
    );
    let end: Vec<_> = target.into_iter().flat_map(|id| ["--target", id]).collect();
    assert_eq!(after[1..], [end, vec!["-"]].concat());
}

#[test]
fn records_the_computer_in_stereo_from_the_default_output_or_from_linked_applications() {
    let properties = |whole_system: bool| {
        json!({
            "node.name": "movo-capture-a",
            "node.description": "movo capture",
            "stream.capture.sink": whole_system,
        })
    };
    let system = Source::computer(&Target::System, "movo-capture-a");
    assert_arguments(&system, "2", None, properties(true));
    let application = Source::computer(&Target::Application("a".into()), "movo-capture-a");
    assert_arguments(&application, "2", Some("0"), properties(false));
}

#[test]
fn records_a_microphone_in_mono_without_ever_moving_to_another_one() {
    assert_arguments(
        &Source::microphone("alsa_input.usb"),
        "1",
        Some("alsa_input.usb"),
        json!({
            "node.name": "movo-microphone",
            "node.description": "movo microphone",
            "node.dont-fallback": true,
            "node.dont-move": true,
            "node.dont-reconnect": true,
        }),
    );
}

#[test]
fn asks_for_raw_sound_only_when_pw_cat_knows_the_option() {
    assert_eq!(raw_option("  -a, --raw    RAW mode"), Some("--raw"));
    assert_eq!(raw_option("  -r, --record    Recording mode"), None);
}

fn recorder(script: &str) -> Result<(), String> {
    let mut command = Command::new("sh");
    command.args(["-c", script]);
    let format = Format {
        rate: RATE,
        channels: 1,
    };
    let (sender, _messages) = mpsc::sync_channel(QUEUED_MESSAGES);
    let sink = Sink::new(sender, Input::Microphone, Arc::default());
    let recorder = Recorder::run(command, format, sink.clone())?.once_heard(&sink)?;
    Box::new(recorder).stop()
}

#[test]
fn starts_once_sound_arrives_and_reports_a_recorder_that_ends_before() {
    assert_eq!(recorder("head -c 4000 /dev/zero; exec sleep 60"), Ok(()));
    assert!(recorder("exit 3").is_err());
    assert!(recorder("exit 0").is_err());
}

struct Pieces(Vec<Vec<u8>>);

impl Read for Pieces {
    fn read(&mut self, buffer: &mut [u8]) -> std::io::Result<usize> {
        if self.0.is_empty() {
            return Ok(0);
        }
        let piece = self.0.remove(0);
        buffer[..piece.len()].copy_from_slice(&piece);
        Ok(piece.len())
    }
}

#[test]
fn delivers_every_read_at_once_and_joins_split_frames() {
    let bytes: Vec<u8> = [0.1f32, 0.2, 0.3, 0.4, 0.5, 0.6]
        .iter()
        .flat_map(|sample| sample.to_le_bytes())
        .collect();
    let pieces = [&bytes[..11], &bytes[11..15], &bytes[15..]].map(<[u8]>::to_vec);
    let format = Format {
        rate: RATE,
        channels: 2,
    };
    let (sender, messages) = mpsc::sync_channel(QUEUED_MESSAGES);
    let sink = Sink::new(sender, Input::Computer, Arc::default());
    deliver(Pieces(pieces.into()), format, &sink).unwrap();
    drop(sink);
    let chunks: Vec<Vec<f32>> = messages
        .iter()
        .filter_map(|message| match message {
            Message::Heard(_, Sound::Chunk { samples, .. }) => Some(samples),
            _ => None,
        })
        .collect();
    assert_eq!(chunks, [vec![0.1, 0.2], vec![0.3, 0.4, 0.5, 0.6]]);
}

#[test]
fn gives_up_checking_only_after_repeated_failures_in_a_row() {
    let (_running, stopped) = mpsc::channel();
    let mut rounds = 0;
    let result = keep_checking(
        || {
            rounds += 1;
            if rounds == GRAPH_ATTEMPTS {
                Ok(ControlFlow::Continue(()))
            } else {
                Err(format!("round {rounds}"))
            }
        },
        &stopped,
        Duration::ZERO,
    );
    assert_eq!(result, Err(format!("round {}", 2 * GRAPH_ATTEMPTS)));
}

#[test]
fn stops_checking_once_the_check_is_over() {
    let (_running, stopped) = mpsc::channel();
    let mut rounds = 0;
    let result = keep_checking(
        || {
            rounds += 1;
            Ok(if rounds == 3 {
                ControlFlow::Break(())
            } else {
                ControlFlow::Continue(())
            })
        },
        &stopped,
        Duration::ZERO,
    );
    assert_eq!((result, rounds), (Ok(()), 3));
}

#[test]
fn stops_checking_as_soon_as_the_capture_stops() {
    let (stop_checking, stopped) = mpsc::channel::<()>();
    drop(stop_checking);
    let mut rounds = 0;
    let result = keep_checking(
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
