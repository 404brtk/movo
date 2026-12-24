use super::{
    Application, CaptureError, Stream, Target, icons,
    microphone::Device,
    sink::{Format, Sink, samples_from_le_bytes},
};
use serde::Deserialize;
use serde_json::{Value, json};
use std::{
    collections::{BTreeMap, HashMap, HashSet},
    fs,
    io::{ErrorKind, Read},
    ops::ControlFlow,
    path::{Path, PathBuf},
    process::{Child, Command, Output, Stdio},
    sync::{
        LazyLock,
        mpsc::{self, Receiver, RecvTimeoutError, Sender},
    },
    thread::{self, JoinHandle},
    time::{Duration, Instant},
};
use uuid::Uuid;

pub const SYSTEM_CAPTURE_HEARS_MOVO: bool = true;
const RATE: u32 = 48_000;
const LATENCY: &str = "20ms";
const RAW_OPTION: &str = "--raw";
const LINKED_BY_MOVO: &str = "0";
const PIPE_CAPACITY: usize = 65_536;
const CLOCK_START: Duration = Duration::from_secs(3_600);
const GRAPH_INTERVAL: Duration = Duration::from_millis(500);
const GRAPH_ATTEMPTS: u32 = 6;
const START_LIMIT: Duration = Duration::from_secs(1);
const START_INTERVAL: Duration = Duration::from_millis(10);
const MICROPHONE_CLASSES: [&str; 3] = ["Audio/Source", "Audio/Source/Virtual", "Audio/Duplex"];
const ICON_SIZES: [&str; 6] = ["48x48", "64x64", "32x32", "128x128", "256x256", "scalable"];
const ICON_TYPES: [(&str, &str); 2] = [("png", "image/png"), ("svg", "image/svg+xml")];

#[derive(Deserialize)]
struct Object {
    id: u32,
    #[serde(rename = "type")]
    kind: String,
    #[serde(default)]
    info: Option<Info>,
    #[serde(default)]
    metadata: Vec<Metadata>,
}

#[derive(Deserialize)]
struct Metadata {
    key: String,
    value: Value,
}

#[derive(Default, Deserialize)]
struct Info {
    #[serde(default)]
    props: HashMap<String, Value>,
    state: Option<String>,
    direction: Option<String>,
    #[serde(rename = "output-port-id")]
    output_port: Option<u32>,
    #[serde(rename = "input-port-id")]
    input_port: Option<u32>,
}

impl Object {
    fn is(&self, kind: &str) -> bool {
        self.kind == format!("PipeWire:Interface:{kind}")
    }

    fn property(&self, key: &str) -> Option<String> {
        match self.info.as_ref()?.props.get(key)? {
            Value::String(text) if !text.is_empty() => Some(text.clone()),
            Value::Number(number) => Some(number.to_string()),
            Value::Bool(flag) => Some(flag.to_string()),
            _ => None,
        }
    }
}

struct Playback {
    node: u32,
    process: Option<u32>,
    application: Application,
    icon_name: Option<String>,
    running: bool,
}

fn playbacks(objects: &[Object]) -> impl Iterator<Item = Playback> + '_ {
    objects
        .iter()
        .filter(|object| {
            object.is("Node")
                && object.property("media.class").as_deref() == Some("Stream/Output/Audio")
        })
        .filter_map(|object| {
            let binary = object.property("application.process.binary");
            let name = object.property("application.name");
            let id = json!([binary, name]).to_string();
            Some(Playback {
                node: object.id,
                process: object
                    .property("application.process.id")
                    .and_then(|id| id.parse().ok()),
                icon_name: object.property("application.icon-name").or(binary.clone()),
                application: Application {
                    id,
                    name: name.or(binary)?,
                    icon: None,
                },
                running: object.info.as_ref().and_then(|info| info.state.as_deref())
                    == Some("running"),
            })
        })
}

