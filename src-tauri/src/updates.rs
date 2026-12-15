use crate::{backend::RunningBackend, language};
use serde::Serialize;
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_updater::{Update, UpdaterExt};

enum Download {
    Idle,
    Running,
    Done(Vec<u8>),
}

struct Pending {
    update: Update,
    download: Download,
}

#[derive(Clone, Copy, Debug, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub enum Stage {
    Available,
    Downloading,
    Ready,
}

#[derive(Debug, Serialize, PartialEq)]
pub struct AvailableUpdate {
    version: String,
    stage: Stage,
}

impl Pending {
    fn summary(&self) -> AvailableUpdate {
        AvailableUpdate {
            version: self.update.version.clone(),
            stage: match self.download {
                Download::Idle => Stage::Available,
                Download::Running => Stage::Downloading,
                Download::Done(_) => Stage::Ready,
            },
        }
    }
}

#[derive(Default)]
pub struct Updates(Mutex<Option<Pending>>);

fn percent(received: usize, total: u64) -> u8 {
    (received as u128 * 100)
        .checked_div(u128::from(total))
        .map_or(0, |value| value.min(100) as u8)
}

#[tauri::command]
pub async fn check_update(
    app: AppHandle,
    updates: State<'_, Updates>,
) -> Result<Option<AvailableUpdate>, String> {
    let handle = app.clone();
    let found = app
        .updater_builder()
        .on_before_exit(move || handle.state::<RunningBackend>().stop())
        .build()
        .map_err(|error| error.to_string())?
        .check()
        .await
        .map_err(|error| format!("Could not check for updates. {error}"))?;
    let mut pending = updates.0.lock().unwrap();
    match found {
        Some(update)
            if pending
                .as_ref()
                .is_some_and(|current| current.update.version == update.version) => {}
        Some(update) => {
            *pending = Some(Pending {
                update,
                download: Download::Idle,
            })
        }
        None => *pending = None,
    }
    Ok(pending.as_ref().map(Pending::summary))
}

#[tauri::command]
pub async fn download_update(
    app: AppHandle,
    updates: State<'_, Updates>,
) -> Result<Option<AvailableUpdate>, String> {
    let update = {
        let mut pending = updates.0.lock().unwrap();
        let pending = pending.as_mut().ok_or("No update is available.")?;
        if !matches!(pending.download, Download::Idle) {
            return Err("The update is already downloading or downloaded.".into());
        }
        pending.download = Download::Running;
        pending.update.clone()
    };
    let mut received = 0;
    let mut reported = None;
    let result = update
        .download(
            |chunk, total| {
                received += chunk;
                let Some(total) = total else { return };
                let progress = percent(received, total);
                if reported != Some(progress) {
                    reported = Some(progress);
                    if let Err(error) = app.emit("update-progress", progress) {
                        eprintln!("Could not report update progress: {error}");
                    }
                }
            },
            || {},
        )
        .await;
    let mut pending = updates.0.lock().unwrap();
    let current = pending
        .as_mut()
        .filter(|current| current.update.version == update.version);
    match result {
        Ok(bytes) => {
            if let Some(current) = current {
                current.download = Download::Done(bytes);
            }
            Ok(pending.as_ref().map(Pending::summary))
        }
        Err(error) => {
            if let Some(current) = current {
                current.download = Download::Idle;
            }
            Err(format!("Could not download the update. {error}"))
        }
    }
}

#[tauri::command]
pub async fn install_update(app: AppHandle, updates: State<'_, Updates>) -> Result<(), String> {
    let result = {
        let pending = updates.0.lock().unwrap();
        let Some(Pending {
            update,
            download: Download::Done(bytes),
        }) = pending.as_ref()
        else {
            return Err("The update has not been downloaded.".into());
        };
        update.install(bytes)
    };
    match result {
        Ok(()) => {
            app.request_restart();
            Ok(())
        }
        Err(error) => {
            if !app.state::<RunningBackend>().is_running() {
                crate::service_lost(&app, language::messages(&app).update_failed.clone());
            }
            Err(format!("Could not install the update. {error}"))
        }
    }
}

#[cfg(test)]
#[path = "../../tests/unit/desktop/updates.rs"]
mod tests;
