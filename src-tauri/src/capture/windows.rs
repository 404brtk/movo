#[path = "windows/audio.rs"]
mod audio;

use super::{
    Application, CaptureError, Stream, Target, icons,
    microphone::Device,
    sink::{Sink, samples_from_le_bytes},
};
use audio::{AudioStream, Source};
use std::{
    collections::HashMap,
    path::Path,
    sync::{
        Arc, LazyLock,
        atomic::{AtomicBool, Ordering},
        mpsc,
    },
    thread::{self, JoinHandle},
    time::Duration,
};
use windows::{
    Win32::{
        Foundation::{CloseHandle, ERROR_NO_MORE_FILES, FILETIME, HANDLE},
        Graphics::Gdi::{
            BI_RGB, BITMAP, BITMAPINFO, BITMAPINFOHEADER, CreateCompatibleDC, DIB_RGB_COLORS,
            DeleteDC, DeleteObject, GetDIBits, GetObjectW, HBITMAP, HDC,
        },
        Storage::FileSystem::{GetFileVersionInfoSizeW, GetFileVersionInfoW, VerQueryValueW},
        System::{
            Com::{COINIT_MULTITHREADED, CoInitializeEx, CoUninitialize},
            Diagnostics::ToolHelp::{
                CreateToolhelp32Snapshot, PROCESSENTRY32W, Process32FirstW, Process32NextW,
                TH32CS_SNAPPROCESS,
            },
            Performance::{QueryPerformanceCounter, QueryPerformanceFrequency},
            Threading::{
                GetProcessTimes, OpenProcess, PROCESS_NAME_WIN32,
                PROCESS_QUERY_LIMITED_INFORMATION, QueryFullProcessImageNameW,
            },
        },
        UI::{
            Shell::ExtractIconExW,
            WindowsAndMessaging::{DestroyIcon, GetIconInfo, HICON, ICONINFO},
        },
    },
    core::{HSTRING, PCWSTR, PWSTR, w},
};

pub const SYSTEM_CAPTURE_HEARS_MOVO: bool = false;
const SILENT_AFTER: Duration = Duration::from_millis(100);
const DELIVERY_DELAY: Duration = Duration::from_millis(50);

struct Com;

impl Com {
    fn initialize() -> Result<Self, String> {
        unsafe { CoInitializeEx(None, COINIT_MULTITHREADED) }
            .ok()
            .map_err(|error| format!("Could not initialize COM. {error}"))?;
        Ok(Self)
    }
}

impl Drop for Com {
    fn drop(&mut self) {
        unsafe { CoUninitialize() };
    }
}

fn with_com<T: Send + 'static>(work: impl FnOnce() -> T + Send + 'static) -> Result<T, String> {
    thread::spawn(move || {
        let _com = Com::initialize()?;
        Ok(work())
    })
    .join()
    .expect("Audio capture thread panicked")
}

pub fn unsupported() -> Option<&'static str> {
    with_com(|| {
        Source::System
            .activate()
            .err()
            .map(|error| error.to_string())
    })
    .unwrap_or_else(Some)
    .map(|error| {
        eprintln!("Application audio capture is unavailable: {error}");
        "windows"
    })
}

struct Process {
    parent: u32,
    executable: String,
}

fn processes() -> Result<HashMap<u32, Process>, String> {
    let snapshot = unsafe { CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) }
        .map_err(|error| error.to_string())?;
    let mut entry = PROCESSENTRY32W {
        dwSize: size_of::<PROCESSENTRY32W>() as u32,
        ..Default::default()
    };
    let mut found = HashMap::new();
    let mut next = unsafe { Process32FirstW(snapshot, &mut entry) };
    let listed = loop {
        match next {
            Ok(()) => {}
            Err(error) if error.code() == ERROR_NO_MORE_FILES.to_hresult() => break Ok(found),
            Err(error) => break Err(format!("Could not list processes. {error}")),
        }
        let length = entry
            .szExeFile
            .iter()
            .position(|&unit| unit == 0)
            .unwrap_or(entry.szExeFile.len());
        found.insert(
            entry.th32ProcessID,
            Process {
                parent: entry.th32ParentProcessID,
                executable: String::from_utf16_lossy(&entry.szExeFile[..length]).to_lowercase(),
            },
        );
        next = unsafe { Process32NextW(snapshot, &mut entry) };
    };
    unsafe { CloseHandle(snapshot) }.map_err(|error| error.to_string())?;
    listed
}

