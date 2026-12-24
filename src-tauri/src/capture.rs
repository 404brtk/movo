mod encoder;
mod icons;
pub mod microphone;
mod mixer;
#[cfg_attr(target_os = "linux", path = "capture/linux.rs")]
#[cfg_attr(target_os = "macos", path = "capture/macos.rs")]
#[cfg_attr(windows, path = "capture/windows.rs")]
mod platform;
pub mod preview;
mod sink;
mod track;
mod voice;

use crate::{capture_panel, capture_tray, notifications, service::Service};
use encoder::Encoder;
use microphone::{Microphone, PermissionRequests, request_permission};
use mixer::Layout;
use preview::Preview;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sink::Input;
use std::{
    collections::HashMap,
    fmt, fs,
    path::{Path, PathBuf},
    sync::{LazyLock, Mutex},
    thread,
    time::{Duration, SystemTime, UNIX_EPOCH},
};
use tauri::{AppHandle, Emitter, Manager, State};
use uuid::Uuid;

const LEVEL_INTERVAL: Duration = Duration::from_millis(100);
const MAX_TITLE_CHARS: usize = 200;

trait Stream: Send {
    fn ended(&self) -> bool;
    fn stop(self: Box<Self>) -> Result<(), String>;
}

#[derive(Clone, Debug, PartialEq)]
pub enum CaptureError {
    MicrophoneDenied,
    MicrophoneMissing,
    Failed(String),
}

impl fmt::Display for CaptureError {
    fn fmt(&self, formatter: &mut fmt::Formatter) -> fmt::Result {
        formatter.write_str(match self {
            Self::MicrophoneDenied => "The system does not allow movo to use the microphone.",
            Self::MicrophoneMissing => "The microphone is not connected.",
            Self::Failed(detail) => detail,
        })
    }
}

impl From<String> for CaptureError {
    fn from(detail: String) -> Self {
        Self::Failed(detail)
    }
}

impl From<CaptureError> for Value {
    fn from(error: CaptureError) -> Self {
        match error {
            CaptureError::MicrophoneDenied => failure("microphoneDenied"),
            CaptureError::MicrophoneMissing => failure("microphoneMissing"),
            CaptureError::Failed(detail) => failed(detail),
        }
    }
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq)]
pub struct Application {
    id: String,
    name: String,
    #[serde(default)]
    icon: Option<String>,
}

enum Target {
    System,
    Application(String),
}

impl Target {
    fn hears_movo(&self) -> bool {
        matches!(self, Self::System) && platform::SYSTEM_CAPTURE_HEARS_MOVO
    }
}

#[derive(Clone, Debug, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum Source {
    System,
    Application { id: String, name: String },
    Microphone,
}

#[derive(Clone, Copy, Debug, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub enum Kind {
    System,
    Application,
    Microphone,
}

impl Source {
    fn into_parts(self) -> (Kind, Option<String>, Option<Target>) {
        match self {
            Self::System => (Kind::System, None, Some(Target::System)),
            Self::Application { id, name } => {
                (Kind::Application, Some(name), Some(Target::Application(id)))
            }
            Self::Microphone => (Kind::Microphone, None, None),
        }
    }
}

struct Inputs {
    computer: Option<Target>,
    microphone: Option<microphone::Choice>,
}

impl Inputs {
    fn new(
        computer: Option<Target>,
        microphone: Option<microphone::Choice>,
    ) -> Result<Self, String> {
        if computer.is_none() && microphone.is_none() {
            return Err("A capture needs the computer sound or a microphone.".into());
        }
        Ok(Self {
            computer,
            microphone,
        })
    }

    fn pauses_playback(&self) -> bool {
        self.microphone.is_some() || self.computer.as_ref().is_some_and(Target::hears_movo)
    }