fn listed(
    objects: &[Object],
    excluded: impl Fn(u32) -> bool,
    icon: impl Fn(&str) -> Option<String>,
) -> Vec<Application> {
    let mut found: BTreeMap<String, Application> = BTreeMap::new();
    for playback in playbacks(objects) {
        if playback.running && !playback.process.is_some_and(&excluded) {
            found
                .entry(playback.application.id.clone())
                .or_insert_with(|| Application {
                    icon: playback.icon_name.as_deref().and_then(&icon),
                    ..playback.application
                });
        }
    }
    found.into_values().collect()
}

fn listed_microphones(objects: &[Object]) -> Vec<Device> {
    objects
        .iter()
        .filter(|object| {
            object.is("Node")
                && object
                    .property("media.class")
                    .is_some_and(|class| MICROPHONE_CLASSES.contains(&class.as_str()))
        })
        .filter_map(|object| {
            let id = object.property("node.name")?;
            Some(Device {
                name: object
                    .property("node.description")
                    .or_else(|| object.property("node.nick"))
                    .unwrap_or_else(|| id.clone()),
                id,
            })
        })
        .collect()
}

fn default_source(objects: &[Object]) -> Option<&str> {
    objects
        .iter()
        .flat_map(|object| &object.metadata)
        .find(|entry| entry.key == "default.audio.source")?
        .value["name"]
        .as_str()
}

fn connected_microphone<'a>(objects: &'a [Object], chosen: Option<&'a str>) -> Option<&'a str> {
    let wanted = chosen.or_else(|| default_source(objects))?;
    listed_microphones(objects)
        .iter()
        .any(|microphone| microphone.id == wanted)
        .then_some(wanted)
}

fn ports(objects: &[Object], node: u32, direction: &str) -> Vec<(u32, String)> {
    objects
        .iter()
        .filter(|object| object.is("Port"))
        .filter(|object| {
            object
                .info
                .as_ref()
                .and_then(|info| info.direction.as_deref())
                == Some(direction)
                && object.property("node.id") == Some(node.to_string())
                && object.property("port.monitor").as_deref() != Some("true")
        })
        .filter_map(|object| Some((object.id, object.property("audio.channel")?)))
        .collect()
}

fn stereo_channels(channel: &str) -> &'static [&'static str] {
    match channel {
        "FL" | "SL" | "RL" | "FLC" | "RLC" | "BLC" | "FLW" | "FLH" | "TFL" | "TFLC" | "TSL"
        | "TRL" => &["FL"],
        "FR" | "SR" | "RR" | "FRC" | "RRC" | "BRC" | "FRW" | "FRH" | "TFR" | "TFRC" | "TSR"
        | "TRR" => &["FR"],
        "LFE" | "LFE2" | "LLFE" | "RLFE" => &[],
        _ => &["FL", "FR"],
    }
}

fn missing_links(
    objects: &[Object],
    capture: &str,
    application: &str,
) -> Result<Vec<(u32, u32)>, String> {
    let capture = objects
        .iter()
        .find(|object| {
            object.is("Node") && object.property("node.name").as_deref() == Some(capture)
        })
        .ok_or("The capture stream is not in the PipeWire graph.")?;
    let inputs = ports(objects, capture.id, "input");
    if inputs.is_empty() {
        return Err("The capture stream has no input ports.".into());
    }
    let linked: HashSet<(u32, u32)> = objects
        .iter()
        .filter(|object| object.is("Link"))
        .filter_map(|object| {
            let info = object.info.as_ref()?;
            Some((info.output_port?, info.input_port?))
        })
        .collect();
    Ok(playbacks(objects)
        .filter(|playback| playback.application.id == application)
        .flat_map(|playback| ports(objects, playback.node, "output"))
        .flat_map(|(output, channel)| {
            inputs
                .iter()
                .filter(move |(_, input)| stereo_channels(&channel).contains(&input.as_str()))
                .map(move |(input, _)| (output, *input))
        })
        .filter(|pair| !linked.contains(pair))
        .collect())
}

