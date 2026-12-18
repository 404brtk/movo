mod encoder;
mod icons;
#[cfg_attr(target_os = "linux", path = "capture/linux.rs")]
#[cfg_attr(target_os = "macos", path = "capture/macos.rs")]
#[cfg_attr(windows, path = "capture/windows.rs")]
mod platform;
mod timeline;

use crate::{capture_panel, capture_tray, notifications, service::Service};
use encoder::{Encoder, Format, Sink};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::{
    collections::HashMap,
    fs,
    path::{Path, PathBuf},
    sync::{Arc, LazyLock, Mutex},
    thread,
    time::{Duration, SystemTime, UNIX_EPOCH},
};
use tauri::{AppHandle, Emitter, Manager, State};
use uuid::Uuid;

const LEVEL_INTERVAL: Duration = Duration::from_millis(100);
const MAX_TITLE_CHARS: usize = 200;

type Connect = Box<dyn FnOnce(Format) -> Result<Sink, String> + Send>;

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
    fn pauses_playback(&self) -> bool {
        matches!(self, Self::System) && platform::SYSTEM_CAPTURE_HEARS_MOVO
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
    source: Option<String>,
    started_at: u64,
    transcribe: bool,
    tag_ids: Vec<String>,
    pauses_playback: bool,
}

struct Recording {
    details: Details,
    path: PathBuf,
    stream: platform::Stream,
    encoder: Encoder,
}

impl Recording {
    fn discard(self) {
        if let Err(error) = self.stream.stop() {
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
    Recording(Recording),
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
        title: String,
        source: Option<String>,
        started_at: u64,
        pauses_playback: bool,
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
            Self::Recording(Recording { details, .. }) => Status::Recording {
                title: details.title.clone(),
                source: details.source.clone(),
                started_at: details.started_at,
                pauses_playback: details.pauses_playback,
            },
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

fn saving_recording(phase: Phase) -> Step<Recording> {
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
        })
    }

    pub fn active(&self) -> bool {
        !matches!(*self.phase.lock().unwrap(), Phase::Idle)
    }

    pub fn discard_all(&self) {
        std::mem::replace(&mut *self.phase.lock().unwrap(), Phase::Idle).discard();
    }

    fn advance<T>(&self, step: impl FnOnce(Phase) -> Step<T>) -> Result<(T, Status), Value> {
        let mut phase = self.phase.lock().unwrap();
        match step(std::mem::replace(&mut *phase, Phase::Idle)) {
            Step::Taken(taken, next) => {
                let status = next.status();
                *phase = next;
                Ok((taken, status))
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

fn announce(app: &AppHandle, status: Status) {
    if let Err(error) = app.emit("capture-status", &status) {
        eprintln!("Could not report the audio capture status: {error}");
    }
    capture_tray::show(app, &status);
    capture_panel::follow(app, &status);
}

fn change(app: &AppHandle, phase: Phase) {
    let status = phase.status();
    *app.state::<Captures>().phase.lock().unwrap() = phase;
    announce(app, status);
}

fn unix_millis() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |elapsed| elapsed.as_millis() as u64)
}

async fn blocking<T: Send + 'static>(work: impl FnOnce() -> T + Send + 'static) -> T {
    tauri::async_runtime::spawn_blocking(work)
        .await
        .expect("Audio capture work panicked")
}

#[tauri::command]
pub async fn capture_support() -> Support {
    Support {
        unavailable: blocking(platform::unsupported).await,
        system_pauses_playback: Target::System.pauses_playback(),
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
    application: Option<Application>,
    title: String,
    transcribe: bool,
    tag_ids: Vec<String>,
) -> Result<(), Value> {
    if !valid_title(&title) {
        return Err(failure("captureTitle"));
    }
    let source = application
        .as_ref()
        .map(|application| application.name.clone());
    let target = application.map_or(Target::System, |application| {
        Target::Application(application.id)
    });
    let pauses_playback = target.pauses_playback();
    {
        let captures = app.state::<Captures>();
        let mut phase = captures.phase.lock().unwrap();
        if !matches!(*phase, Phase::Idle) {
            return Err(failure("captureBusy"));
        }
        *phase = Phase::Starting { pauses_playback };
    }
    announce(&app, Status::Starting { pauses_playback });
    let details = Details {
        id: Uuid::new_v4().to_string(),
        title,
        source,
        started_at: 0,
        transcribe,
        tag_ids,
        pauses_playback,
    };
    match begin(&app, &service, details, target).await {
        Ok(recording) => {
            let id = recording.details.id.clone();
            change(&app, Phase::Recording(recording));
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
    target: Target,
) -> Result<Recording, Value> {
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
    let (stream, encoder) = blocking(move || {
        let slot = Arc::new(Mutex::new(None));
        let connected = slot.clone();
        let connect: Connect = Box::new(move |format| {
            let (encoder, sink) = Encoder::start(&ffmpeg, &output, format)?;
            *connected.lock().unwrap() = Some(encoder);
            Ok(sink)
        });
        let stream = platform::start(target, connect);
        let started = slot.lock().unwrap().take();
        match (stream, started) {
            (Ok(stream), Some(encoder)) => Ok((stream, encoder)),
            (Ok(stream), None) => {
                stream.stop()?;
                Err("The audio source did not start.".to_string())
            }
            (Err(error), encoder) => {
                if let Some(encoder) = encoder {
                    encoder.abort();
                }
                Err(error)
            }
        }
    })
    .await
    .map_err(|error| {
        remove(&path);
        failed(error)
    })?;
    details.started_at = unix_millis();
    Ok(Recording {
        details,
        path,
        stream,
        encoder,
    })
}

fn watch(app: AppHandle, id: String) {
    thread::spawn(move || {
        loop {
            thread::sleep(LEVEL_INTERVAL);
            let (peak, ended) = match &*app.state::<Captures>().phase.lock().unwrap() {
                Phase::Recording(recording) if recording.details.id == id => (
                    recording.encoder.take_peak(),
                    recording.stream.ended() || recording.encoder.failed(),
                ),
                _ => return,
            };
            if let Err(error) = app.emit("capture-level", peak) {
                eprintln!("Could not report the audio level: {error}");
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
    let (recording, status) = app.state::<Captures>().advance(saving_recording)?;
    announce(app, status);
    let Recording {
        details,
        path,
        stream,
        encoder,
    } = recording;
    match blocking(move || (stream.stop(), encoder.finish())).await {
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
pub async fn stop_capture(app: AppHandle) -> Result<(), Value> {
    stop(&app).await
}

#[tauri::command]
pub async fn retry_capture(app: AppHandle) -> Result<(), Value> {
    let ((details, path), status) = app.state::<Captures>().advance(saving_failed)?;
    announce(&app, status);
    save(&app, details, path).await
}

#[tauri::command]
pub async fn discard_capture(app: AppHandle) -> Result<(), Value> {
    let (previous, status) = app.state::<Captures>().advance(discarding)?;
    blocking(move || previous.discard()).await;
    announce(&app, status);
    Ok(())
}

#[cfg(test)]
#[path = "../../tests/unit/desktop/capture.rs"]
mod tests;