fn ancestors(processes: &HashMap<u32, Process>, id: u32) -> impl Iterator<Item = u32> + '_ {
    std::iter::successors(Some(id), |current| {
        processes
            .get(current)
            .map(|process| process.parent)
            .filter(|parent| *parent != 0 && parent != current && processes.contains_key(parent))
    })
    .take(processes.len())
}

fn application_root(processes: &HashMap<u32, Process>, id: u32) -> u32 {
    let executable = processes.get(&id).map(|process| &process.executable);
    ancestors(processes, id)
        .take_while(|ancestor| {
            processes.get(ancestor).map(|process| &process.executable) == executable
        })
        .last()
        .unwrap_or(id)
}

fn query_process<T>(id: u32, query: impl FnOnce(HANDLE) -> Option<T>) -> Option<T> {
    let process = unsafe { OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, id) }.ok()?;
    let value = query(process);
    let _ = unsafe { CloseHandle(process) };
    value
}

fn image_path(id: u32) -> Option<String> {
    query_process(id, |process| {
        let mut buffer = [0u16; 32_768];
        let mut length = buffer.len() as u32;
        unsafe {
            QueryFullProcessImageNameW(
                process,
                PROCESS_NAME_WIN32,
                PWSTR(buffer.as_mut_ptr()),
                &mut length,
            )
        }
        .ok()?;
        Some(String::from_utf16_lossy(&buffer[..length as usize]))
    })
}

fn started_at(id: u32) -> Option<u64> {
    query_process(id, |process| {
        let [mut created, mut exited, mut kernel, mut user] = [FILETIME::default(); 4];
        unsafe { GetProcessTimes(process, &mut created, &mut exited, &mut kernel, &mut user) }
            .ok()?;
        Some(u64::from(created.dwHighDateTime) << 32 | u64::from(created.dwLowDateTime))
    })
}

fn application_id(process: u32) -> Option<String> {
    Some(format!("{process}@{}", started_at(process)?))
}

fn application_process(id: &str) -> Result<u32, String> {
    let invalid = || format!("Invalid application id: {id}");
    let (process, started) = id.split_once('@').ok_or_else(invalid)?;
    let process: u32 = process.parse().map_err(|_| invalid())?;
    let started: u64 = started.parse().map_err(|_| invalid())?;
    if started_at(process) != Some(started) {
        return Err("The application is no longer running.".into());
    }
    Ok(process)
}

fn file_description(path: &str) -> Option<String> {
    let path = HSTRING::from(path);
    let size = unsafe { GetFileVersionInfoSizeW(&path, None) };
    if size == 0 {
        return None;
    }
    let mut data = vec![0u8; size as usize];
    unsafe { GetFileVersionInfoW(&path, None, size, data.as_mut_ptr().cast()) }.ok()?;
    let mut value = std::ptr::null_mut();
    let mut length = 0u32;
    let query = |key: PCWSTR, value: &mut *mut std::ffi::c_void, length: &mut u32| unsafe {
        VerQueryValueW(data.as_ptr().cast(), key, value, length).as_bool()
    };
    if !query(w!("\\VarFileInfo\\Translation"), &mut value, &mut length) || length < 4 {
        return None;
    }
    let [language, code_page] = unsafe { value.cast::<[u16; 2]>().read_unaligned() };
    let key = HSTRING::from(format!(
        "\\StringFileInfo\\{language:04x}{code_page:04x}\\FileDescription"
    ));
    if !query(PCWSTR(key.as_ptr()), &mut value, &mut length) || length == 0 {
        return None;
    }
    let text = unsafe { std::slice::from_raw_parts(value.cast::<u16>(), length as usize) };
    let text = &text[..text
        .iter()
        .position(|&unit| unit == 0)
        .unwrap_or(text.len())];
    let description = String::from_utf16_lossy(text).trim().to_string();
    (!description.is_empty()).then_some(description)
}

