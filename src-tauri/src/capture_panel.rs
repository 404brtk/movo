use crate::{capture::Status, preferences::Settings};
use std::sync::{
    Mutex,
    atomic::{AtomicBool, Ordering},
};
use tauri::{
    AppHandle, Emitter, LogicalPosition, LogicalSize, Manager, State, Url, WebviewUrl,
    WebviewWindow, WebviewWindowBuilder, WindowEvent,
};

const LABEL: &str = "capture";
const PICKER_WIDTH: f64 = 440.0;
const PICKER_HEIGHTS: std::ops::RangeInclusive<f64> = 160.0..=720.0;
const FIRST_PICKER_HEIGHT: f64 = 420.0;
const PILL_SIZE: LogicalSize<f64> = LogicalSize::new(320.0, 52.0);
const PILL_MARGIN: f64 = 12.0;

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub enum Mode {
    #[default]
    Hidden,
    Picker,
    Pill,
}

pub struct CapturePanel {
    mode: Mutex<Mode>,
    ready: AtomicBool,
    pending: AtomicBool,
    placed_for: Mutex<Option<u64>>,
    picker_height: Mutex<f64>,
}

impl Default for CapturePanel {
    fn default() -> Self {
        Self {
            mode: Mutex::default(),
            ready: AtomicBool::default(),
            pending: AtomicBool::default(),
            placed_for: Mutex::default(),
            picker_height: Mutex::new(FIRST_PICKER_HEIGHT),
        }
    }
}

impl CapturePanel {
    pub fn open_when_ready(&self) {
        self.pending.store(true, Ordering::Relaxed);
    }
}

fn floats() -> bool {
    !(cfg!(target_os = "linux") && std::env::var_os("WAYLAND_DISPLAY").is_some())
}

pub fn next_mode(current: Mode, status: &Status, floats: bool, main_in_front: bool) -> Mode {
    match status {
        Status::Recording { .. } | Status::Saving { .. } if floats && !main_in_front => Mode::Pill,
        Status::Idle | Status::Starting { .. } if current == Mode::Picker => Mode::Picker,
        _ => Mode::Hidden,
    }
}

pub fn create(app: &AppHandle, url: &Url) -> Result<(), Box<dyn std::error::Error>> {
    let origin = url.origin();
    let window = crate::frame::webview(WebviewWindowBuilder::new(
        app,
        LABEL,
        WebviewUrl::External(url.join("capture")?),
    ))
    .title("movo")
    .inner_size(PICKER_WIDTH, FIRST_PICKER_HEIGHT)
    .visible(false)
    .focused(false)
    .decorations(false)
    .shadow(true)
    .resizable(false)
    .maximizable(false)
    .minimizable(false)
    .always_on_top(true)
    .visible_on_all_workspaces(true)
    .skip_taskbar(true)
    .on_page_load(|window, payload| {
        if matches!(payload.event(), tauri::webview::PageLoadEvent::Started) {
            window
                .state::<CapturePanel>()
                .ready
                .store(false, Ordering::Relaxed);
        }
    })
    .on_navigation(move |url| url.origin() == origin)
    .build()?;
    let handle = app.clone();
    window.on_window_event(move |event| match event {
        WindowEvent::CloseRequested { api, .. } => {
            api.prevent_close();
            close(&handle);
        }
        WindowEvent::Focused(false)
            if *handle.state::<CapturePanel>().mode.lock().unwrap() == Mode::Picker
                && crate::capture::status(&handle) == Status::Idle =>
        {
            close(&handle);
        }
        _ => {}
    });
    Ok(())
}

fn panel(app: &AppHandle) -> Option<WebviewWindow> {
    app.get_webview_window(LABEL)
}

fn main_in_front(app: &AppHandle) -> bool {
    app.get_webview_window("main").is_some_and(|window| {
        window.is_visible().unwrap_or(false)
            && window.is_focused().unwrap_or(false)
            && !window.is_minimized().unwrap_or(true)
    })
}

fn report(result: tauri::Result<()>) {
    if let Err(error) = result {
        eprintln!("Could not update the capture panel: {error}");
    }
}

fn cursor_monitor(window: &WebviewWindow) -> tauri::Result<Option<tauri::Monitor>> {
    let cursor = window.cursor_position()?;
    Ok(window
        .monitor_from_point(cursor.x, cursor.y)?
        .or(window.primary_monitor()?))
}

