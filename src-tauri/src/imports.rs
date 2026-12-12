use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::{
    collections::HashMap,
    io::{self, Write},
    path::PathBuf,
    process::ChildStdin,
    sync::{Arc, Mutex},
};
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_dialog::DialogExt;
use tokio::sync::oneshot;
use uuid::Uuid;

#[derive(Serialize)]
pub struct Selection {
    token: String,
    name: String,
    size: u64,
}

#[derive(Deserialize)]
struct Reply {
    token: String,
    result: Value,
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

struct Connection {
    input: Option<ChildStdin>,
    pending: HashMap<String, oneshot::Sender<Value>>,
}

impl Connection {
    fn send(&mut self, message: Value) -> Result<(), String> {
        let input = self.input.as_mut().ok_or("The local service stopped.")?;
        writeln!(input, "{message}").map_err(|error| error.to_string())
    }
}

#[derive(Clone)]
pub struct Imports {
    files: Arc<Mutex<Files>>,
    connection: Arc<Mutex<Connection>>,
}

impl Imports {
    pub fn new(input: ChildStdin) -> Self {
        Self {
            files: Default::default(),
            connection: Arc::new(Mutex::new(Connection {
                input: Some(input),
                pending: HashMap::new(),
            })),
        }
    }

    pub fn disconnect(&self) {
        let mut connection = self.connection.lock().unwrap();
        connection.input.take();
        connection.pending.clear();
    }

    pub fn receive(&self, message: &str) -> io::Result<()> {
        let reply: Reply = serde_json::from_str(message)?;
        if let Some(sender) = self.connection.lock().unwrap().pending.remove(&reply.token) {
            let _ = sender.send(reply.result);
        }
        Ok(())
    }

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
    let (sender, receiver) = oneshot::channel();
    {
        let mut connection = imports.connection.lock().unwrap();
        if connection.pending.contains_key(&token) {
            return Err("The file is already being imported.".into());
        }
        connection.send(json!({
            "type": "import",
            "token": token,
            "path": path,
            "transcribe": transcribe,
            "tagIds": tag_ids
        }))?;
        connection.pending.insert(token, sender);
    }
    receiver
        .await
        .map_err(|_| "The local service stopped.".into())
}

#[tauri::command]
pub fn cancel_import(imports: State<'_, Imports>, token: String) -> Result<(), String> {
    imports
        .connection
        .lock()
        .unwrap()
        .send(json!({"type": "cancel", "token": token}))
}

#[cfg(test)]
#[path = "../../tests/unit/desktop/imports.rs"]
mod tests;