    fn layout(&self) -> Layout {
        match (&self.computer, &self.microphone) {
            (Some(_), Some(_)) => Layout::ComputerAndMicrophone,
            (Some(_), None) => Layout::Computer,
            (None, _) => Layout::Microphone,
        }
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Support {
    unavailable: Option<&'static str>,
    system_pauses_playback: bool,
}

#[derive(Clone)]
struct Details {
    id: String,
    title: String,
    kind: Kind,
    source: Option<String>,
    started_at: u64,
    transcribe: bool,
    tag_ids: Vec<String>,
    pauses_playback: bool,
}

struct Streams {
    microphone: Option<Microphone>,
    computer: Option<Box<dyn Stream>>,
}

impl Streams {
    fn open(
        microphone: Option<impl FnOnce() -> Result<Microphone, CaptureError>>,
        computer: Option<impl FnOnce() -> Result<Box<dyn Stream>, CaptureError>>,
    ) -> Result<Self, CaptureError> {
        let microphone = microphone.map(|open| open()).transpose()?;
        match computer.map(|open| open()).transpose() {
            Ok(computer) => Ok(Self {
                microphone,
                computer,
            }),
            Err(error) => {
                if let Some(microphone) = microphone {
                    microphone.stop();
                }
                Err(error)
            }
        }
    }

    fn close(self) -> Result<(), String> {
        if let Some(microphone) = self.microphone {
            microphone.stop();
        }
        self.computer.map_or(Ok(()), |computer| computer.stop())
    }
}

#[derive(Clone, Copy, Debug, Serialize, PartialEq)]
pub struct MicrophoneStatus {
    pub muted: bool,
    pub connected: bool,
}

struct Recording {
    details: Details,
    path: PathBuf,
    streams: Streams,
    encoder: Encoder,
    microphone: Option<MicrophoneStatus>,
}

impl Recording {
    fn ended(&self) -> bool {
        self.encoder.failed()
            || self
                .streams
                .computer
                .as_ref()
                .is_some_and(|computer| computer.ended())
    }

    fn refresh_connection(&mut self) -> bool {
        let (Some(status), Some(microphone)) = (&mut self.microphone, &self.streams.microphone)
        else {
            return false;
        };
        let connected = microphone.connected();
        std::mem::replace(&mut status.connected, connected) != connected
    }

    fn finish(self, stopped: Duration) -> (Result<(), String>, Result<(), String>) {
        self.encoder.end_at(stopped);
        let recorded = self.streams.close().and(self.encoder.kept_up());
        (recorded, self.encoder.finish())
    }

    fn discard(self) {
        if let Err(error) = self.streams.close() {
            eprintln!("The discarded audio capture had failed: {error}");
        }
        self.encoder.abort();
        remove(&self.path);
    }
}

enum Phase {
    Idle,
    Starting {
        pauses_playback: bool,
    },
    Recording(Box<Recording>),
    Saving(Details),
    Failed {
        details: Details,
        path: Option<PathBuf>,
        error: Value,
    },
}

#[derive(Clone, Debug, Serialize, PartialEq)]
#[serde(
    tag = "state",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum Status {
    Idle,
    Starting {
        pauses_playback: bool,
    },
    Recording {
        kind: Kind,
        title: String,
        source: Option<String>,
        started_at: u64,
        pauses_playback: bool,
        microphone: Option<MicrophoneStatus>,
    },
    Saving {
        title: String,
        pauses_playback: bool,
    },
    Failed {
        title: String,
        error: Value,
        retryable: bool,
    },
}

impl Phase {
    fn status(&self) -> Status {
        match self {
            Self::Idle => Status::Idle,
            Self::Starting { pauses_playback } => Status::Starting {
                pauses_playback: *pauses_playback,
            },
            Self::Recording(recording) => {
                let details = &recording.details;
                Status::Recording {
                    kind: details.kind,
                    title: details.title.clone(),
                    source: details.source.clone(),
                    started_at: details.started_at,
                    pauses_playback: details.pauses_playback,
                    microphone: recording.microphone,
                }
            }
            Self::Saving(details) => Status::Saving {
                title: details.title.clone(),
                pauses_playback: details.pauses_playback,
            },
            Self::Failed {
                details,
                path,
                error,
            } => Status::Failed {
                title: details.title.clone(),
                error: error.clone(),
                retryable: path.is_some(),
            },
        }
    }

    fn discard(self) {
        match self {
            Self::Recording(recording) => recording.discard(),
            Self::Failed {
                path: Some(path), ..
            } => remove(&path),
            _ => {}
        }
    }
}

enum Step<T> {
    Taken(T, Phase),
    Kept(Phase),
}

fn saving_recording(phase: Phase) -> Step<Box<Recording>> {
    match phase {
        Phase::Recording(recording) => {
            let saving = Phase::Saving(recording.details.clone());
            Step::Taken(recording, saving)
        }
        other => Step::Kept(other),
    }
}

fn saving_failed(phase: Phase) -> Step<(Details, PathBuf)> {
    match phase {
        Phase::Failed {
            details,
            path: Some(path),
            ..
        } => {
            let saving = Phase::Saving(details.clone());
            Step::Taken((details, path), saving)
        }
        other => Step::Kept(other),
    }
}

fn discarding(phase: Phase) -> Step<Phase> {
    match phase {
        Phase::Recording(_) | Phase::Failed { .. } => Step::Taken(phase, Phase::Idle),
        other => Step::Kept(other),
    }
}

pub struct Captures {
    directory: PathBuf,
    phase: Mutex<Phase>,
    announcing: Mutex<()>,
    preview: Preview,
    permission_requests: PermissionRequests,
}

impl Captures {
    pub fn new(directory: PathBuf) -> std::io::Result<Self> {
        if directory.exists() {
            fs::remove_dir_all(&directory)?;
        }
        fs::create_dir_all(&directory)?;
        Ok(Self {
            directory,
            phase: Mutex::new(Phase::Idle),
            announcing: Mutex::default(),
            preview: Preview::default(),
            permission_requests: PermissionRequests::default(),
        })
    }

    pub fn active(&self) -> bool {
        !matches!(*self.phase.lock().unwrap(), Phase::Idle)
    }

    pub fn requests_permission(&self) -> bool {
        self.permission_requests.pending()
    }

    pub fn discard_all(&self) {
        self.preview.close();
        std::mem::replace(&mut *self.phase.lock().unwrap(), Phase::Idle).discard();
    }

    fn mute_microphone(&self, muted: bool) -> Result<(), Value> {
        let mut phase = self.phase.lock().unwrap();
        let Phase::Recording(recording) = &mut *phase else {
            return Err(failure("captureMissing"));
        };
        let Some(microphone) = &mut recording.microphone else {
            return Err(failure("captureMissing"));
        };
        recording
            .encoder
            .mute(platform::clock(), muted)
            .map_err(failed)?;
        microphone.muted = muted;
        Ok(())
    }

    fn advance<T>(&self, step: impl FnOnce(Phase) -> Step<T>) -> Result<T, Value> {
        let mut phase = self.phase.lock().unwrap();
        match step(std::mem::replace(&mut *phase, Phase::Idle)) {
            Step::Taken(taken, next) => {
                *phase = next;
                Ok(taken)
            }
            Step::Kept(unchanged) => {
                *phase = unchanged;
                Err(failure("captureMissing"))
            }
        }
    }
}

fn remove(path: &Path) {
    if let Err(error) = fs::remove_file(path)
        && error.kind() != std::io::ErrorKind::NotFound
    {
        eprintln!("Could not remove the audio capture: {error}");
    }
}

pub fn failure(code: &str) -> Value {
    static MESSAGES: LazyLock<HashMap<String, String>> = LazyLock::new(|| {
        serde_json::from_str(include_str!(
            "../../src/shared/contracts/error-messages.json"
        ))
        .expect("Invalid error messages")
    });
    json!({ "code": code, "error": MESSAGES.get(code).expect("Unknown error code") })
}

fn failed(detail: impl std::fmt::Display) -> Value {
    eprintln!("Audio capture failed: {detail}");
    failure("captureFailed")
}

fn valid_title(title: &str) -> bool {
    let length = title.chars().count();
    (1..=MAX_TITLE_CHARS).contains(&length)
        && title.trim() == title
        && !title
            .chars()
            .any(|character| character.is_control() || matches!(character, '/' | '\\'))
}

fn announce(app: &AppHandle) {
    let captures = app.state::<Captures>();
    let _in_order = captures.announcing.lock().unwrap();
    let status = status(app);
    if let Err(error) = app.emit("capture-status", &status) {
        eprintln!("Could not report the audio capture status: {error}");
    }
    capture_tray::show(app, &status);
    capture_panel::follow(app);
}

fn change(app: &AppHandle, phase: Phase) {
    *app.state::<Captures>().phase.lock().unwrap() = phase;
    announce(app);
}

fn unix_millis() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |elapsed| elapsed.as_millis() as u64)
}