fn show_picker(window: &WebviewWindow, height: f64) -> tauri::Result<()> {
    window.set_content_protected(false)?;
    window.set_focusable(true)?;
    window.set_size(LogicalSize::new(PICKER_WIDTH, height))?;
    if let Some(monitor) = cursor_monitor(window)? {
        let scale = monitor.scale_factor();
        let area = monitor.work_area();
        let position = area.position.to_logical::<f64>(scale);
        let size = area.size.to_logical::<f64>(scale);
        window.set_position(LogicalPosition::new(
            position.x + (size.width - PICKER_WIDTH) / 2.0,
            position.y + (size.height - height) / 3.0,
        ))?;
    }
    window.show()?;
    window.set_focus()
}

fn show_pill(window: &WebviewWindow, place: bool) -> tauri::Result<()> {
    window.set_focusable(false)?;
    window.set_content_protected(true)?;
    window.set_size(PILL_SIZE)?;
    if place && let Some(monitor) = cursor_monitor(window)? {
        let scale = monitor.scale_factor();
        let area = monitor.work_area();
        let position = area.position.to_logical::<f64>(scale);
        let size = area.size.to_logical::<f64>(scale);
        window.set_position(LogicalPosition::new(
            position.x + (size.width - PILL_SIZE.width) / 2.0,
            position.y + PILL_MARGIN,
        ))?;
    }
    window.show()
}

fn apply(app: &AppHandle, next: Mode, capture: Option<u64>) {
    let state = app.state::<CapturePanel>();
    let Some(window) = panel(app) else {
        return;
    };
    let previous = std::mem::replace(&mut *state.mode.lock().unwrap(), next);
    if previous == next {
        return;
    }
    report(match next {
        Mode::Hidden => window.hide(),
        Mode::Picker => show_picker(&window, *state.picker_height.lock().unwrap()),
        Mode::Pill => {
            let place = {
                let mut placed_for = state.placed_for.lock().unwrap();
                let place = capture.is_some_and(|id| *placed_for != Some(id));
                if capture.is_some() {
                    *placed_for = capture;
                }
                place
            };
            if previous == Mode::Picker {
                report(window.hide());
            }
            show_pill(&window, place)
        }
    });
}

pub fn follow(app: &AppHandle, status: &Status) {
    let Some(state) = app.try_state::<CapturePanel>() else {
        return;
    };
    let current = *state.mode.lock().unwrap();
    let capture = match status {
        Status::Recording { started_at, .. } => Some(*started_at),
        _ => None,
    };
    apply(
        app,
        next_mode(current, status, floats(), main_in_front(app)),
        capture,
    );
}

pub fn choose(app: &AppHandle) {
    let Some(state) = app.try_state::<CapturePanel>() else {
        return;
    };
    if !state.ready.load(Ordering::Relaxed) {
        state.open_when_ready();
        return;
    }
    if *state.mode.lock().unwrap() == Mode::Picker {
        close(app);
        return;
    }
    let system = app.state::<Settings>().capture_shortcut().captures_system;
    if !system {
        apply(app, Mode::Picker, None);
    }
    if let Err(error) = app.emit_to(LABEL, "capture-shortcut", system) {
        eprintln!("Could not open the capture panel: {error}");
    }
}

fn close(app: &AppHandle) {
    apply(app, Mode::Hidden, None);
}

#[tauri::command]
pub fn capture_panel_ready(app: AppHandle, panel: State<'_, CapturePanel>) {
    panel.ready.store(true, Ordering::Relaxed);
    if panel.pending.swap(false, Ordering::Relaxed) {
        choose(&app);
    }
}

#[tauri::command]
pub fn open_capture_picker(app: AppHandle) {
    apply(&app, Mode::Picker, None);
}

#[tauri::command]
pub fn fit_capture_picker(app: AppHandle, panel: State<'_, CapturePanel>, height: f64) {
    let height = height
        .ceil()
        .clamp(*PICKER_HEIGHTS.start(), *PICKER_HEIGHTS.end());
    *panel.picker_height.lock().unwrap() = height;
    if *panel.mode.lock().unwrap() == Mode::Picker
        && let Some(window) = app.get_webview_window(LABEL)
    {
        report(window.set_size(LogicalSize::new(PICKER_WIDTH, height)));
    }
}

#[tauri::command]
pub fn close_capture_panel(app: AppHandle) {
    close(&app);
}

#[cfg(test)]
#[path = "../../tests/unit/desktop/capture_panel.rs"]
mod tests;