fn display_name(path: Option<&str>, executable: &str) -> String {
    path.and_then(file_description)
        .or_else(|| {
            path.and_then(|path| Path::new(path).file_stem())
                .map(|stem| stem.to_string_lossy().into_owned())
        })
        .unwrap_or_else(|| executable.trim_end_matches(".exe").to_string())
}

fn bitmap_bgra(context: HDC, bitmap: HBITMAP) -> Option<(u32, u32, Vec<u8>)> {
    let mut header = BITMAP::default();
    let read = unsafe {
        GetObjectW(
            bitmap.into(),
            size_of::<BITMAP>() as i32,
            Some(std::ptr::from_mut(&mut header).cast()),
        )
    };
    let (width, height) = (
        u32::try_from(header.bmWidth).ok()?,
        u32::try_from(header.bmHeight).ok()?,
    );
    if read == 0 || width == 0 || height == 0 {
        return None;
    }
    let mut info = BITMAPINFO {
        bmiHeader: BITMAPINFOHEADER {
            biSize: size_of::<BITMAPINFOHEADER>() as u32,
            biWidth: header.bmWidth,
            biHeight: -header.bmHeight,
            biPlanes: 1,
            biBitCount: 32,
            biCompression: BI_RGB.0,
            ..Default::default()
        },
        ..Default::default()
    };
    let mut pixels = vec![0u8; width as usize * height as usize * 4];
    let lines = unsafe {
        GetDIBits(
            context,
            bitmap,
            0,
            height,
            Some(pixels.as_mut_ptr().cast()),
            &mut info,
            DIB_RGB_COLORS,
        )
    };
    (lines == height as i32).then_some((width, height, pixels))
}

fn icon_rgba(icon: HICON) -> Option<(u32, u32, Vec<u8>)> {
    let mut info = ICONINFO::default();
    unsafe { GetIconInfo(icon, &mut info) }.ok()?;
    let context = unsafe { CreateCompatibleDC(None) };
    let color = bitmap_bgra(context, info.hbmColor);
    let mask = bitmap_bgra(context, info.hbmMask);
    unsafe {
        let _ = DeleteDC(context);
        let _ = DeleteObject(info.hbmColor.into());
        let _ = DeleteObject(info.hbmMask.into());
    }
    let (width, height, mut pixels) = color?;
    let opaque_mask = pixels
        .as_chunks::<4>()
        .0
        .iter()
        .all(|pixel| pixel[3] == 0)
        .then_some(mask)
        .flatten()
        .filter(|(_, mask_height, _)| *mask_height == height);
    for (index, pixel) in pixels.as_chunks_mut::<4>().0.iter_mut().enumerate() {
        pixel.swap(0, 2);
        if let Some((_, _, mask)) = &opaque_mask {
            pixel[3] = if mask[index * 4] == 0 { u8::MAX } else { 0 };
        }
    }
    Some((width, height, pixels))
}

fn png(width: u32, height: u32, rgba: &[u8]) -> Option<Vec<u8>> {
    let mut bytes = Vec::new();
    let mut encoder = png::Encoder::new(&mut bytes, width, height);
    encoder.set_color(png::ColorType::Rgba);
    encoder.set_depth(png::BitDepth::Eight);
    let mut writer = encoder.write_header().ok()?;
    writer.write_image_data(rgba).ok()?;
    writer.finish().ok()?;
    Some(bytes)
}

fn icon(path: &str) -> Option<String> {
    icons::cached(path, || {
        let mut icon = HICON::default();
        let extracted =
            unsafe { ExtractIconExW(&HSTRING::from(path), 0, Some(&mut icon), None, 1) };
        if extracted == 0 || icon.is_invalid() {
            return None;
        }
        let rgba = icon_rgba(icon);
        let _ = unsafe { DestroyIcon(icon) };
        let (width, height, rgba) = rgba?;
        icons::data_url("image/png", &png(width, height, &rgba)?)
    })
}

