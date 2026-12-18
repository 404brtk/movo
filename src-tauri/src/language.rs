use crate::{capture, capture_tray, preferences::Settings};
use serde::{Deserialize, Serialize};
use std::sync::LazyLock;
use tauri::{
    AppHandle, Emitter, Manager, Wry,
    menu::{Menu, MenuBuilder, MenuItem},
};

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct QueueText {
    pub completed: String,
    pub failed: String,
    pub finished: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Messages {
    open: String,
    pub capture_audio: String,
    pub stop_capture: String,
    pub capturing: String,
    pub capture_saved: String,
    pub capture_failed: String,
    quit_app: String,
    pub restart: String,
    pub quit: String,
    pub keep_running: String,
    pub confirm_quit: String,
    pub confirm_quit_capture: String,
    pub startup_failed: String,
    pub library_busy: String,
    pub port_busy: String,
    pub invalid_configuration: String,
    pub startup_timeout: String,
    pub service_stopped: String,
    pub link_failed: String,
    pub transcription: QueueText,
    pub download: QueueText,
    pub retry: String,
    pub queue_result: String,
    pub model_ready: String,
    pub model_failed: String,
}

#[derive(Clone, Copy, Debug, Default, Deserialize, Serialize, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum Language {
    #[default]
    En,
    Pl,
}

impl Language {
    pub fn messages(self) -> &'static Messages {
        static EN: LazyLock<Messages> = LazyLock::new(|| {
            serde_json::from_str(include_str!("../../src/web/locales/en/desktop.json"))
                .expect("Invalid English desktop messages")
        });
        static PL: LazyLock<Messages> = LazyLock::new(|| {
            serde_json::from_str(include_str!("../../src/web/locales/pl/desktop.json"))
                .expect("Invalid Polish desktop messages")
        });
        match self {
            Self::En => &EN,
            Self::Pl => &PL,
        }
    }
}

pub struct TrayLabels {
    open: MenuItem<Wry>,
    pub capture: MenuItem<Wry>,
    quit: MenuItem<Wry>,
}

pub fn messages(app: &AppHandle) -> &'static Messages {
    app.try_state::<Settings>()
        .map(|settings| settings.language())
        .unwrap_or_default()
        .messages()
}

pub fn menu(app: &AppHandle) -> tauri::Result<Menu<Wry>> {
    let labels = messages(app);
    let open = MenuItem::with_id(app, "show", &labels.open, true, None::<&str>)?;
    let capture = MenuItem::with_id(app, "capture", &labels.capture_audio, true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", &labels.quit_app, true, None::<&str>)?;
    let menu = MenuBuilder::new(app)
        .item(&open)
        .item(&capture)
        .separator()
        .item(&quit)
        .build()?;
    app.manage(TrayLabels {
        open,
        capture,
        quit,
    });
    Ok(menu)
}

#[tauri::command]
pub fn set_desktop_language(app: AppHandle, language: Language) -> tauri::Result<()> {
    let tray = app.state::<TrayLabels>();
    let labels = language.messages();
    tray.open.set_text(&labels.open)?;
    tray.quit.set_text(&labels.quit_app)?;
    app.state::<Settings>().remember_language(language)?;
    capture_tray::show(&app, &capture::status(&app));
    app.emit_to("capture", "desktop-language", language)?;
    Ok(())
}
