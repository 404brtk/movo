use crate::service::Service;
use serde::Serialize;
use serde_json::{Value, json};
use std::{collections::HashMap, path::PathBuf, sync::Mutex};
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_dialog::DialogExt;
use uuid::Uuid;

#[derive(Serialize)]
pub struct Selection {
    token: String,
    name: String,
    size: u64,
}

#[derive(Default)]
struct Files {
    selected: HashMap<String, PathBuf>,
    dropped: Vec<PathBuf>,
}

impl Files {
    fn select(&mut self, paths: Vec<PathBuf>) -> Result<Vec<Selection>, String> {
        let files = paths
            .iter()
            .map(|path| {
                let name = path
                    .file_name()
                    .and_then(|name| name.to_str())
                    .ok_or("Choose a file with a valid name.")?;
                let info = path
                    .metadata()
                    .map_err(|error| format!("Could not read {name}. {error}"))?;
                if !info.is_file() || !path.is_absolute() || path.to_str().is_none() {
                    return Err(format!("Choose a local file instead of {name}."));
                }
                Ok(Selection {
                    token: Uuid::new_v4().to_string(),
                    name: name.into(),
                    size: info.len(),
                })
            })
            .collect::<Result<Vec<_>, String>>()?;
        self.selected
            .extend(files.iter().map(|file| file.token.clone()).zip(paths));
        Ok(files)
    }
}

#[derive(Default)]
pub struct Imports {
    files: Mutex<Files>,
}

impl Imports {
    pub fn clear(&self) {
        *self.files.lock().unwrap() = Files::default();
    }
}

pub fn drag(app: &AppHandle, event: &tauri::DragDropEvent) {
    let action = match event {
        tauri::DragDropEvent::Enter { .. } => "enter",
        tauri::DragDropEvent::Leave => "leave",
        tauri::DragDropEvent::Drop { paths, .. } => {
            app.state::<Imports>()
                .files
                .lock()
                .unwrap()
                .dropped
                .clone_from(paths);
            "drop"
        }
        _ => return,
    };
    if let Err(error) = app.emit_to("main", "media-drag", action) {
        eprintln!("Could not deliver file drop: {error}");
    }
}

#[tauri::command]
pub async fn choose_media(
    window: tauri::WebviewWindow,
    imports: State<'_, Imports>,
) -> Result<Vec<Selection>, String> {
    let paths = window
        .dialog()
        .file()
        .set_parent(&window)
        .blocking_pick_files()
        .unwrap_or_default()
        .into_iter()
        .map(|file| file.into_path().map_err(|error| error.to_string()))
        .collect::<Result<Vec<_>, _>>()?;
    imports.files.lock().unwrap().select(paths)
}

#[tauri::command]
pub async fn take_drop(imports: State<'_, Imports>) -> Result<Vec<Selection>, String> {
    let mut files = imports.files.lock().unwrap();
    let paths = std::mem::take(&mut files.dropped);
    files.select(paths)
}

#[tauri::command]
pub fn release_media(imports: State<'_, Imports>, tokens: Vec<String>) {
    let mut files = imports.files.lock().unwrap();
    for token in tokens {
        files.selected.remove(&token);
    }
}

#[tauri::command]
pub async fn import_media(
    service: State<'_, Service>,
    imports: State<'_, Imports>,
    token: String,
    transcribe: bool,
    tag_ids: Vec<String>,
) -> Result<Value, String> {
    let path = imports
        .files
        .lock()
        .unwrap()
        .selected
        .get(&token)
        .cloned()
        .ok_or("Choose this file again.")?;
    service
        .request(
            token,
            json!({
                "type": "import",
                "path": path,
                "transcribe": transcribe,
                "tagIds": tag_ids
            }),
        )
        .await
}

#[tauri::command]
pub fn cancel_import(service: State<'_, Service>, token: String) -> Result<(), String> {
    service.cancel(token)
}

#[cfg(test)]
#[path = "../../tests/unit/desktop/imports.rs"]
mod tests;
