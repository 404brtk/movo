use super::Bounds;
use serde::Serialize;
use std::cell::Cell;
use windows::{
    Win32::{
        Foundation::{ERROR_CLASS_ALREADY_EXISTS, HINSTANCE, HWND, LPARAM, LRESULT, WPARAM},
        System::LibraryLoader::GetModuleHandleW,
        UI::{
            Input::KeyboardAndMouse::{
                GetKeyState, TME_LEAVE, TME_NONCLIENT, TRACKMOUSEEVENT, TrackMouseEvent, VK_LBUTTON,
            },
            WindowsAndMessaging::{
                CreateWindowExW, DefWindowProcW, FindWindowExW, GWLP_USERDATA, GetParent,
                GetWindowLongPtrW, HTMAXBUTTON, HWND_TOP, IDC_ARROW, IsZoomed, LoadCursorW,
                PostMessageW, RegisterClassExW, SC_MAXIMIZE, SC_RESTORE, SW_HIDE, SWP_NOACTIVATE,
                SWP_SHOWWINDOW, SetWindowLongPtrW, SetWindowPos, ShowWindow, WINDOW_EX_STYLE,
                WM_NCDESTROY, WM_NCHITTEST, WM_NCLBUTTONDBLCLK, WM_NCLBUTTONDOWN, WM_NCLBUTTONUP,
                WM_NCMOUSELEAVE, WM_NCMOUSEMOVE, WM_SYSCOMMAND, WNDCLASSEXW, WS_CHILD,
                WS_CLIPSIBLINGS,
            },
        },
    },
    core::{Error, PCWSTR, Result, w},
};

const CLASS_NAME: PCWSTR = w!("MOVO_MAXIMIZE_BUTTON");
const TAURI_RESIZE_BORDERS: PCWSTR = w!("TAURI_DRAG_RESIZE_BORDERS");

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Pointer {
    Away,
    Over,
    Pressed,
}

struct Button {
    notify: Box<dyn Fn(Pointer)>,
    pointer: Cell<Pointer>,
    armed: Cell<bool>,
    tracking: Cell<bool>,
}

impl Button {
    fn show(&self, pointer: Pointer) {
        if self.pointer.replace(pointer) != pointer {
            (self.notify)(pointer);
        }
    }

    fn track_leave(&self, button: HWND) {
        if self.tracking.get() {
            return;
        }
        let mut request = TRACKMOUSEEVENT {
            cbSize: size_of::<TRACKMOUSEEVENT>() as u32,
            dwFlags: TME_LEAVE | TME_NONCLIENT,
            hwndTrack: button,
            dwHoverTime: 0,
        };
        match unsafe { TrackMouseEvent(&mut request) } {
            Ok(()) => self.tracking.set(true),
            Err(error) => eprintln!("Could not follow the pointer on the maximize button: {error}"),
        }
    }

    fn primary_button_held() -> bool {
        (unsafe { GetKeyState(VK_LBUTTON.0.into()) }) < 0
    }
}

pub fn attach(parent: HWND, notify: impl Fn(Pointer) + 'static) -> Result<HWND> {
    let instance: HINSTANCE = unsafe { GetModuleHandleW(None) }?.into();
    register_class(instance)?;
    let button = unsafe {
        CreateWindowExW(
            WINDOW_EX_STYLE::default(),
            CLASS_NAME,
            PCWSTR::null(),
            WS_CHILD | WS_CLIPSIBLINGS,
            0,
            0,
            0,
            0,
            Some(parent),
            None,
            Some(instance),
            None,
        )
    }?;
    let state = Box::new(Button {
        notify: Box::new(notify),
        pointer: Cell::new(Pointer::Away),
        armed: Cell::new(false),
        tracking: Cell::new(false),
    });
    unsafe { SetWindowLongPtrW(button, GWLP_USERDATA, Box::into_raw(state) as isize) };
    Ok(button)
}