fn run(tool: &str, arguments: &[&str]) -> Result<Output, String> {
    Command::new(tool)
        .args(arguments)
        .stdin(Stdio::null())
        .stderr(Stdio::null())
        .output()
        .map_err(|error| format!("Could not run {tool}. {error}"))
}

fn graph() -> Result<Vec<Object>, String> {
    let output = run("pw-dump", &["--no-colors"])?;
    if !output.status.success() {
        return Err("PipeWire is not running.".into());
    }
    serde_json::from_slice(&output.stdout).map_err(|error| error.to_string())
}

fn parent(process: u32) -> Option<u32> {
    let stat = fs::read_to_string(format!("/proc/{process}/stat")).ok()?;
    stat.rsplit_once(')')?
        .1
        .split_whitespace()
        .nth(1)?
        .parse()
        .ok()
}

fn descends_from_movo(process: u32) -> bool {
    let own = std::process::id();
    std::iter::successors(Some(process), |current| {
        parent(*current).filter(|id| *id > 1)
    })
    .take(64)
    .any(|ancestor| ancestor == own)
}

fn available(tool: &str) -> bool {
    run(tool, &["--version"]).is_ok_and(|output| output.status.success())
}

fn raw_option(help: &str) -> Option<&'static str> {
    help.contains(RAW_OPTION).then_some(RAW_OPTION)
}

pub fn clock() -> Duration {
    static START: LazyLock<Instant> = LazyLock::new(Instant::now);
    CLOCK_START + START.elapsed()
}

pub fn unsupported() -> Option<&'static str> {
    let ready = ["pw-cat", "pw-link"].iter().all(|tool| available(tool)) && graph().is_ok();
    (!ready).then_some("pipewire")
}

fn icon_files(name: &str, data_directories: &[PathBuf]) -> Vec<(PathBuf, &'static str)> {
    let safe = !name.starts_with('.')
        && name
            .chars()
            .all(|character| character.is_ascii_alphanumeric() || "._-+".contains(character));
    if name.is_empty() || !safe {
        return Vec::new();
    }
    let themed = data_directories.iter().flat_map(|directory| {
        ICON_SIZES.iter().flat_map(move |size| {
            ICON_TYPES.iter().map(move |(extension, mime)| {
                (
                    directory
                        .join("icons/hicolor")
                        .join(size)
                        .join("apps")
                        .join(format!("{name}.{extension}")),
                    *mime,
                )
            })
        })
    });
    let pixmaps = ICON_TYPES.iter().map(|(extension, mime)| {
        (
            Path::new("/usr/share/pixmaps").join(format!("{name}.{extension}")),
            *mime,
        )
    });
    themed.chain(pixmaps).collect()
}

fn data_directories() -> Vec<PathBuf> {
    let home = std::env::var_os("HOME").map(PathBuf::from);
    let user = std::env::var_os("XDG_DATA_HOME")
        .map(PathBuf::from)
        .or_else(|| home.as_ref().map(|home| home.join(".local/share")));
    let system = std::env::var("XDG_DATA_DIRS")
        .ok()
        .filter(|directories| !directories.is_empty())
        .unwrap_or_else(|| "/usr/local/share:/usr/share".into());
    user.iter()
        .flat_map(|user| [user.clone(), user.join("flatpak/exports/share")])
        .chain(std::env::split_paths(&system))
        .chain([PathBuf::from("/var/lib/flatpak/exports/share")])
        .collect()
}

fn icon(name: &str) -> Option<String> {
    icons::cached(&format!("pipewire:{name}"), || {
        icon_files(name, &data_directories())
            .into_iter()
            .find(|(path, _)| path.is_file())
            .and_then(|(path, mime)| icons::data_url(mime, &fs::read(path).ok()?))
    })
}

pub fn applications() -> Result<Vec<Application>, String> {
    Ok(listed(&graph()?, descends_from_movo, icon))
}

