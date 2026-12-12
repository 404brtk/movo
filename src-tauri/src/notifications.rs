use serde::Deserialize;
use std::sync::atomic::{AtomicBool, Ordering};
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_notification::NotificationExt;

#[derive(Default)]
pub struct Notifications(AtomicBool);

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Notice {
    title: String,
    body: String,
    target: String,
    media_id: Option<String>,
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
    let notice: Notice = serde_json::from_str(message)?;
    app.notification()
        .builder()
        .title(notice.title)
        .body(notice.body)
        .extra("target", notice.target)
        .extra("mediaId", notice.media_id)
        .show()?;
    Ok(())
}

#[cfg(test)]
#[path = "../../tests/unit/desktop/notifications.rs"]
mod tests;
