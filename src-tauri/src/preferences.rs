use crate::{files::write_atomic, language::Language};
use serde::{Deserialize, Serialize};
use std::{fs, io, path::PathBuf, sync::Mutex};
use tauri::{AppHandle, Manager, State};
use tauri_plugin_window_state::{AppHandleExt, Builder, StateFlags};

#[derive(Clone, Copy, Default, Deserialize, Serialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub enum CloseAction {
    #[default]
    Ask,
    Minimize,
    Quit,
}

#[derive(Clone, Copy, Deserialize, Serialize, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct Preferences {
    pub close_action: CloseAction,
    remember_window: bool,
    check_updates: bool,
}

impl Default for Preferences {
    fn default() -> Self {
        Self {
            close_action: CloseAction::Ask,
            remember_window: true,
            check_updates: true,
        }
    }
}

#[derive(Clone, Debug, Default, Deserialize, Serialize, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct CaptureShortcut {
    pub keys: Option<String>,
    pub captures_system: bool,
}

#[derive(Clone, Default, Deserialize, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
struct StoredPreferences {
    #[serde(flatten)]
    window: Preferences,
    #[serde(default)]
    language: Language,
    #[serde(default)]
    capture_shortcut: CaptureShortcut,
}

pub struct Settings {
    directory: PathBuf,
    preferences: Mutex<StoredPreferences>,
}

impl Settings {
    fn load(directory: PathBuf) -> io::Result<Self> {
        fs::create_dir_all(&directory)?;
        let preferences = match fs::read(directory.join("desktop.json")) {
            Ok(data) => serde_json::from_slice(&data).map_err(io::Error::other)?,
            Err(error) if error.kind() == io::ErrorKind::NotFound => StoredPreferences::default(),
            Err(error) => return Err(error),
        };
        Ok(Self {
            directory,
            preferences: Mutex::new(preferences),
        })
    }

    fn update(&self, change: impl FnOnce(&mut StoredPreferences)) -> io::Result<()> {
        let mut current = self.preferences.lock().unwrap();
        let mut next = current.clone();
        change(&mut next);
        if next == *current {
            return Ok(());
        }
        write_atomic(&self.directory.join("desktop.json"), |file| {
            serde_json::to_writer(file, &next).map_err(io::Error::other)
        })?;
        *current = next;
        Ok(())
    }

    fn save(&self, next: Preferences) -> io::Result<()> {
        self.update(|stored| stored.window = next)
    }

    pub fn language(&self) -> Language {
        self.preferences.lock().unwrap().language
    }

    pub fn remember_close_action(&self, close_action: CloseAction) -> io::Result<()> {
        self.update(|stored| stored.window.close_action = close_action)
    }

    pub fn remember_language(&self, language: Language) -> io::Result<()> {
        self.update(|stored| stored.language = language)
    }

    pub fn capture_shortcut(&self) -> CaptureShortcut {
        self.preferences.lock().unwrap().capture_shortcut.clone()
    }

    pub fn remember_capture_shortcut(&self, shortcut: CaptureShortcut) -> io::Result<()> {
        self.update(|stored| stored.capture_shortcut = shortcut)
    }

    fn window_file(&self) -> PathBuf {
        self.directory.join("window.json")
    }

    fn finish_window(&self, save: impl FnOnce(StateFlags)) {
        if self.preferences.lock().unwrap().window.remember_window {
            save(window_flags());
        } else if let Err(error) = fs::remove_file(self.window_file())
            && error.kind() != io::ErrorKind::NotFound
        {
            eprintln!("Could not clear window state: {error}");
        }
    }
}

fn window_flags() -> StateFlags {
    StateFlags::SIZE | StateFlags::POSITION | StateFlags::MAXIMIZED
}

pub fn setup(app: &AppHandle) -> Result<(), Box<dyn std::error::Error>> {
    let directory = match std::env::var_os("MOVO_DATA_DIR") {
        Some(path) => PathBuf::from(path),
        None => app.path().app_config_dir()?,
    };
    let settings = Settings::load(directory)?;
    let mut plugin = Builder::new()
        .with_filename(
            settings
                .window_file()
                .to_str()
                .ok_or("Invalid settings path")?,
        )
        .with_state_flags(window_flags())
        .with_denylist(&["capture"]);
    if !settings.preferences.lock().unwrap().window.remember_window {
        plugin = plugin.skip_initial_state("main");
    }
    app.plugin(plugin.build())?;
    app.manage(settings);
    Ok(())
}

pub fn finish_update(app: &AppHandle) {
    app.state::<Settings>().finish_window(|flags| {
        if let Err(error) = app.save_window_state(flags) {
            eprintln!("Could not save window state: {error}");
        }
    });
}

pub fn finish(app: &AppHandle) {
    if let Some(settings) = app.try_state::<Settings>() {
        settings.finish_window(|_| {});
    }
}

#[tauri::command]
pub fn window_preferences(settings: State<'_, Settings>) -> Preferences {
    settings.preferences.lock().unwrap().window
}

#[tauri::command]
pub async fn set_window_preferences(
    settings: State<'_, Settings>,
    preferences: Preferences,
) -> Result<(), String> {
    settings
        .save(preferences)
        .map_err(|error| format!("Could not save window preferences. {error}"))
}

#[cfg(test)]
#[path = "../../tests/integration/desktop/preferences.rs"]
mod tests;