fn link_missing(capture: &str, application: &str) -> Result<(), String> {
    for (output, input) in missing_links(&graph()?, capture, application)? {
        let linked = run("pw-link", &[&output.to_string(), &input.to_string()])?;
        if !linked.status.success() {
            return Err(format!("Could not link audio port {output} to {input}."));
        }
    }
    Ok(())
}

fn keep_checking(
    mut check: impl FnMut() -> Result<ControlFlow<()>, String>,
    stopped: &Receiver<()>,
    interval: Duration,
) -> Result<(), String> {
    let mut failures = 0;
    loop {
        match check() {
            Ok(ControlFlow::Break(())) => return Ok(()),
            Ok(ControlFlow::Continue(())) => failures = 0,
            Err(error) => {
                failures += 1;
                if failures == GRAPH_ATTEMPTS {
                    return Err(error);
                }
                eprintln!("{error}");
            }
        }
        if stopped.recv_timeout(interval) != Err(RecvTimeoutError::Timeout) {
            return Ok(());
        }
    }
}

struct Watcher {
    stop: Sender<()>,
    thread: JoinHandle<Result<(), String>>,
}

impl Watcher {
    fn start(check: impl FnMut() -> Result<ControlFlow<()>, String> + Send + 'static) -> Self {
        let (stop, stopped) = mpsc::channel();
        Self {
            stop,
            thread: thread::spawn(move || keep_checking(check, &stopped, GRAPH_INTERVAL)),
        }
    }

    fn stop(self) -> Result<(), String> {
        drop(self.stop);
        self.thread
            .join()
            .map_err(|_| "The audio capture watcher panicked.".to_string())?
    }
}

struct Source<'a> {
    channels: u16,
    target: Option<&'a str>,
    properties: Value,
}

impl<'a> Source<'a> {
    fn computer(target: &Target, name: &str) -> Self {
        let whole_system = matches!(target, Target::System);
        Self {
            channels: 2,
            target: (!whole_system).then_some(LINKED_BY_MOVO),
            properties: json!({
                "node.name": name,
                "node.description": "movo capture",
                "stream.capture.sink": whole_system,
            }),
        }
    }

    fn microphone(id: &'a str) -> Self {
        Self {
            channels: 1,
            target: Some(id),
            properties: json!({
                "node.name": "movo-microphone",
                "node.description": "movo microphone",
                "node.dont-fallback": true,
                "node.dont-move": true,
                "node.dont-reconnect": true,
            }),
        }
    }

    fn arguments(&self) -> Vec<String> {
        let mut arguments: Vec<String> = ["--record", "--format", "f32", "--latency", LATENCY]
            .map(str::to_owned)
            .into();
        arguments.extend(["--rate".into(), RATE.to_string()]);
        arguments.extend(["--channels".into(), self.channels.to_string()]);
        arguments.extend(["--properties".into(), self.properties.to_string()]);
        if let Some(target) = self.target {
            arguments.extend(["--target".into(), target.into()]);
        }
        arguments.push("-".into());
        arguments
    }
}

fn deliver(mut output: impl Read, format: Format, sink: &Sink) -> Result<(), String> {
    let frame_bytes = usize::from(format.channels) * size_of::<f32>();
    let mut buffer = vec![0u8; PIPE_CAPACITY];
    let mut filled = 0;
    loop {
        filled += match output.read(&mut buffer[filled..]) {
            Ok(0) => return Ok(()),
            Ok(read) => read,
            Err(error) if error.kind() == ErrorKind::Interrupted => continue,
            Err(error) => return Err(format!("Could not read the PipeWire stream. {error}")),
        };
        let complete = filled - filled % frame_bytes;
        if complete == 0 {
            continue;
        }
        sink.push_arrived(format, samples_from_le_bytes(&buffer[..complete]))?;
        buffer.copy_within(complete..filled, 0);
        filled -= complete;
    }
}

struct Recorder {
    process: Child,
    reader: JoinHandle<Result<(), String>>,
    watcher: Option<Watcher>,
}

