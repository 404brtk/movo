use crate::{
    capture::{Captures, Status, preview},
    preferences::Settings,
};
use std::sync::Mutex;
use tauri::{
    AppHandle, Emitter, LogicalPosition, LogicalSize, Manager, State, Url, WebviewUrl,
    WebviewWindow, WebviewWindowBuilder, WindowEvent,
};

const LABEL: &str = "capture";
const PICKER_WIDTH: f64 = 440.0;
const PICKER_HEIGHTS: std::ops::RangeInclusive<f64> = 160.0..=720.0;
const FIRST_PICKER_HEIGHT: f64 = 420.0;
const PILL_HEIGHT: f64 = 52.0;
const PILL_WIDTH: f64 = 320.0;
const PILL_WIDTH_WITH_MICROPHONE: f64 = 360.0;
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
    startup: Mutex<Startup>,
    placed_for: Mutex<Option<u64>>,
    picker_height: Mutex<f64>,
}

impl Default for CapturePanel {
    fn default() -> Self {
        Self {
            mode: Mutex::default(),
            startup: Mutex::default(),
            placed_for: Mutex::default(),
            picker_height: Mutex::new(FIRST_PICKER_HEIGHT),
        }
    }
}

#[derive(Default)]
enum Startup {
    #[default]
    Loading,
    Pending,
    Ready,
}

impl CapturePanel {
    pub fn request(&self) -> bool {
        let mut startup = self.startup.lock().unwrap();
        if matches!(*startup, Startup::Ready) {
            return true;
        }
        *startup = Startup::Pending;
        false
    }

    fn ready(&self) -> bool {
        let mut startup = self.startup.lock().unwrap();
        matches!(
            std::mem::replace(&mut *startup, Startup::Ready),
            Startup::Pending
        )
    }

    fn loading(&self) {
        let mut startup = self.startup.lock().unwrap();
        if matches!(*startup, Startup::Ready) {
            *startup = Startup::Loading;
        }
    }
}

pub fn next_mode(current: Mode, status: &Status, floats: bool, main_in_front: bool) -> Mode {
    match status {
        Status::Recording { .. } | Status::Saving { .. } if floats && !main_in_front => Mode::Pill,
        Status::Idle | Status::Starting { .. } if current == Mode::Picker => Mode::Picker,
        _ => Mode::Hidden,
    }
}

pub fn create(app: &AppHandle, mut url: Url) -> Result<(), Box<dyn std::error::Error>> {
    url.set_path("/capture");
    let origin = url.origin();
    let window = crate::frame::webview(WebviewWindowBuilder::new(
        app,
        LABEL,
        WebviewUrl::External(url),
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
            window.state::<CapturePanel>().loading();
            preview::close(window.app_handle());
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
                && crate::capture::status(&handle) == Status::Idle
                && !handle.state::<Captures>().requests_permission() =>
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

fn place_window(
    window: &WebviewWindow,
    width: f64,
    top: impl FnOnce(f64) -> f64,
) -> tauri::Result<()> {
    let cursor = window.cursor_position()?;
    let Some(monitor) = window
        .monitor_from_point(cursor.x, cursor.y)?
        .or(window.primary_monitor()?)
    else {
        return Ok(());
    };
    let scale = monitor.scale_factor();
    let area = monitor.work_area();
    let position = area.position.to_logical::<f64>(scale);
    let size = area.size.to_logical::<f64>(scale);
    window.set_position(LogicalPosition::new(
        position.x + (size.width - width) / 2.0,
        position.y + top(size.height),
    ))
}

fn show_picker(window: &WebviewWindow, height: f64) -> tauri::Result<()> {
    window.set_content_protected(false)?;
    window.set_focusable(true)?;
    window.set_size(LogicalSize::new(PICKER_WIDTH, height))?;
    place_window(window, PICKER_WIDTH, |available| (available - height) / 3.0)?;
    window.show()?;
    window.set_focus()
}

pub fn pill_width(status: &Status) -> f64 {
    match status {
        Status::Recording {
            microphone: Some(_),
            ..
        } => PILL_WIDTH_WITH_MICROPHONE,
        _ => PILL_WIDTH,
    }
}

fn show_pill(window: &WebviewWindow, width: f64, place: bool) -> tauri::Result<()> {
    window.set_focusable(false)?;
    window.set_content_protected(true)?;
    window.set_size(LogicalSize::new(width, PILL_HEIGHT))?;
    if place {
        place_window(window, width, |_| PILL_MARGIN)?;
    }
    window.show()
}

fn apply(app: &AppHandle, next: Mode) {
    let state = app.state::<CapturePanel>();
    let Some(window) = panel(app) else {
        return;
    };
    let previous = *state.mode.lock().unwrap();
    if previous == next {
        return;
    }
    if previous == Mode::Picker {
        preview::close(app);
    }
    let mut hidden = false;
    let mut capture = None;
    let result = match next {
        Mode::Hidden => window.hide(),
        Mode::Picker => {
            let height = *state.picker_height.lock().unwrap();
            show_picker(&window, height)
        }
        Mode::Pill => {
            let status = crate::capture::status(app);
            capture = match status {
                Status::Recording { started_at, .. } => Some(started_at),
                _ => None,
            };
            let place = capture.is_some() && *state.placed_for.lock().unwrap() != capture;
            if previous == Mode::Picker {
                let hide = window.hide();
                hidden = hide.is_ok();
                report(hide);
            }
            show_pill(&window, pill_width(&status), place)
        }
    };
    let applied = result.is_ok();
    report(result);
    let hidden = hidden || (!applied && next != Mode::Hidden && window.hide().is_ok());
    *state.mode.lock().unwrap() = settled_mode(previous, next, applied, hidden);
    if applied && capture.is_some() {
        *state.placed_for.lock().unwrap() = capture;
    }
}

pub fn settled_mode(previous: Mode, attempted: Mode, applied: bool, hidden: bool) -> Mode {
    if applied {
        attempted
    } else if hidden {
        Mode::Hidden
    } else {
        previous
    }
}

pub fn follow(app: &AppHandle) {
    let handle = app.clone();
    report(app.run_on_main_thread(move || {
        let status = crate::capture::status(&handle);
        let current = *handle.state::<CapturePanel>().mode.lock().unwrap();
        apply(
            &handle,
            next_mode(
                current,
                &status,
                !crate::frame::wayland(),
                main_in_front(&handle),
            ),
        );
    }));
}

pub fn choose(app: &AppHandle) {
    let Some(state) = app.try_state::<CapturePanel>() else {
        return;
    };
    if !state.request() {
        return;
    }
    if *state.mode.lock().unwrap() == Mode::Picker {
        close(app);
        return;
    }
    let system = app.state::<Settings>().capture_shortcut().captures_system;
    if !system {
        apply(app, Mode::Picker);
    }
    if let Err(error) = app.emit_to(LABEL, "capture-shortcut", system) {
        eprintln!("Could not open the capture panel: {error}");
    }
}

fn close(app: &AppHandle) {
    apply(app, Mode::Hidden);
}

#[tauri::command]
pub fn capture_panel_ready(app: AppHandle, panel: State<'_, CapturePanel>) {
    if panel.ready() {
        crate::capture_shortcut::toggle(&app);
    }
}

#[tauri::command]
pub fn open_capture_picker(app: AppHandle) {
    apply(&app, Mode::Picker);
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