fn blocking<T: Send + 'static>(
    work: impl FnOnce() -> T + Send + 'static,
) -> impl Future<Output = T> + Send {
    let running = tauri::async_runtime::spawn_blocking(work);
    async { running.await.expect("Audio capture work panicked") }
}

#[tauri::command]
pub async fn capture_support() -> Support {
    Support {
        unavailable: blocking(platform::unsupported).await,
        system_pauses_playback: Target::System.hears_movo(),
    }
}

#[tauri::command]
pub async fn capture_sources() -> Result<Vec<Application>, Value> {
    let mut applications = blocking(platform::applications).await.map_err(failed)?;
    applications.sort_by_key(|application| application.name.to_lowercase());
    Ok(applications)
}

pub fn status(app: &AppHandle) -> Status {
    app.state::<Captures>().phase.lock().unwrap().status()
}

#[tauri::command]
pub fn capture_status(captures: State<'_, Captures>) -> Status {
    captures.phase.lock().unwrap().status()
}

#[tauri::command]
pub async fn start_capture(
    app: AppHandle,
    service: State<'_, Service>,
    source: Source,
    microphone: Option<microphone::Choice>,
    title: String,
    transcribe: bool,
    tag_ids: Vec<String>,
) -> Result<(), Value> {
    if !valid_title(&title) {
        return Err(failure("captureTitle"));
    }
    let (kind, source, computer) = source.into_parts();
    let inputs = Inputs::new(computer, microphone).map_err(failed)?;
    let pauses_playback = inputs.pauses_playback();
    {
        let captures = app.state::<Captures>();
        let mut phase = captures.phase.lock().unwrap();
        if !matches!(*phase, Phase::Idle) {
            return Err(failure("captureBusy"));
        }
        *phase = Phase::Starting { pauses_playback };
        captures.preview.close();
    }
    announce(&app);
    let details = Details {
        id: Uuid::new_v4().to_string(),
        title,
        kind,
        source,
        started_at: 0,
        transcribe,
        tag_ids,
        pauses_playback,
    };
    match begin(&app, &service, details, inputs).await {
        Ok(recording) => {
            let id = recording.details.id.clone();
            change(&app, Phase::Recording(Box::new(recording)));
            watch(app, id);
            Ok(())
        }
        Err(error) => {
            change(&app, Phase::Idle);
            Err(error)
        }
    }
}

