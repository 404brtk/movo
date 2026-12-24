use super::{
    Application, CaptureError, Stream, Target, icons,
    microphone::Device,
    sink::{Format, Sink, samples_from_le_bytes},
};
use serde::Deserialize;
use serde_json::Value;
use std::{
    collections::{BTreeMap, HashMap, HashSet},
    fs,
    io::{ErrorKind, Read},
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
const FORMAT: Format = Format {
    rate: 48_000,
    channels: 2,
};
const RAW_OPTION: &str = "--raw";
const CHUNK_FRAMES: usize = 960;
const CLOCK_START: Duration = Duration::from_secs(3_600);
const LINK_INTERVAL: Duration = Duration::from_millis(500);
const LINK_ATTEMPTS: u32 = 6;
const ICON_SIZES: [&str; 6] = ["48x48", "64x64", "32x32", "128x128", "256x256", "scalable"];
const ICON_TYPES: [(&str, &str); 2] = [("png", "image/png"), ("svg", "image/svg+xml")];

#[derive(Deserialize)]
struct Object {
    id: u32,
    #[serde(rename = "type")]
    kind: String,
    #[serde(default)]
    info: Option<Info>,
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
            let id = serde_json::json!([binary, name]).to_string();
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

fn raw_option() -> Result<Option<&'static str>, String> {
    let help = run("pw-cat", &["--help"])?.stdout;
    Ok(String::from_utf8_lossy(&help)
        .contains(RAW_OPTION)
        .then_some(RAW_OPTION))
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

fn keep_linking(
    mut link: impl FnMut() -> Result<(), String>,
    stopped: &Receiver<()>,
    interval: Duration,
) -> Result<(), String> {
    let mut failures = 0;
    loop {
        match link() {
            Ok(()) => failures = 0,
            Err(error) => {
                failures += 1;
                if failures == LINK_ATTEMPTS {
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

struct Linker {
    stop: Sender<()>,
    thread: JoinHandle<Result<(), String>>,
}

struct Recorder {
    recorder: Child,
    reader: JoinHandle<Result<(), String>>,
    linker: Option<Linker>,
}

impl Stream for Recorder {
    fn stop(mut self: Box<Self>) -> Result<(), String> {
        let exited = self
            .recorder
            .try_wait()
            .map_err(|error| format!("Could not check pw-cat. {error}"))?;
        if exited.is_none()
            && let Err(error) = self.recorder.kill()
        {
            eprintln!("Could not stop pw-cat: {error}");
        }
        let _ = self.recorder.wait();
        let linked = match self.linker.take() {
            Some(Linker { stop, thread }) => {
                drop(stop);
                thread
                    .join()
                    .map_err(|_| "The audio capture linker panicked.".to_string())?
            }
            None => Ok(()),
        };
        self.reader
            .join()
            .map_err(|_| "The audio capture reader panicked.".to_string())??;
        linked?;
        match exited {
            Some(status) if !status.success() => Err(format!("pw-cat stopped with {status}.")),
            _ => Ok(()),
        }
    }

    fn ended(&self) -> bool {
        self.reader.is_finished()
            || self
                .linker
                .as_ref()
                .is_some_and(|linker| linker.thread.is_finished())
    }
}

pub fn start(target: Target, sink: Sink) -> Result<Box<dyn Stream>, CaptureError> {
    let capture = format!("movo-capture-{}", Uuid::new_v4());
    let mut properties = serde_json::json!({
        "node.name": capture,
        "node.description": "movo capture",
    });
    let mut command = Command::new("pw-cat");
    command.args(raw_option()?);
    command.args(["--record", "--format", "f32", "--channel-map", "FL,FR"]);
    command.args(["--rate", &FORMAT.rate.to_string()]);
    command.args(["--channels", &FORMAT.channels.to_string()]);
    match &target {
        Target::System => properties["stream.capture.sink"] = Value::Bool(true),
        Target::Application(_) => {
            command.args(["--target", "0"]);
        }
    }
    command
        .args(["--properties", &properties.to_string(), "-"])
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null());
    let mut recorder = command
        .spawn()
        .map_err(|error| format!("Could not start pw-cat. {error}"))?;
    let mut output = recorder
        .stdout
        .take()
        .ok_or_else(|| "pw-cat has no output.".to_string())?;
    let frame_bytes = usize::from(FORMAT.channels) * size_of::<f32>();
    let reader = thread::spawn(move || {
        let mut buffer = vec![0u8; CHUNK_FRAMES * frame_bytes];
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
            sink.push_arrived(FORMAT, samples_from_le_bytes(&buffer[..complete]))?;
            buffer.copy_within(complete..filled, 0);
            filled -= complete;
        }
    });
    let linker = match target {
        Target::System => None,
        Target::Application(application) => {
            let (stop, stopped) = mpsc::channel();
            Some(Linker {
                stop,
                thread: thread::spawn(move || {
                    keep_linking(
                        || link_missing(&capture, &application),
                        &stopped,
                        LINK_INTERVAL,
                    )
                }),
            })
        }
    };
    Ok(Box::new(Recorder {
        recorder,
        reader,
        linker,
    }))
}

pub fn request_microphone() -> Result<(), CaptureError> {
    Ok(())
}

pub fn microphones() -> Result<Vec<Device>, String> {
    Ok(Vec::new())
}

pub fn start_microphone(_: Option<&str>, _: Sink) -> Result<Box<dyn Stream>, CaptureError> {
    Err(CaptureError::MicrophoneMissing)
}

#[cfg(test)]
#[path = "../../../tests/unit/desktop/capture/linux.rs"]
mod tests;