pub fn applications() -> Result<Vec<Application>, String> {
    let playing = with_com(audio::playing_processes)?.map_err(|error| error.to_string())?;
    let processes = processes()?;
    let own = std::process::id();
    let mut roots: Vec<u32> = playing
        .into_iter()
        .filter(|id| ancestors(&processes, *id).all(|ancestor| ancestor != own))
        .map(|id| application_root(&processes, id))
        .collect();
    roots.sort_unstable();
    roots.dedup();
    Ok(roots
        .into_iter()
        .filter_map(|id| {
            let path = image_path(id);
            Some(Application {
                id: application_id(id)?,
                name: display_name(
                    path.as_deref(),
                    processes
                        .get(&id)
                        .map_or("", |process| process.executable.as_str()),
                ),
                icon: path.as_deref().and_then(icon),
            })
        })
        .collect())
}

pub fn clock() -> Duration {
    static FREQUENCY: LazyLock<i64> = LazyLock::new(|| {
        let mut frequency = 0;
        unsafe { QueryPerformanceFrequency(&mut frequency) }
            .expect("Windows has a performance counter");
        frequency
    });
    let mut counter = 0;
    unsafe { QueryPerformanceCounter(&mut counter) }.expect("Windows has a performance counter");
    Duration::from_nanos((i128::from(counter) * 1_000_000_000 / i128::from(*FREQUENCY)) as u64)
}

fn run(stream: &AudioStream, sink: &Sink, running: &AtomicBool) -> Result<(), String> {
    let mut last_packet = clock();
    while running.load(Ordering::Relaxed) && !stream.replaced() {
        stream.wait().map_err(|error| error.to_string())?;
        while let Some(packet) = stream.read().map_err(|error| error.to_string())? {
            last_packet = clock();
            if packet.follows_lost_sound {
                sink.interrupted()?;
            }
            match packet.timestamp {
                Some(timestamp) => sink.push_at(timestamp, stream.format, packet.samples)?,
                None => sink.push_arrived(stream.format, packet.samples)?,
            }
        }
        let now = clock();
        if stream.pauses_in_silence && now.saturating_sub(last_packet) >= SILENT_AFTER {
            sink.silent_until(now.saturating_sub(DELIVERY_DELAY))?;
        }
    }
    Ok(())
}

struct AudioThread {
    running: Arc<AtomicBool>,
    thread: JoinHandle<Result<(), String>>,
}

impl Stream for AudioThread {
    fn stop(self: Box<Self>) -> Result<(), String> {
        self.running.store(false, Ordering::Relaxed);
        self.thread
            .join()
            .map_err(|_| "The audio capture thread panicked.".to_string())?
    }

    fn ended(&self) -> bool {
        self.thread.is_finished()
    }
}

fn open(source: Source, sink: Sink) -> Result<Box<dyn Stream>, CaptureError> {
    let running = Arc::new(AtomicBool::new(true));
    let flag = running.clone();
    let (ready, started) = mpsc::channel();
    let thread = thread::spawn(move || {
        let _com = Com::initialize()?;
        let opened = AudioStream::open(&source).and_then(|stream| {
            stream.start()?;
            Ok(stream)
        });
        let stream = match opened {
            Ok(stream) => stream,
            Err(error) => {
                let _ = ready.send(Err(source.failure(&error)));
                return Ok(());
            }
        };
        let _ = ready.send(Ok(()));
        let result = run(&stream, &sink, &flag);
        result.and(stream.stop().map_err(|error| error.to_string()))
    });
    let stream = Box::new(AudioThread { running, thread });
    match started.recv() {
        Ok(opened) => opened.map(|()| stream as Box<dyn Stream>),
        Err(_) => {
            stream.stop()?;
            Err("The audio capture thread stopped before starting."
                .to_string()
                .into())
        }
    }
}

pub fn start(target: Target, sink: Sink) -> Result<Box<dyn Stream>, CaptureError> {
    let source = match target {
        Target::System => Source::System,
        Target::Application(id) => Source::Application(application_process(&id)?),
    };
    open(source, sink)
}

pub fn request_microphone() -> Result<(), CaptureError> {
    Ok(())
}

pub fn microphones() -> Result<Vec<Device>, String> {
    with_com(audio::microphones)?.map_err(|error| format!("Could not list microphones. {error}"))
}

pub fn start_microphone(id: Option<&str>, sink: Sink) -> Result<Box<dyn Stream>, CaptureError> {
    open(Source::Microphone(id.map(str::to_owned)), sink)
}

#[cfg(test)]
#[path = "../../../tests/integration/desktop/capture/windows.rs"]
mod tests;