async fn begin(
    app: &AppHandle,
    service: &Service,
    mut details: Details,
    inputs: Inputs,
) -> Result<Recording, Value> {
    if inputs.microphone.is_some() {
        request_permission(app).await?;
    }
    let prepared = service
        .request(
            details.id.clone(),
            json!({
                "type": "prepareCapture",
                "transcribe": details.transcribe,
                "tagIds": details.tag_ids,
            }),
        )
        .await
        .map_err(failed)?;
    let ffmpeg = PathBuf::from(prepared["ffmpeg"].as_str().ok_or(prepared.clone())?);
    let path = app
        .state::<Captures>()
        .directory
        .join(format!("{}.m4a", details.id));
    let output = path.clone();
    let microphone = inputs.microphone.as_ref().map(|_| MicrophoneStatus {
        muted: false,
        connected: true,
    });
    let (streams, encoder) = blocking(move || record(&ffmpeg, &output, inputs))
        .await
        .inspect_err(|_| remove(&path))?;
    details.started_at = unix_millis();
    Ok(Recording {
        details,
        path,
        streams,
        encoder,
        microphone,
    })
}

fn record(
    ffmpeg: &Path,
    output: &Path,
    inputs: Inputs,
) -> Result<(Streams, Encoder), CaptureError> {
    let encoder = Encoder::start(ffmpeg, output, inputs.layout())?;
    let microphone = inputs
        .microphone
        .map(|choice| || Microphone::open(choice, encoder.sink(Input::Microphone)));
    let computer = inputs
        .computer
        .map(|target| || platform::start(target, encoder.sink(Input::Computer)));
    let started = Streams::open(microphone, computer).and_then(|streams| {
        match encoder.begin(platform::clock()) {
            Ok(()) => Ok(streams),
            Err(error) => {
                streams.close()?;
                Err(error.into())
            }
        }
    });
    match started {
        Ok(streams) => Ok((streams, encoder)),
        Err(error) => {
            encoder.abort();
            Err(error)
        }
    }
}

