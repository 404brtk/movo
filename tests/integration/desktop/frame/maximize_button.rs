use super::*;
use std::{cell::RefCell, rc::Rc};
use windows::Win32::{
    Foundation::{POINT, RECT},
    Graphics::Gdi::MapWindowPoints,
    UI::WindowsAndMessaging::{
        DestroyWindow, DispatchMessageW, GW_HWNDPREV, GWL_STYLE, GetWindow, GetWindowLongW,
        GetWindowRect, MSG, PM_REMOVE, PeekMessageW, SendMessageW, WS_OVERLAPPEDWINDOW, WS_VISIBLE,
    },
};

struct Window(HWND);

impl Drop for Window {
    fn drop(&mut self) {
        let _ = unsafe { DestroyWindow(self.0) };
    }
}

fn top_level() -> Window {
    Window(
        unsafe {
            CreateWindowExW(
                WINDOW_EX_STYLE::default(),
                w!("STATIC"),
                w!("movo"),
                WS_OVERLAPPEDWINDOW,
                0,
                0,
                800,
                600,
                None,
                None,
                None,
                None,
            )
        }
        .unwrap(),
    )
}

fn recorded(parent: &Window) -> (HWND, Rc<RefCell<Vec<Pointer>>>) {
    let pointers = Rc::new(RefCell::new(Vec::new()));
    let seen = pointers.clone();
    let button = attach(parent.0, move |pointer| seen.borrow_mut().push(pointer)).unwrap();
    (button, pointers)
}

fn bounds(x: i32, y: i32, width: i32, height: i32) -> Option<Bounds> {
    Some(Bounds {
        x,
        y,
        width,
        height,
    })
}

fn send(button: HWND, message: u32) -> isize {
    unsafe {
        SendMessageW(
            button,
            message,
            Some(WPARAM(HTMAXBUTTON as usize)),
            Some(LPARAM(0)),
        )
    }
    .0
}

fn deliver_window_commands(parent: &Window) {
    let mut message = MSG::default();
    while unsafe {
        PeekMessageW(
            &mut message,
            Some(parent.0),
            WM_SYSCOMMAND,
            WM_SYSCOMMAND,
            PM_REMOVE,
        )
    }
    .as_bool()
    {
        unsafe { DispatchMessageW(&message) };
    }
}

fn shown(button: HWND) -> bool {
    (unsafe { GetWindowLongW(button, GWL_STYLE) }) as u32 & WS_VISIBLE.0 != 0
}

fn area_in(parent: &Window, button: HWND) -> RECT {
    let mut screen = RECT::default();
    unsafe { GetWindowRect(button, &mut screen) }.unwrap();
    let mut corners = [
        POINT {
            x: screen.left,
            y: screen.top,
        },
        POINT {
            x: screen.right,
            y: screen.bottom,
        },
    ];
    unsafe { MapWindowPoints(None, Some(parent.0), &mut corners) };
    RECT {
        left: corners[0].x,
        top: corners[0].y,
        right: corners[1].x,
        bottom: corners[1].y,
    }
}

#[test]
fn covers_the_page_button_below_the_resize_borders_until_released() {
    let parent = top_level();
    let (button, pointers) = recorded(&parent);
    assert!(!shown(button));
    place(parent.0, bounds(700, 0, 36, 56)).unwrap();
    assert!(shown(button));
    assert_eq!(
        area_in(&parent, button),
        RECT {
            left: 700,
            top: 0,
            right: 736,
            bottom: 56
        }
    );
    send(button, WM_NCMOUSEMOVE);
    place(parent.0, None).unwrap();
    assert!(!shown(button));
    assert_eq!(*pointers.borrow(), [Pointer::Over, Pointer::Away]);
}

unsafe extern "system" fn default_procedure(
    window: HWND,
    message: u32,
    wparam: WPARAM,
    lparam: LPARAM,
) -> LRESULT {
    unsafe { DefWindowProcW(window, message, wparam, lparam) }
}

#[test]
fn stays_under_tauri_resize_borders() {
    let class = WNDCLASSEXW {
        cbSize: size_of::<WNDCLASSEXW>() as u32,
        lpfnWndProc: Some(default_procedure),
        lpszClassName: TAURI_RESIZE_BORDERS,
        ..Default::default()
    };
    unsafe { RegisterClassExW(&class) };
    let parent = top_level();
    let borders = unsafe {
        CreateWindowExW(
            WINDOW_EX_STYLE::default(),
            TAURI_RESIZE_BORDERS,
            PCWSTR::null(),
            WS_CHILD | WS_CLIPSIBLINGS,
            0,
            0,
            800,
            600,
            Some(parent.0),
            None,
            None,
            None,
        )
    }
    .unwrap();
    let (button, _) = recorded(&parent);
    place(parent.0, bounds(700, 0, 36, 56)).unwrap();
    assert_eq!(unsafe { GetWindow(button, GW_HWNDPREV) }.unwrap(), borders);
}

#[test]
fn answers_as_the_maximize_button_and_toggles_on_release() {
    let parent = top_level();
    let (button, pointers) = recorded(&parent);
    place(parent.0, bounds(700, 0, 36, 56)).unwrap();
    assert_eq!(send(button, WM_NCHITTEST), HTMAXBUTTON as isize);
    send(button, WM_NCMOUSEMOVE);
    send(button, WM_NCLBUTTONDOWN);
    send(button, WM_NCLBUTTONUP);
    deliver_window_commands(&parent);
    assert!(unsafe { IsZoomed(parent.0) }.as_bool());
    send(button, WM_NCLBUTTONDOWN);
    send(button, WM_NCLBUTTONUP);
    deliver_window_commands(&parent);
    assert!(!unsafe { IsZoomed(parent.0) }.as_bool());
    send(button, WM_NCMOUSELEAVE);
    assert_eq!(
        *pointers.borrow(),
        [
            Pointer::Over,
            Pointer::Pressed,
            Pointer::Over,
            Pointer::Pressed,
            Pointer::Over,
            Pointer::Away
        ]
    );
}

#[test]
fn a_press_released_elsewhere_does_not_toggle_on_return() {
    let parent = top_level();
    let (button, pointers) = recorded(&parent);
    place(parent.0, bounds(700, 0, 36, 56)).unwrap();
    send(button, WM_NCLBUTTONDOWN);
    send(button, WM_NCMOUSELEAVE);
    send(button, WM_NCMOUSEMOVE);
    send(button, WM_NCLBUTTONUP);
    deliver_window_commands(&parent);
    assert!(!unsafe { IsZoomed(parent.0) }.as_bool());
    assert_eq!(
        *pointers.borrow(),
        [Pointer::Pressed, Pointer::Away, Pointer::Over]
    );
}
