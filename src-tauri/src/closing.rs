use crate::{
    capture::{Captures, preview},
    language,
    preferences::{self, CloseAction, Settings},
};
use serde::Deserialize;
use std::sync::atomic::{AtomicBool, Ordering};
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons};

#[derive(Default)]
pub struct Closing {
    page_answers: AtomicBool,
    can_hide: AtomicBool,
}

impl Closing {
    pub fn allow_hiding(&self, can_hide: bool) {
        self.can_hide.store(can_hide, Ordering::Relaxed);
    }

    pub fn page_loading(&self) {
        self.page_answers.store(false, Ordering::Relaxed);
    }
}

#[derive(Clone, Copy, Debug, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub enum Choice {
    Quit,
    KeepRunning,
}

impl From<Choice> for CloseAction {
    fn from(choice: Choice) -> Self {
        match choice {
            Choice::Quit => CloseAction::Quit,
            Choice::KeepRunning => CloseAction::Minimize,
        }
    }
}

pub fn request(app: &AppHandle) {
    match preferences::window_preferences(app.state()).close_action {
        CloseAction::Quit => finish(app, Choice::Quit),
        CloseAction::Minimize => finish(app, Choice::KeepRunning),
        CloseAction::Ask if app.state::<Closing>().page_answers.load(Ordering::Relaxed) => {
            crate::restore(app);
            if let Err(error) = app.emit("close-requested", ()) {
                eprintln!("Could not ask the page about closing: {error}");
                ask_natively(app);
            }
        }
        CloseAction::Ask => ask_natively(app),
    }
}

pub fn keep_running(app: &AppHandle) {
    let Some(window) = app.get_webview_window("main") else {
        return;
    };
    preview::close(app);
    let result = if app.state::<Closing>().can_hide.load(Ordering::Relaxed) {
        window.hide()
    } else {
        window.minimize()
    };
    if let Err(error) = result {
        eprintln!("Could not minimize movo: {error}");
    }
}

fn finish(app: &AppHandle, choice: Choice) {
    match choice {
        Choice::Quit => app.exit(0),
        Choice::KeepRunning => keep_running(app),
    }
}

pub fn quit(app: &AppHandle) {
    if app.state::<Captures>().active() {
        ask_natively(app);
    } else {
        app.exit(0);
    }
}

fn ask_natively(app: &AppHandle) {
    let handle = app.clone();
    let labels = language::messages(app);
    let capturing = app
        .try_state::<Captures>()
        .is_some_and(|captures| captures.active());
    app.dialog()
        .message(if capturing {
            &labels.confirm_quit_capture
        } else {
            &labels.confirm_quit
        })
        .buttons(MessageDialogButtons::OkCancelCustom(
            labels.quit.clone(),
            labels.keep_running.clone(),
        ))
        .show(move |quit| {
            finish(
                &handle,
                if quit {
                    Choice::Quit
                } else {
                    Choice::KeepRunning
                },
            )
        });
}

#[tauri::command]
pub fn answer_close_requests(closing: State<'_, Closing>) {
    closing.page_answers.store(true, Ordering::Relaxed);
}

#[tauri::command]
pub fn close_window(
    app: AppHandle,
    settings: State<'_, Settings>,
    choice: Choice,
    remember: bool,
) -> Result<(), String> {
    if remember {
        settings
            .remember_close_action(choice.into())
            .map_err(|error| format!("Could not save window preferences. {error}"))?;
    }
    finish(&app, choice);
    Ok(())
}
