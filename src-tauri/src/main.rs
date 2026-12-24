#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod backend;
mod capture;
mod capture_panel;
mod capture_shortcut;
mod capture_tray;
mod closing;
mod files;
mod frame;
mod imports;
mod language;
mod notifications;
mod preferences;
mod service;
mod updates;

use backend::{Backend, RunningBackend};
use tauri::{
    AppHandle, Manager, RunEvent, WebviewUrl, WebviewWindowBuilder, tray::TrayIconBuilder,
    webview::NewWindowResponse,
};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};

fn restore(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main")
        && let Err(error) = window
            .show()
            .and_then(|_| window.unminimize())
            .and_then(|_| window.set_focus())
    {
        eprintln!("Could not restore movo: {error}");
    }
}

fn service_error(app: &AppHandle, message: String) {
    if !app.state::<updates::Updates>().report_service_failure() {
        return;
    }
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.hide();
    }
    let handle = app.clone();
    let labels = language::messages(app);
    app.dialog()
        .message(message)
        .title("movo")
        .kind(MessageDialogKind::Error)
        .buttons(MessageDialogButtons::OkCancelCustom(
            labels.restart.clone(),
            labels.quit.clone(),
        ))
        .show(move |restart| {
            if restart {
                handle.request_restart();
            } else {
                handle.exit(1);
            }
        });
}

fn launch(app: &AppHandle) -> Result<Backend, Box<dyn std::error::Error>> {
    preferences::setup(app)?;
    let root = app.path().resource_dir()?.join("runtime");
    let handle = app.clone();
    let dev_url = app
        .config()
        .build
        .dev_url
        .clone()
        .filter(|_| cfg!(debug_assertions));
    let notifier = app.clone();
    let (backend, port) = Backend::start(
        &root,
        dev_url.is_some(),
        move |message| {
            if let Err(error) = notifications::show(&notifier, message) {
                eprintln!("Could not send notification: {error}");
            }
        },
        move || {
            service_error(&handle, language::messages(&handle).service_stopped.clone());
        },
    )?;
    let url = match dev_url {
        Some(url) => url,
        None => tauri::Url::parse(&format!(
            "http://127.0.0.1:{port}/?version={}",
            app.package_info().version
        ))?,
    };
    let origin = url.origin();
    app.add_capability(
        tauri::ipc::CapabilityBuilder::new("desktop-media")
            .window("main")
            .remote(format!("{}/*", origin.ascii_serialization()))
            .permission("allow-media-import")
            .permission("allow-audio-capture")
            .permission("allow-notification-preference")
            .permission("allow-window-preferences")
            .permission("allow-file-actions")
            .permission("allow-updates")
            .permission("core:app:allow-version")
            .permission("allow-window-frame")
            .permission("allow-close-requests")
            .permission("core:window:allow-minimize")
            .permission("core:window:allow-toggle-maximize")
            .permission("core:window:allow-close")
            .permission("core:window:allow-is-maximized")
            .permission("core:window:allow-is-fullscreen")
            .permission("core:window:allow-start-dragging")
            .permission("core:window:allow-internal-toggle-maximize")
            .permission("allow-capture-shortcut")
            .permission("core:event:allow-listen")
            .permission("core:event:allow-unlisten"),
    )?;
    app.add_capability(
        tauri::ipc::CapabilityBuilder::new("capture-panel")
            .window("capture")
            .remote(format!("{}/*", origin.ascii_serialization()))
            .permission("allow-audio-capture")
            .permission("allow-capture-panel")
            .permission("core:window:allow-start-dragging")
            .permission("core:event:allow-listen")
            .permission("core:event:allow-unlisten"),
    )?;
    app.manage(backend.service.clone());
    app.manage(imports::Imports::default());
    app.manage(capture::Captures::new(
        app.path().app_cache_dir()?.join("captures"),
    )?);
    app.manage(closing::Closing::default());
    capture_shortcut::setup(app);
    notifications::setup(app)?;
    let menu = language::menu(app)?;
    let handle = app.clone();
    let panel_url = url.clone();
    let window = frame::style(WebviewWindowBuilder::new(
        app,
        "main",
        WebviewUrl::External(url),
    ))
    .title("movo")
    .inner_size(1180.0, 800.0)
    .visible(false)
    .min_inner_size(480.0, 400.0)
    .enable_clipboard_access()
    .on_page_load(|window, payload| {
        if matches!(payload.event(), tauri::webview::PageLoadEvent::Started) {
            window.state::<imports::Imports>().clear();
            window.state::<closing::Closing>().page_loading();
            frame::release(&window);
            capture::preview::close(window.app_handle());
        }
    })
    .on_navigation(move |url| url.origin() == origin)
    .on_new_window(move |url, _| {
        if matches!(url.scheme(), "https" | "http")
            && let Err(error) = tauri_plugin_opener::open_url(url.as_str(), None::<&str>)
        {
            eprintln!("Could not open link: {error}");
            handle
                .dialog()
                .message(&language::messages(&handle).link_failed)
                .show(|_| {});
        }
        NewWindowResponse::Deny
    })
    .build()?;
    frame::attach(&window)?;
    window.show()?;
    capture_panel::create(app, panel_url)?;
    let icon = if cfg!(target_os = "macos") {
        tauri::include_image!("icons/tray-template.png")
    } else {
        app.default_window_icon()
            .ok_or("Missing application icon")?
            .clone()
            .to_owned()
    };
    let tray = TrayIconBuilder::with_id(capture_tray::TRAY);
    let tray = if cfg!(target_os = "macos") {
        tray.icon_templated(icon.clone())
    } else {
        tray.icon(icon.clone())
    };
    let tray = tray
        .tooltip("movo")
        .menu(&menu)
        .on_menu_event(|app, event| match event.id().as_ref() {
            "show" => restore(app),
            "capture" => capture_shortcut::toggle(app),
            "quit" => closing::quit(app),
            _ => {}
        })
        .build(app);
    app.manage(capture_tray::TrayIcons::new(icon));
    app.state::<closing::Closing>()
        .allow_hiding(tray.is_ok() && !cfg!(target_os = "linux"));
    if let Err(error) = tray {
        eprintln!("Could not create tray icon: {error}");
    }
    let handle = app.clone();
    let main = window.clone();
    window.on_window_event(move |event| {
        if let tauri::WindowEvent::DragDrop(event) = event {
            imports::drag(&handle, event);
        }
        if let tauri::WindowEvent::Focused(_) = event {
            capture_panel::follow(&handle);
        }
        if matches!(
            event,
            tauri::WindowEvent::Focused(false) | tauri::WindowEvent::Resized(_)
        ) && main.is_minimized().unwrap_or(false)
        {
            capture::preview::close(&handle);
        }
        if let tauri::WindowEvent::CloseRequested { api, .. } = event {
            api.prevent_close();
            closing::request(&handle);
        }
    });
    Ok(backend)
}

