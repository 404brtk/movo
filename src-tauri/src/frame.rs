#[cfg(windows)]
mod maximize_button;

use tauri::{Manager, Runtime, WebviewWindow, WebviewWindowBuilder};

#[cfg(windows)]
#[derive(serde::Deserialize)]
pub struct Bounds {
    x: i32,
    y: i32,
    width: i32,
    height: i32,
}

pub fn wayland() -> bool {
    cfg!(target_os = "linux") && std::env::var_os("WAYLAND_DISPLAY").is_some()
}

pub fn webview<'a, R: Runtime, M: Manager<R>>(
    builder: WebviewWindowBuilder<'a, R, M>,
) -> WebviewWindowBuilder<'a, R, M> {
    #[cfg(windows)]
    let builder = builder.scroll_bar_style(tauri::webview::ScrollBarStyle::FluentOverlay);
    builder
}

#[cfg(windows)]
pub fn style<'a, R: Runtime, M: Manager<R>>(
    builder: WebviewWindowBuilder<'a, R, M>,
) -> WebviewWindowBuilder<'a, R, M> {
    webview(builder)
        .decorations(false)
        .initialization_script(r#"window.movoWindowFrame = "controls";"#)
}

#[cfg(target_os = "macos")]
pub fn style<'a, R: Runtime, M: Manager<R>>(
    builder: WebviewWindowBuilder<'a, R, M>,
) -> WebviewWindowBuilder<'a, R, M> {
    builder
        .title_bar_style(tauri::TitleBarStyle::Overlay)
        .hidden_title(true)
        .traffic_light_position(tauri::LogicalPosition::new(20.0, 26.0))
        .initialization_script(r#"window.movoWindowFrame = "inset";"#)
}

#[cfg(not(any(windows, target_os = "macos")))]
pub fn style<'a, R: Runtime, M: Manager<R>>(
    builder: WebviewWindowBuilder<'a, R, M>,
) -> WebviewWindowBuilder<'a, R, M> {
    builder
}

pub fn attach(_window: &WebviewWindow) -> Result<(), Box<dyn std::error::Error>> {
    #[cfg(windows)]
    {
        use tauri::Emitter;
        let events = _window.clone();
        maximize_button::attach(_window.hwnd()?, move |pointer| {
            if let Err(error) = events.emit("maximize-button", pointer) {
                eprintln!("Could not report the maximize button state: {error}");
            }
        })?;
    }
    Ok(())
}

pub fn release(_window: &WebviewWindow) {
    #[cfg(windows)]
    if let Err(error) = place(_window, None) {
        eprintln!("{error}");
    }
}

#[cfg(windows)]
#[tauri::command]
pub fn place_maximize_button(window: WebviewWindow, bounds: Option<Bounds>) -> Result<(), String> {
    if bounds
        .as_ref()
        .is_some_and(|bounds| bounds.width <= 0 || bounds.height <= 0)
    {
        return Err("The maximize button needs a visible area.".into());
    }
    place(&window, bounds)
}

#[cfg(windows)]
fn place(window: &WebviewWindow, bounds: Option<Bounds>) -> Result<(), String> {
    let parent = window.hwnd().map_err(|error| error.to_string())?;
    maximize_button::place(parent, bounds)
        .map_err(|error| format!("Could not place the maximize button. {error}"))
}
