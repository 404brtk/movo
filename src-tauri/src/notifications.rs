use crate::language::{self, Messages, QueueText};
use serde::Deserialize;
use serde_json::Value;
use std::sync::atomic::{AtomicBool, Ordering};
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_notification::NotificationExt;

#[derive(Default)]
pub struct Notifications(AtomicBool);

#[derive(Deserialize)]
#[serde(tag = "target", rename_all = "camelCase")]
enum Notice {
    Library(QueueEvent),
    Downloads(QueueEvent),
    Settings { name: String, success: bool },
}

#[derive(Deserialize)]
#[serde(
    tag = "status",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
enum QueueEvent {
    Completed { name: String, media_id: String },
    Failed { media_id: Option<String> },
    Finished { completed: u64, failed: u64 },
}

struct Banner {
    title: &'static str,
    body: String,
    target: &'static str,
    media_id: Option<String>,
}

impl QueueEvent {
    fn banner(
        self,
        target: &'static str,
        text: &'static QueueText,
        labels: &'static Messages,
    ) -> Banner {
        let (title, body, media_id) = match self {
            Self::Completed { name, media_id } => (&text.completed, name, Some(media_id)),
            Self::Failed { media_id } => (&text.failed, labels.retry.clone(), media_id),
            Self::Finished { completed, failed } => (
                &text.finished,
                labels
                    .queue_result
                    .replace("{{completed}}", &completed.to_string())
                    .replace("{{failed}}", &failed.to_string()),
                None,
            ),
        };
        Banner {
            title,
            body,
            target,
            media_id,
        }
    }
}

impl Notice {
    fn banner(self, labels: &'static Messages) -> Banner {
        match self {
            Self::Library(event) => event.banner("library", &labels.transcription, labels),
            Self::Downloads(event) => event.banner("downloads", &labels.download, labels),
            Self::Settings { name, success } => Banner {
                title: if success {
                    &labels.model_ready
                } else {
                    &labels.model_failed
                },
                body: name,
                target: "settings",
                media_id: None,
            },
        }
    }
}

#[tauri::command]
pub fn enable_notifications(notifications: State<'_, Notifications>, enabled: bool) {
    notifications.0.store(enabled, Ordering::Relaxed);
}

pub fn setup(app: &AppHandle) -> tauri_plugin_notification::Result<()> {
    let handle = app.clone();
    app.notification().on_action(move |event| {
        if event.action_id() != "tap" {
            return;
        }
        crate::restore(&handle);
        if let Some(extra) = event.notification().map(|notice| notice.extra())
            && let Err(error) = handle.emit_to("main", "notification-click", extra)
        {
            eprintln!("Could not open notification: {error}");
        }
    })
}

fn should_notify(enabled: bool, visible: bool, focused: bool, minimized: bool) -> bool {
    enabled && (!visible || !focused || minimized)
}

pub fn show(app: &AppHandle, message: &str) -> Result<(), Box<dyn std::error::Error>> {
    deliver(app, |labels| {
        Ok(serde_json::from_str::<Notice>(message)?.banner(labels))
    })
}

fn deliver(
    app: &AppHandle,
    banner: impl FnOnce(&'static Messages) -> Result<Banner, Box<dyn std::error::Error>>,
) -> Result<(), Box<dyn std::error::Error>> {
    let Some(window) = app.get_webview_window("main") else {
        return Ok(());
    };
    if !should_notify(
        app.state::<Notifications>().0.load(Ordering::Relaxed),
        window.is_visible()?,
        window.is_focused()?,
        window.is_minimized()?,
    ) {
        return Ok(());
    }
    let notice = banner(language::messages(app))?;
    app.notification()
        .builder()
        .title(notice.title)
        .body(notice.body)
        .extra("target", notice.target)
        .extra("mediaId", notice.media_id)
        .show()?;
    Ok(())
}

fn report(result: Result<(), Box<dyn std::error::Error>>) {
    if let Err(error) = result {
        eprintln!("Could not send notification: {error}");
    }
}

pub fn capture_saved(app: &AppHandle, item: &Value) {
    report(deliver(app, |labels| {
        Ok(Banner {
            title: &labels.capture_saved,
            body: item["title"]
                .as_str()
                .ok_or("Missing capture title")?
                .into(),
            target: "library",
            media_id: Some(item["id"].as_str().ok_or("Missing capture id")?.into()),
        })
    }));
}

pub fn capture_failed(app: &AppHandle) {
    report(deliver(app, |labels| {
        Ok(Banner {
            title: &labels.capture_failed,
            body: labels.retry.clone(),
            target: "library",
            media_id: None,
        })
    }));
}

#[cfg(test)]
#[path = "../../tests/unit/desktop/notifications.rs"]
mod tests;