fn main() {
    let panel = capture_panel::CapturePanel::default();
    if std::env::args().any(|argument| argument == capture_shortcut::TOGGLE_ARGUMENT) {
        panel.request();
    }
    tauri::Builder::default()
        .manage(panel)
        .invoke_handler(tauri::generate_handler![
            imports::choose_media,
            imports::take_drop,
            imports::release_media,
            imports::import_media,
            imports::cancel_import,
            capture::capture_support,
            capture::capture_sources,
            capture::capture_status,
            capture::start_capture,
            capture::mute_capture_microphone,
            capture::stop_capture,
            capture::retry_capture,
            capture::discard_capture,
            capture::microphone::capture_microphones,
            capture::preview::preview_microphone,
            capture::preview::stop_microphone_preview,
            capture_panel::capture_panel_ready,
            capture_panel::open_capture_picker,
            capture_panel::close_capture_panel,
            capture_panel::fit_capture_picker,
            capture_shortcut::capture_shortcut,
            capture_shortcut::set_capture_shortcut,
            capture_shortcut::pause_capture_shortcut,
            files::save_transcript,
            files::save_recording,
            files::reveal_recording,
            closing::answer_close_requests,
            closing::close_window,
            #[cfg(windows)]
            frame::place_maximize_button,
            notifications::enable_notifications,
            language::set_desktop_language,
            preferences::window_preferences,
            preferences::set_window_preferences,
            updates::pending_update,
            updates::check_update,
            updates::download_update,
            updates::install_update
        ])
        .plugin(tauri_plugin_single_instance::init(|app, arguments, _| {
            if arguments
                .iter()
                .any(|argument| argument == capture_shortcut::TOGGLE_ARGUMENT)
            {
                capture_shortcut::toggle(app);
            } else {
                restore(app);
            }
        }))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(RunningBackend::default())
        .manage(updates::Updates::default())
        .manage(notifications::Notifications::default())
        .build(tauri::generate_context!())
        .expect("Could not initialize movo")
        .run(move |app, event| match event {
            RunEvent::Ready => match launch(app) {
                Ok(backend) => app.state::<RunningBackend>().keep(backend),
                Err(error) => {
                    eprintln!("Could not start movo: {error}");
                    let labels = language::messages(app);
                    let message = error
                        .downcast_ref::<backend::StartupFailure>()
                        .map_or(labels.startup_failed.as_str(), |failure| {
                            failure.message(labels)
                        });
                    service_error(app, message.into());
                }
            },
            RunEvent::ExitRequested { api, .. } if app.state::<updates::Updates>().installing() => {
                api.prevent_exit();
            }
            RunEvent::Exit => {
                if let Some(captures) = app.try_state::<capture::Captures>() {
                    captures.discard_all();
                }
                preferences::finish(app);
                app.state::<RunningBackend>().stop();
            }
            #[cfg(target_os = "macos")]
            RunEvent::Reopen { .. } => restore(app),
            _ => {}
        });
}