pub fn place(parent: HWND, bounds: Option<Bounds>) -> Result<()> {
    let button = unsafe { FindWindowExW(Some(parent), None, CLASS_NAME, PCWSTR::null()) }?;
    let Some(bounds) = bounds else {
        let _ = unsafe { ShowWindow(button, SW_HIDE) };
        if let Some(state) = state(button) {
            state.armed.set(false);
            state.show(Pointer::Away);
        }
        return Ok(());
    };
    let resize_borders =
        unsafe { FindWindowExW(Some(parent), None, TAURI_RESIZE_BORDERS, PCWSTR::null()) };
    unsafe {
        SetWindowPos(
            button,
            Some(resize_borders.unwrap_or(HWND_TOP)),
            bounds.x,
            bounds.y,
            bounds.width,
            bounds.height,
            SWP_NOACTIVATE | SWP_SHOWWINDOW,
        )
    }
}

fn register_class(instance: HINSTANCE) -> Result<()> {
    let class = WNDCLASSEXW {
        cbSize: size_of::<WNDCLASSEXW>() as u32,
        lpfnWndProc: Some(procedure),
        hInstance: instance,
        hCursor: unsafe { LoadCursorW(None, IDC_ARROW) }?,
        lpszClassName: CLASS_NAME,
        ..Default::default()
    };
    if unsafe { RegisterClassExW(&class) } != 0 {
        return Ok(());
    }
    let error = Error::from_thread();
    if error.code() == ERROR_CLASS_ALREADY_EXISTS.to_hresult() {
        Ok(())
    } else {
        Err(error)
    }
}

fn state<'a>(button: HWND) -> Option<&'a Button> {
    let pointer = unsafe { GetWindowLongPtrW(button, GWLP_USERDATA) } as *const Button;
    unsafe { pointer.as_ref() }
}

fn toggle_maximized(button: HWND) {
    let Ok(parent) = (unsafe { GetParent(button) }) else {
        return;
    };
    let command = if unsafe { IsZoomed(parent) }.as_bool() {
        SC_RESTORE
    } else {
        SC_MAXIMIZE
    };
    if let Err(error) = unsafe {
        PostMessageW(
            Some(parent),
            WM_SYSCOMMAND,
            WPARAM(command as usize),
            LPARAM(0),
        )
    } {
        eprintln!("Could not maximize movo: {error}");
    }
}

unsafe extern "system" fn procedure(
    button: HWND,
    message: u32,
    wparam: WPARAM,
    lparam: LPARAM,
) -> LRESULT {
    let Some(state) = state(button) else {
        return unsafe { DefWindowProcW(button, message, wparam, lparam) };
    };
    match message {
        WM_NCHITTEST => LRESULT(HTMAXBUTTON as isize),
        WM_NCMOUSEMOVE => {
            state.track_leave(button);
            if state.armed.get() && Button::primary_button_held() {
                state.show(Pointer::Pressed);
            } else {
                state.armed.set(false);
                state.show(Pointer::Over);
            }
            LRESULT(0)
        }
        WM_NCLBUTTONDOWN | WM_NCLBUTTONDBLCLK => {
            state.track_leave(button);
            state.armed.set(true);
            state.show(Pointer::Pressed);
            LRESULT(0)
        }
        WM_NCLBUTTONUP => {
            if state.armed.replace(false) {
                state.show(Pointer::Over);
                toggle_maximized(button);
            }
            LRESULT(0)
        }
        WM_NCMOUSELEAVE => {
            state.tracking.set(false);
            state.show(Pointer::Away);
            LRESULT(0)
        }
        WM_NCDESTROY => {
            let owned = unsafe { SetWindowLongPtrW(button, GWLP_USERDATA, 0) } as *mut Button;
            drop(unsafe { Box::from_raw(owned) });
            unsafe { DefWindowProcW(button, message, wparam, lparam) }
        }
        _ => unsafe { DefWindowProcW(button, message, wparam, lparam) },
    }
}

#[cfg(test)]
#[path = "../../../tests/integration/desktop/frame/maximize_button.rs"]
mod tests;