impl Recorder {
    fn start(source: &Source, sink: Sink) -> Result<Self, String> {
        let help = run("pw-cat", &["--help"])?.stdout;
        let mut command = Command::new("pw-cat");
        command
            .args(raw_option(&String::from_utf8_lossy(&help)))
            .args(source.arguments());
        let format = Format {
            rate: RATE,
            channels: source.channels,
        };
        Self::run(command, format, sink)
    }

    fn run(mut command: Command, format: Format, sink: Sink) -> Result<Self, String> {
        let mut process = command
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn()
            .map_err(|error| format!("Could not start pw-cat. {error}"))?;
        let output = process.stdout.take().expect("pw-cat writes to a pipe");
        Ok(Self {
            process,
            reader: thread::spawn(move || deliver(output, format, &sink)),
            watcher: None,
        })
    }

    fn once_heard(self, sink: &Sink) -> Result<Self, String> {
        let opened_at = clock();
        while sink.delivered_at() < opened_at {
            if self.reader.is_finished() {
                Box::new(self).stop()?;
                return Err("pw-cat stopped before it recorded any sound.".into());
            }
            if clock() - opened_at >= START_LIMIT {
                break;
            }
            thread::sleep(START_INTERVAL);
        }
        Ok(self)
    }

    fn watched(
        self,
        check: impl FnMut() -> Result<ControlFlow<()>, String> + Send + 'static,
    ) -> Self {
        Self {
            watcher: Some(Watcher::start(check)),
            ..self
        }
    }
}

impl Stream for Recorder {
    fn stop(mut self: Box<Self>) -> Result<(), String> {
        let exited = self
            .process
            .try_wait()
            .map_err(|error| format!("Could not check pw-cat. {error}"))?;
        if exited.is_none()
            && let Err(error) = self.process.kill()
        {
            eprintln!("Could not stop pw-cat: {error}");
        }
        let _ = self.process.wait();
        let watched = self.watcher.map_or(Ok(()), Watcher::stop);
        self.reader
            .join()
            .map_err(|_| "The audio capture reader panicked.".to_string())??;
        watched?;
        match exited {
            Some(status) if !status.success() => Err(format!("pw-cat stopped with {status}.")),
            _ => Ok(()),
        }
    }

    fn ended(&self) -> bool {
        self.reader.is_finished()
            || self
                .watcher
                .as_ref()
                .is_some_and(|watcher| watcher.thread.is_finished())
    }
}

pub fn start(target: Target, sink: Sink) -> Result<Box<dyn Stream>, CaptureError> {
    let capture = format!("movo-capture-{}", Uuid::new_v4());
    let recorder = Recorder::start(&Source::computer(&target, &capture), sink.clone())?;
    Ok(Box::new(match target {
        Target::System => recorder.once_heard(&sink)?,
        Target::Application(application) => recorder.watched(move || {
            link_missing(&capture, &application)?;
            Ok(ControlFlow::Continue(()))
        }),
    }))
}

pub fn request_microphone() -> Result<(), CaptureError> {
    Ok(())
}

pub fn microphones() -> Result<Vec<Device>, String> {
    Ok(listed_microphones(&graph()?))
}

pub fn start_microphone(id: Option<&str>, sink: Sink) -> Result<Box<dyn Stream>, CaptureError> {
    let objects = graph()?;
    let microphone = connected_microphone(&objects, id).ok_or(CaptureError::MicrophoneMissing)?;
    let recorder =
        Recorder::start(&Source::microphone(microphone), sink.clone())?.once_heard(&sink)?;
    if id.is_some() {
        return Ok(Box::new(recorder));
    }
    let followed = microphone.to_owned();
    Ok(Box::new(recorder.watched(move || {
        Ok(if default_source(&graph()?) == Some(&followed) {
            ControlFlow::Continue(())
        } else {
            ControlFlow::Break(())
        })
    })))
}

#[cfg(test)]
#[path = "../../../tests/integration/desktop/capture/linux.rs"]
mod tests;
