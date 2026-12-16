use super::{Application, Connect, Target, encoder::Format, encoder::Sink};
use std::{
    collections::HashMap,
    path::Path,
    sync::{
        Arc,
        atomic::{AtomicBool, Ordering},
        mpsc,
    },
    thread::{self, JoinHandle},
    time::Duration,
};
use wasapi::{
    AudioCaptureClient, AudioClient, DeviceEnumerator, Direction, SampleType, SessionState,
    StreamMode, WaveFormat, initialize_mta,
};
use windows::{
    Win32::{
        Foundation::CloseHandle,
        Storage::FileSystem::{GetFileVersionInfoSizeW, GetFileVersionInfoW, VerQueryValueW},
        System::{
            Com::CoUninitialize,
            Diagnostics::ToolHelp::{
                CreateToolhelp32Snapshot, PROCESSENTRY32W, Process32FirstW, Process32NextW,
                TH32CS_SNAPPROCESS,
            },
            Performance::{QueryPerformanceCounter, QueryPerformanceFrequency},
            Threading::{
                OpenProcess, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION,
                QueryFullProcessImageNameW,
            },
        },
    },
    core::{HSTRING, PCWSTR, PWSTR, w},
};

const FORMAT: Format = Format {
    rate: 48_000,
    channels: 2,
};
const WAIT_MS: u32 = 100;
const BUFFER_100NS: i64 = 20_000_000;

fn with_com<T: Send + 'static>(work: impl FnOnce() -> T + Send + 'static) -> T {
    thread::spawn(move || {
        let initialized = initialize_mta().is_ok();
        let result = work();
        if initialized {
            unsafe { CoUninitialize() };
        }
        result
    })
    .join()
    .expect("Audio capture thread panicked")
}

