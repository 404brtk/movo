use crate::{capture::Status, language};
use tauri::{AppHandle, Manager, image::Image};

pub const TRAY: &str = "main";
const DOT_COLOR: [f32; 3] = [229.0, 72.0, 77.0];

pub struct TrayIcons {
    idle: Image<'static>,
    recording: Image<'static>,
}

impl TrayIcons {
    pub fn new(idle: Image<'static>) -> Self {
        let recording = Image::new_owned(
            with_recording_dot(idle.rgba(), idle.width(), idle.height()),
            idle.width(),
            idle.height(),
        );
        Self { idle, recording }
    }
}

pub fn with_recording_dot(rgba: &[u8], width: u32, height: u32) -> Vec<u8> {
    let size = width.min(height) as f32;
    let radius = size * 0.25;
    let gap = radius + size * 0.07;
    let center_x = width as f32 - radius - size * 0.03;
    let center_y = height as f32 - radius - size * 0.03;
    let mut painted = rgba.to_vec();
    for (index, pixel) in painted.as_chunks_mut::<4>().0.iter_mut().enumerate() {
        let x = (index as u32 % width) as f32 + 0.5;
        let y = (index as u32 / width) as f32 + 0.5;
        let distance = ((x - center_x).powi(2) + (y - center_y).powi(2)).sqrt();
        let dot = (radius - distance + 0.5).clamp(0.0, 1.0);
        let cleared = (gap - distance + 0.5).clamp(0.0, 1.0);
        let alpha = pixel[3] as f32 / 255.0 * (1.0 - cleared);
        let blended = dot + alpha * (1.0 - dot);
        for channel in 0..3 {
            let base = pixel[channel] as f32 * alpha * (1.0 - dot);
            let color = DOT_COLOR[channel] * dot;
            pixel[channel] = if blended > 0.0 {
                ((base + color) / blended).round() as u8
            } else {
                0
            };
        }
        pixel[3] = (blended * 255.0).round() as u8;
    }
    painted
}

fn report(result: tauri::Result<()>) {
    if let Err(error) = result {
        eprintln!("Could not update the tray: {error}");
    }
}

pub fn show(app: &AppHandle, status: &Status) {
    let labels = language::messages(app);
    if let Some(item) = app.try_state::<language::TrayLabels>() {
        let (text, enabled) = match status {
            Status::Idle => (&labels.capture_audio, true),
            Status::Recording { .. } => (&labels.stop_capture, true),
            _ => (&labels.capture_audio, false),
        };
        report(item.capture.set_text(text));
        report(item.capture.set_enabled(enabled));
    }
    let (Some(tray), Some(icons)) = (app.tray_by_id(TRAY), app.try_state::<TrayIcons>()) else {
        return;
    };
    let capturing = matches!(status, Status::Recording { .. } | Status::Saving { .. });
    let icon = if capturing {
        &icons.recording
    } else {
        &icons.idle
    };
    report(if cfg!(target_os = "macos") && !capturing {
        tray.set_icon_templated(Some(icon.clone()))
    } else {
        tray.set_icon(Some(icon.clone()))
    });
    report(tray.set_tooltip(Some(if capturing { &labels.capturing } else { "movo" })));
    #[cfg(target_os = "macos")]
    if let Status::Recording { started_at, .. } = status {
        count_elapsed(app.clone(), *started_at);
    } else {
        report(tray.set_title(None::<&str>));
    }
}

#[cfg(target_os = "macos")]
fn count_elapsed(app: AppHandle, started_at: u64) {
    static COUNTING: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
    if COUNTING.swap(started_at, std::sync::atomic::Ordering::Relaxed) == started_at {
        return;
    }
    std::thread::spawn(move || {
        loop {
            let still_recording = matches!(
                crate::capture::status(&app),
                Status::Recording { started_at: current, .. } if current == started_at
            );
            let Some(tray) = app.tray_by_id(TRAY) else {
                return;
            };
            if !still_recording {
                return;
            }
            let now = std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map_or(0, |elapsed| elapsed.as_millis() as u64);
            report(tray.set_title(Some(elapsed(now.saturating_sub(started_at) / 1000))));
            std::thread::sleep(std::time::Duration::from_secs(1));
        }
    });
}

#[cfg(any(target_os = "macos", test))]
pub fn elapsed(seconds: u64) -> String {
    let (hours, minutes, seconds) = (seconds / 3600, seconds / 60 % 60, seconds % 60);
    if hours > 0 {
        format!("{hours}:{minutes:02}:{seconds:02}")
    } else {
        format!("{minutes}:{seconds:02}")
    }
}

#[cfg(test)]
#[path = "../../tests/unit/desktop/capture_tray.rs"]
mod tests;
