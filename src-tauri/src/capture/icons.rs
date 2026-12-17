use base64::{Engine, engine::general_purpose::STANDARD};
use std::{
    collections::HashMap,
    sync::{LazyLock, Mutex},
};

#[cfg(any(target_os = "macos", test))]
const PNG_SIGNATURE: &[u8] = b"\x89PNG\r\n\x1a\n";
#[cfg(any(target_os = "macos", test))]
const ICNS_PNG_KINDS: [&[u8; 4]; 4] = [b"ic11", b"icp6", b"ic12", b"ic07"];
pub const MAX_ICON_BYTES: usize = 256 * 1024;

static ICONS: LazyLock<Mutex<HashMap<String, Option<String>>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));

pub fn cached(key: &str, load: impl FnOnce() -> Option<String>) -> Option<String> {
    if let Some(icon) = ICONS.lock().unwrap().get(key) {
        return icon.clone();
    }
    let icon = load();
    ICONS.lock().unwrap().insert(key.to_string(), icon.clone());
    icon
}

pub fn data_url(mime: &str, bytes: &[u8]) -> Option<String> {
    (bytes.len() <= MAX_ICON_BYTES)
        .then(|| format!("data:{mime};base64,{}", STANDARD.encode(bytes)))
}

#[cfg(any(target_os = "macos", test))]
pub fn icns_png(icns: &[u8]) -> Option<&[u8]> {
    if icns.get(..4)? != b"icns" {
        return None;
    }
    let mut entries = HashMap::new();
    let mut offset = 8;
    while let Some(header) = icns.get(offset..offset + 8) {
        let length = u32::from_be_bytes(header[4..].try_into().ok()?) as usize;
        let data = icns.get(offset + 8..offset.checked_add(length)?)?;
        entries.insert(&header[..4], data);
        offset += length.max(8);
    }
    ICNS_PNG_KINDS
        .iter()
        .filter_map(|kind| entries.get(&kind[..]))
        .find(|data| data.starts_with(PNG_SIGNATURE))
        .copied()
}

#[cfg(test)]
#[path = "../../../tests/unit/desktop/capture/icons.rs"]
mod tests;
