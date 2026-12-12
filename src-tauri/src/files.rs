use crate::service::Service;
use serde::Deserialize;
use serde_json::json;
use std::{
    fs::File,
    io::{self, Write},
    path::{Path, PathBuf},
};
use tauri::{State, WebviewWindow};
use tauri_plugin_dialog::DialogExt;
use tempfile::NamedTempFile;
use uuid::Uuid;

pub fn write_atomic(
    path: &Path,
    write: impl FnOnce(&mut File) -> io::Result<()>,
) -> io::Result<()> {
    let directory = path
        .parent()
        .ok_or_else(|| io::Error::other("Missing destination directory"))?;
    let mut temp = NamedTempFile::new_in(directory)?;
    write(temp.as_file_mut())?;
    temp.as_file().sync_all()?;
    temp.persist(path)?;
    Ok(())
}

#[derive(Deserialize)]
#[serde(untagged)]
enum Lookup {
    File {
        path: PathBuf,
        name: String,
        size: u64,
    },
    Missing {
        error: String,
    },
}

async fn recording(service: &Service, media_id: String) -> Result<(PathBuf, String, u64), String> {
    let response = service
        .request(
            Uuid::new_v4().to_string(),
            json!({
                "type": "file", "mediaId": media_id
            }),
        )
        .await?;
    match serde_json::from_value(response).map_err(|_| "Invalid recording details.")? {
        Lookup::File { path, name, size } if path.is_absolute() => Ok((path, name, size)),
        Lookup::File { .. } => Err("Invalid recording path.".into()),
        Lookup::Missing { error } => Err(error),
    }
}

#[tauri::command]
pub async fn reveal_recording(service: State<'_, Service>, media_id: String) -> Result<(), String> {
    let (path, _, _) = recording(&service, media_id).await?;
    tauri_plugin_opener::reveal_item_in_dir(path).map_err(|error| error.to_string())
}

fn suggestion(name: &str, extension: &str) -> String {
    let stem = name.rsplit_once('.').map_or(name, |(stem, _)| stem);
    let mut safe = stem.replace(|c: char| c.is_control() || r#"<>:"/\|?*"#.contains(c), "_");
    safe.truncate(safe.floor_char_boundary(200));
    let safe = safe.trim_matches([' ', '.']);
    let base = if safe.is_empty() { "movo" } else { safe };
    format!("{base}.{extension}")
}

async fn save(
    window: WebviewWindow,
    name: String,
    extension: &str,
    write: impl FnOnce(&mut File) -> io::Result<()> + Send + 'static,
) -> Result<bool, String> {
    let Some(file) = window
        .dialog()
        .file()
        .set_parent(&window)
        .set_file_name(suggestion(&name, extension))
        .add_filter(extension.to_uppercase(), &[extension])
        .blocking_save_file()
    else {
        return Ok(false);
    };
    let path = file.into_path().map_err(|error| error.to_string())?;
    if !path
        .extension()
        .is_some_and(|ext| ext.eq_ignore_ascii_case(extension))
    {
        return Err(format!("Choose a file ending in .{extension}."));
    }
    tauri::async_runtime::spawn_blocking(move || write_atomic(&path, write))
        .await
        .map_err(|error| error.to_string())?
        .map_err(|error| format!("Could not save the file. {error}"))?;
    Ok(true)
}

#[tauri::command]
pub async fn save_transcript(
    window: WebviewWindow,
    name: String,
    format: String,
    text: String,
) -> Result<bool, String> {
    if !matches!(format.as_str(), "txt" | "srt" | "vtt") {
        return Err("Choose TXT, SRT or VTT.".into());
    }
    save(window, name, &format, move |file| {
        file.write_all(text.as_bytes())
    })
    .await
}

#[tauri::command]
pub async fn save_recording(
    window: WebviewWindow,
    service: State<'_, Service>,
    media_id: String,
) -> Result<bool, String> {
    let (source, name, size) = recording(&service, media_id).await?;
    let extension = source
        .extension()
        .and_then(|ext| ext.to_str())
        .ok_or("Missing recording format.")?
        .to_owned();
    save(window, name, &extension, move |file| {
        if io::copy(&mut File::open(source)?, file)? != size {
            return Err(io::Error::other("The recording changed while saving."));
        }
        Ok(())
    })
    .await
}

#[cfg(test)]
#[path = "../../tests/integration/desktop/files.rs"]
mod tests;
