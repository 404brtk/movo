use super::*;

const GRAPH: &str = r#"[
  {"id": 30, "type": "PipeWire:Interface:Node", "info": {"state": "running", "props": {
    "media.class": "Stream/Output/Audio", "application.name": "Firefox",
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
fn lists_each_playing_application_once_without_movo_or_idle_streams() {
    let applications = listed(&objects(), |process| process == 102);
    assert_eq!(
        applications,
        [
            Application {
                id: "firefox".into(),
                name: "Firefox".into()
            },
            Application {
                id: "dsnote".into(),
                name: "Speech Note".into()
            },
        ]
    );
}

#[test]
fn links_every_stream_of_the_application_to_matching_capture_channels_once() {
    assert_eq!(
        missing_links(&objects(), "movo-capture-a", "firefox"),
        [(51, 61), (52, 60), (52, 61)]
    );
    assert!(missing_links(&objects(), "movo-capture-b", "firefox").is_empty());
}
