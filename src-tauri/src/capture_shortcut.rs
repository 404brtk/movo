use crate::{
    capture::{self, Status},
    capture_panel,
    preferences::{CaptureShortcut, Settings},
};
use serde::Serialize;
use serde_json::Value;
use std::sync::Mutex;
use tauri::{AppHandle, Manager, State};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};

pub const TOGGLE_ARGUMENT: &str = "--toggle-capture";

#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Availability {
    Ready,
    Taken,
    Unsupported,
}

pub struct Shortcuts {
    availability: Mutex<Availability>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ShortcutSettings {
    #[serde(flatten)]
    shortcut: CaptureShortcut,
    availability: Availability,
    command: String,
}

pub fn parse(keys: &str) -> Option<Shortcut> {
    let shortcut = keys.parse::<Shortcut>().ok()?;
    shortcut
        .mods
        .intersects(Modifiers::CONTROL | Modifiers::ALT | Modifiers::SUPER)
        .then_some(shortcut)
}

fn supported() -> bool {
    !(cfg!(target_os = "linux") && std::env::var_os("WAYLAND_DISPLAY").is_some())
}

trait Bindings {
    fn bind(&self, keys: Option<&str>) -> Availability;
    fn release(&self, keys: Option<&str>) -> Result<(), Value>;
}

impl Bindings for AppHandle {
    fn bind(&self, keys: Option<&str>) -> Availability {
        let Some(keys) = keys else {
            return Availability::Ready;
        };
        let Some(shortcut) = parse(keys) else {
            return Availability::Taken;
        };
        let manager = self.global_shortcut();
        if !manager.is_registered(shortcut)
            && let Err(error) = manager.register(shortcut)
        {
            eprintln!("Could not register the capture shortcut: {error}");
            return Availability::Taken;
        }
        Availability::Ready
    }

    fn release(&self, keys: Option<&str>) -> Result<(), Value> {
        if let Some(shortcut) = keys.and_then(parse)
            && self.global_shortcut().is_registered(shortcut)
        {
            self.global_shortcut()
                .unregister(shortcut)
                .map_err(|error| {
                    eprintln!("Could not release the capture shortcut: {error}");
                    capture::failure("captureShortcutRelease")
                })?;
        }
        Ok(())
    }
}

impl Availability {
    fn pause(
        &mut self,
        bindings: &impl Bindings,
        keys: Option<&str>,
        paused: bool,
    ) -> Result<(), Value> {
        if *self == Self::Unsupported {
            return Ok(());
        }
        if paused {
            bindings.release(keys)?;
        } else {
            *self = bindings.bind(keys);
        }
        Ok(())
    }

    fn replace(
        &mut self,
        bindings: &impl Bindings,
        previous: Option<&str>,
        next: Option<&str>,
        save: impl FnOnce() -> std::io::Result<()>,
    ) -> Result<(), Value> {
        let rebind = *self != Self::Unsupported && previous != next;
        if rebind {
            bindings.release(previous)?;
            if bindings.bind(next) == Self::Taken {
                *self = bindings.bind(previous);
                return Err(capture::failure("captureShortcutTaken"));
            }
        }
        if let Err(error) = save() {
            eprintln!("Could not save the capture shortcut: {error}");
            if rebind {
                let released = bindings.release(next);
                *self = bindings.bind(previous);
                released?;
            }
            return Err(capture::failure("captureShortcutSave"));
        }
        if rebind {
            *self = Self::Ready;
        }
        Ok(())
    }
}

pub fn setup(app: &AppHandle) {
    let plugin = tauri_plugin_global_shortcut::Builder::new()
        .with_handler(|app, shortcut, event| {
            if event.state == ShortcutState::Pressed
                && app
                    .state::<Settings>()
                    .capture_shortcut()
                    .keys
                    .as_deref()
                    .and_then(parse)
                    == Some(*shortcut)
            {
                toggle(app);
            }
        })
        .build();
    let availability = if !supported() {
        Availability::Unsupported
    } else if let Err(error) = app.plugin(plugin) {
        eprintln!("Global shortcuts are unavailable: {error}");
        Availability::Unsupported
    } else {
        app.bind(app.state::<Settings>().capture_shortcut().keys.as_deref())
    };
    app.manage(Shortcuts {
        availability: Mutex::new(availability),
    });
}

pub fn toggle(app: &AppHandle) {
    let handle = app.clone();
    if let Err(error) = app.run_on_main_thread(move || toggle_on_main_thread(&handle)) {
        eprintln!("Could not dispatch the capture shortcut: {error}");
    }
}

fn toggle_on_main_thread(app: &AppHandle) {
    if app.try_state::<capture::Captures>().is_none() {
        capture_panel::choose(app);
        return;
    }
    match capture::status(app) {
        Status::Idle => capture_panel::choose(app),
        Status::Recording { .. } => {
            let app = app.clone();
            tauri::async_runtime::spawn(async move {
                let _ = capture::stop(&app).await;
            });
        }
        Status::Failed { .. } => crate::restore(app),
        Status::Starting { .. } | Status::Saving { .. } => {}
    }
}

fn toggle_command() -> String {
    let executable = std::env::var_os("APPIMAGE")
        .map(std::path::PathBuf::from)
        .or_else(|| std::env::current_exe().ok())
        .map_or_else(|| "movo".into(), |path| path.display().to_string());
    format!("\"{executable}\" {TOGGLE_ARGUMENT}")
}

fn current(settings: &Settings, shortcuts: &Shortcuts) -> ShortcutSettings {
    ShortcutSettings {
        shortcut: settings.capture_shortcut(),
        availability: *shortcuts.availability.lock().unwrap(),
        command: toggle_command(),
    }
}

#[tauri::command]
pub fn capture_shortcut(
    settings: State<'_, Settings>,
    shortcuts: State<'_, Shortcuts>,
) -> ShortcutSettings {
    current(&settings, &shortcuts)
}

#[tauri::command]
pub fn set_capture_shortcut(
    app: AppHandle,
    settings: State<'_, Settings>,
    shortcuts: State<'_, Shortcuts>,
    shortcut: CaptureShortcut,
) -> Result<ShortcutSettings, Value> {
    if shortcut
        .keys
        .as_deref()
        .is_some_and(|keys| parse(keys).is_none())
    {
        return Err(capture::failure("captureShortcutInvalid"));
    }
    let mut availability = shortcuts.availability.lock().unwrap();
    let previous = settings.capture_shortcut();
    availability.replace(
        &app,
        previous.keys.as_deref(),
        shortcut.keys.as_deref(),
        || settings.remember_capture_shortcut(shortcut.clone()),
    )?;
    drop(availability);
    Ok(current(&settings, &shortcuts))
}

#[tauri::command]
pub fn pause_capture_shortcut(
    app: AppHandle,
    settings: State<'_, Settings>,
    shortcuts: State<'_, Shortcuts>,
    paused: bool,
) -> Result<ShortcutSettings, Value> {
    shortcuts.availability.lock().unwrap().pause(
        &app,
        settings.capture_shortcut().keys.as_deref(),
        paused,
    )?;
    Ok(current(&settings, &shortcuts))
}

#[cfg(test)]
#[path = "../../tests/unit/desktop/capture_shortcut.rs"]
mod tests;