pub fn unsupported() -> Option<&'static str> {
    with_com(|| {
        AudioClient::new_application_loopback_client(std::process::id(), false)
            .err()
            .map(|error| {
                eprintln!("Application audio capture is unavailable: {error}");
                "windows"
            })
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
    while next.is_ok() {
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
    }
    unsafe { CloseHandle(snapshot) }.map_err(|error| error.to_string())?;
    Ok(found)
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

fn image_path(id: u32) -> Option<String> {
    let process = unsafe { OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, id) }.ok()?;
    let mut buffer = [0u16; 32_768];
    let mut length = buffer.len() as u32;
    let read = unsafe {
        QueryFullProcessImageNameW(
            process,
            PROCESS_NAME_WIN32,
            PWSTR(buffer.as_mut_ptr()),
            &mut length,
        )
    };
    let _ = unsafe { CloseHandle(process) };
    read.ok()?;
    Some(String::from_utf16_lossy(&buffer[..length as usize]))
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

fn display_name(id: u32, executable: &str) -> String {
    let path = image_path(id);
    path.as_deref()
        .and_then(file_description)
        .or_else(|| {
            path.as_deref()
                .and_then(|path| Path::new(path).file_stem())
                .map(|stem| stem.to_string_lossy().into_owned())
        })
        .unwrap_or_else(|| executable.trim_end_matches(".exe").to_string())
}

fn playing_processes() -> Result<Vec<u32>, wasapi::WasapiError> {
    let devices = DeviceEnumerator::new()?.get_device_collection(Direction::Render)?;
    let mut playing = Vec::new();
    for device in &devices {
        let sessions = device?
            .get_iaudiosessionmanager()?
            .get_audiosessionenumerator()?;
        for session in &sessions {
            let session = session?;
            if session.get_state()? == SessionState::Active
                && let Ok(id) = session.get_process_id()
                && id != 0
            {
                playing.push(id);
            }
        }
    }
    Ok(playing)
}

pub fn applications() -> Result<Vec<Application>, String> {
    let playing = with_com(playing_processes).map_err(|error| error.to_string())?;
    let processes = processes()?;
    let own = std::process::id();
    let mut roots: Vec<u32> = playing
        .into_iter()
        .filter(|id| ancestors(&processes, *id).all(|ancestor| ancestor != own))
        .map(|id| application_root(&processes, id))
        .collect();
    roots.sort_unstable();
    roots.dedup();
    let mut applications: Vec<Application> = roots
        .into_iter()
        .map(|id| Application {
            id: id.to_string(),
            name: display_name(
                id,
                processes
                    .get(&id)
                    .map_or("", |process| process.executable.as_str()),
            ),
        })
        .collect();
    applications.sort_by_key(|application| application.name.to_lowercase());
    Ok(applications)
}

struct Clock {
    frequency: i64,
    reference: u64,
    offset: Duration,
}

impl Clock {
    fn new(sink: &Sink) -> Self {
        let mut frequency = 0;
        let mut counter = 0;
        unsafe {
            let _ = QueryPerformanceFrequency(&mut frequency);
            let _ = QueryPerformanceCounter(&mut counter);
        }
        let offset = sink.started().elapsed();
        Self {
            frequency,
            reference: (i128::from(counter) * 10_000_000 / i128::from(frequency.max(1))) as u64,
            offset,
        }
    }

    fn at(&self, timestamp: u64) -> Duration {
        let hundreds = |value: u64| Duration::from_nanos(value.saturating_mul(100));
        if self.frequency == 0 {
            return self.offset;
        }
        match timestamp.checked_sub(self.reference) {
            Some(after) => self.offset + hundreds(after),
            None => self
                .offset
                .saturating_sub(hundreds(self.reference - timestamp)),
        }
    }
}

struct Opened {
    client: AudioClient,
    capture: AudioCaptureClient,
    event: wasapi::Handle,
    sink: Sink,
}

fn open(process: u32, include: bool, connect: Connect) -> Result<Opened, String> {
    let text = |error: wasapi::WasapiError| error.to_string();
    let mut client =
        AudioClient::new_application_loopback_client(process, include).map_err(text)?;
    let format = WaveFormat::new(
        32,
        32,
        SampleType::Float,
        FORMAT.rate as usize,
        usize::from(FORMAT.channels),
        None,
    );
    client
        .initialize_client(
            &format,
            Direction::Capture,
            StreamMode::EventsShared {
                autoconvert: true,
                buffer_duration_hns: BUFFER_100NS,
            },
            None,
        )
        .map_err(text)?;
    let event = client.set_get_eventhandle().map_err(text)?;
    let capture = client.get_audiocaptureclient().map_err(text)?;
    let sink = connect(FORMAT)?;
    client.start_stream().map_err(text)?;
    Ok(Opened {
        client,
        capture,
        event,
        sink,
    })
}

fn run(opened: &Opened, running: &AtomicBool) -> Result<(), String> {
    let clock = Clock::new(&opened.sink);
    let frame_bytes = usize::from(FORMAT.channels) * size_of::<f32>();
    let mut buffer = Vec::new();
    while running.load(Ordering::Relaxed) {
        let _ = opened.event.wait_for_event(WAIT_MS);
        loop {
            let frames = opened
                .capture
                .get_next_packet_size()
                .map_err(|error| error.to_string())?
                .unwrap_or(0) as usize;
            if frames == 0 {
                break;
            }
            buffer.resize(frames * frame_bytes, 0);
            let (read, info) = opened
                .capture
                .read_from_device(&mut buffer)
                .map_err(|error| error.to_string())?;
            let samples = buffer[..read as usize * frame_bytes]
                .as_chunks::<4>()
                .0
                .iter()
                .map(|bytes| f32::from_le_bytes(*bytes))
                .collect();
            if info.flags.timestamp_error {
                opened.sink.push_arrived(samples)?;
            } else {
                opened.sink.push_at(clock.at(info.timestamp), samples)?;
            }
        }
    }
    opened
        .client
        .stop_stream()
        .map_err(|error| error.to_string())
}

pub struct Stream {
    running: Arc<AtomicBool>,
    thread: JoinHandle<()>,
}

impl Stream {
    pub fn stop(self) {
        self.running.store(false, Ordering::Relaxed);
        if self.thread.join().is_err() {
            eprintln!("The audio capture thread panicked.");
        }
    }

    pub fn ended(&self) -> bool {
        self.thread.is_finished()
    }
}

pub fn start(target: Target, connect: Connect) -> Result<Stream, String> {
    let (process, include) = match target {
        Target::System => (std::process::id(), false),
        Target::Application(id) => (
            id.parse()
                .map_err(|_| format!("Invalid application id: {id}"))?,
            true,
        ),
    };
    let running = Arc::new(AtomicBool::new(true));
    let flag = running.clone();
    let (ready, started) = mpsc::channel();
    let thread = thread::spawn(move || {
        let initialized = initialize_mta().is_ok();
        match open(process, include, connect) {
            Ok(opened) => {
                let _ = ready.send(Ok(()));
                if let Err(error) = run(&opened, &flag) {
                    eprintln!("Audio capture stopped: {error}");
                }
            }
            Err(error) => {
                let _ = ready.send(Err(error));
            }
        }
        if initialized {
            unsafe { CoUninitialize() };
        }
    });
    started
        .recv()
        .map_err(|_| "The audio capture thread stopped.".to_string())??;
    Ok(Stream { running, thread })
}