fn watch(app: AppHandle, id: String) {
    thread::spawn(move || {
        loop {
            thread::sleep(LEVEL_INTERVAL);
            let (levels, ended, connection_changed) = {
                let captures = app.state::<Captures>();
                let mut phase = captures.phase.lock().unwrap();
                match &mut *phase {
                    Phase::Recording(recording) if recording.details.id == id => (
                        recording.encoder.take_levels(),
                        recording.ended(),
                        recording.refresh_connection(),
                    ),
                    _ => return,
                }
            };
            if let Err(error) = app.emit("capture-level", levels) {
                eprintln!("Could not report the audio level: {error}");
            }
            if connection_changed {
                announce(&app);
            }
            if ended {
                let app = app.clone();
                tauri::async_runtime::spawn(async move {
                    let _ = stop(&app).await;
                });
                return;
            }
        }
    });
}

fn fail(
    app: &AppHandle,
    details: Details,
    path: Option<PathBuf>,
    error: Value,
) -> Result<(), Value> {
    change(
        app,
        Phase::Failed {
            details,
            path,
            error: error.clone(),
        },
    );
    notifications::capture_failed(app);
    Err(error)
}

pub async fn stop(app: &AppHandle) -> Result<(), Value> {
    let stopped = platform::clock();
    let recording = app.state::<Captures>().advance(saving_recording)?;
    let details = recording.details.clone();
    let path = recording.path.clone();
    let finished = blocking(move || recording.finish(stopped));
    announce(app);
    match finished.await {
        (_, Err(error)) => {
            remove(&path);
            fail(app, details, None, failed(error))
        }
        (Err(error), Ok(())) => fail(app, details, Some(path), failed(error)),
        (Ok(()), Ok(())) => save(app, details, path).await,
    }
}

async fn save(app: &AppHandle, details: Details, path: PathBuf) -> Result<(), Value> {
    let reply = app
        .state::<Service>()
        .request(
            Uuid::new_v4().to_string(),
            json!({
                "type": "saveCapture",
                "path": path,
                "name": format!("{}.m4a", details.title),
                "transcribe": details.transcribe,
                "tagIds": details.tag_ids,
            }),
        )
        .await
        .map_err(failed);
    match reply {
        Ok(Value::Object(reply)) if reply.contains_key("item") => {
            remove(&path);
            if let Err(error) = app.emit("capture-saved", &reply["item"]) {
                eprintln!("Could not report the saved audio capture: {error}");
            }
            change(app, Phase::Idle);
            notifications::capture_saved(app, &reply["item"]);
            Ok(())
        }
        Ok(error) | Err(error) => fail(app, details, Some(path), error),
    }
}

#[tauri::command]
pub async fn mute_capture_microphone(app: AppHandle, muted: bool) -> Result<(), Value> {
    app.state::<Captures>().mute_microphone(muted)?;
    announce(&app);
    Ok(())
}

#[tauri::command]
pub async fn stop_capture(app: AppHandle) -> Result<(), Value> {
    stop(&app).await
}

#[tauri::command]
pub async fn retry_capture(app: AppHandle) -> Result<(), Value> {
    let (details, path) = app.state::<Captures>().advance(saving_failed)?;
    announce(&app);
    save(&app, details, path).await
}

#[tauri::command]
pub async fn discard_capture(app: AppHandle) -> Result<(), Value> {
    let previous = app.state::<Captures>().advance(discarding)?;
    blocking(move || previous.discard()).await;
    announce(&app);
    Ok(())
}

#[cfg(test)]
#[path = "../../tests/helpers/desktop/fake_stream.rs"]
mod fake_stream;
#[cfg(test)]
#[path = "../../tests/integration/desktop/capture/hardware.rs"]
mod hardware_tests;
#[cfg(test)]
#[path = "../../tests/helpers/desktop/noise.rs"]
mod noise;
#[cfg(test)]
#[path = "../../tests/integration/desktop/capture.rs"]
mod recording_tests;
#[cfg(test)]
#[path = "../../tests/unit/desktop/capture.rs"]
mod tests;
