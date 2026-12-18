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

fn register(app: &AppHandle, keys: &str) -> bool {
    let Some(shortcut) = parse(keys) else {
        return false;
    };
    if app.global_shortcut().is_registered(shortcut) {
        return true;
    }
    match app.global_shortcut().register(shortcut) {
        Ok(()) => true,
        Err(error) => {
            eprintln!("Could not register the capture shortcut: {error}");
            false
        }
    }
}

fn unregister(app: &AppHandle, keys: &str) {
    if let Some(shortcut) = parse(keys)
        && app.global_shortcut().is_registered(shortcut)
        && let Err(error) = app.global_shortcut().unregister(shortcut)
    {
        eprintln!("Could not release the capture shortcut: {error}");
    }
}

fn bind(app: &AppHandle, keys: Option<&str>) -> Availability {
    match keys {
        Some(keys) if !register(app, keys) => Availability::Taken,
        _ => Availability::Ready,
    }
}

pub fn setup(app: &AppHandle) {
    let plugin = tauri_plugin_global_shortcut::Builder::new()
        .with_handler(|app, _, event| {
            if event.state == ShortcutState::Pressed {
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
        bind(
            app,
            app.state::<Settings>().capture_shortcut().keys.as_deref(),
        )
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
    let previous = settings.capture_shortcut();
    let mut availability = shortcuts.availability.lock().unwrap();
    let rebinds = *availability != Availability::Unsupported && previous.keys != shortcut.keys;
    if rebinds {
        if let Some(keys) = previous.keys.as_deref() {
            unregister(&app, keys);
        }
        if let Some(keys) = shortcut.keys.as_deref()
            && !register(&app, keys)
        {
            *availability = bind(&app, previous.keys.as_deref());
            return Err(capture::failure("captureShortcutTaken"));
        }
    }
    if let Err(error) = settings.remember_capture_shortcut(shortcut.clone()) {
        eprintln!("Could not save the capture shortcut: {error}");
        if rebinds {
            if let Some(keys) = shortcut.keys.as_deref() {
                unregister(&app, keys);
            }
            *availability = bind(&app, previous.keys.as_deref());
        }
        return Err(capture::failure("captureShortcutSave"));
    }
    if rebinds {
        *availability = Availability::Ready;
    }
    drop(availability);
    Ok(current(&settings, &shortcuts))
}

#[tauri::command]
pub fn pause_capture_shortcut(
    app: AppHandle,
    settings: State<'_, Settings>,
    shortcuts: State<'_, Shortcuts>,
    paused: bool,
) {
    let availability = shortcuts.availability.lock().unwrap();
    if *availability != Availability::Ready {
        return;
    }
    if let Some(keys) = settings.capture_shortcut().keys.as_deref() {
        if paused {
            unregister(&app, keys);
        } else {
            register(&app, keys);
        }
    }
}

#[cfg(test)]
#[path = "../../tests/unit/desktop/capture_shortcut.rs"]
mod tests;
