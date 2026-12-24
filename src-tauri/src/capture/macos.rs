use super::{
    Application, CaptureError, Stream, Target, icons,
    microphone::Device as Microphone,
    sink::{Format, Sink},
};
use block2::RcBlock;
use objc2::{AnyThread, rc::Retained, runtime::AnyObject};
use objc2_core_audio::{
    AudioConvertHostTimeToNanos, AudioDeviceCreateIOProcIDWithBlock, AudioDeviceDestroyIOProcID,
    AudioDeviceIOProcID, AudioDeviceStart, AudioDeviceStop, AudioGetCurrentHostTime,
    AudioHardwareCreateAggregateDevice, AudioHardwareCreateProcessTap,
    AudioHardwareDestroyAggregateDevice, AudioHardwareDestroyProcessTap,
    AudioObjectAddPropertyListenerBlock, AudioObjectGetPropertyData,
    AudioObjectGetPropertyDataSize, AudioObjectID, AudioObjectPropertyAddress,
    AudioObjectRemovePropertyListenerBlock, CATapDescription, CATapMuteBehavior,
    kAudioAggregateDeviceIsPrivateKey, kAudioAggregateDeviceIsStackedKey,
    kAudioAggregateDeviceMainSubDeviceKey, kAudioAggregateDeviceNameKey,
    kAudioAggregateDeviceSubDeviceListKey, kAudioAggregateDeviceTapAutoStartKey,
    kAudioAggregateDeviceTapListKey, kAudioAggregateDeviceUIDKey, kAudioDevicePropertyDeviceUID,
    kAudioHardwareBadObjectError, kAudioHardwarePropertyDefaultOutputDevice,
    kAudioHardwarePropertyProcessObjectList, kAudioHardwarePropertyTranslatePIDToProcessObject,
    kAudioObjectPropertyElementMain, kAudioObjectPropertyScopeGlobal, kAudioObjectSystemObject,
    kAudioProcessPropertyIsRunningOutput, kAudioProcessPropertyPID, kAudioSubDeviceUIDKey,
    kAudioSubTapDriftCompensationKey, kAudioSubTapUIDKey, kAudioTapPropertyFormat,
};
use objc2_core_audio_types::{
    AudioBuffer, AudioBufferList, AudioStreamBasicDescription, AudioTimeStamp, AudioTimeStampFlags,
    kAudioFormatFlagIsFloat, kAudioFormatFlagIsNonInterleaved, kAudioFormatLinearPCM,
};
use objc2_core_foundation::CFDictionary;
use objc2_foundation::{
    NSArray, NSBundle, NSDictionary, NSNumber, NSOperatingSystemVersion, NSProcessInfo, NSString,
    NSUUID, ns_string,
};
use std::{
    collections::BTreeMap,
    ffi::{CStr, c_void},
    path::{Path, PathBuf},
    ptr::NonNull,
    sync::{
        Arc,
        atomic::{AtomicBool, Ordering},
        mpsc::{self, Receiver, RecvTimeoutError, Sender},
    },
    thread::{self, JoinHandle},
    time::Duration,
};

pub const SYSTEM_CAPTURE_HEARS_MOVO: bool = true;
const OK: i32 = 0;
const PROCESS_CHECK: Duration = Duration::from_secs(1);

fn checked(status: i32, action: &str) -> Result<(), String> {
    if status == OK {
        Ok(())
    } else {
        Err(format!("Could not {action} (status {status})."))
    }
}

fn address(selector: u32) -> AudioObjectPropertyAddress {
    AudioObjectPropertyAddress {
        mSelector: selector,
        mScope: kAudioObjectPropertyScopeGlobal,
        mElement: kAudioObjectPropertyElementMain,
    }
}

fn read<T: Copy>(
    object: AudioObjectID,
    selector: u32,
    qualifier: Option<&i32>,
) -> Result<T, String> {
    read_if_present(object, selector, qualifier)?
        .ok_or_else(|| "The audio object no longer exists.".into())
}

fn read_if_present<T: Copy>(
    object: AudioObjectID,
    selector: u32,
    qualifier: Option<&i32>,
) -> Result<Option<T>, String> {
    let mut value = std::mem::MaybeUninit::<T>::uninit();
    let mut size = size_of::<T>() as u32;
    let (qualifier_size, qualifier) = qualifier.map_or((0, std::ptr::null()), |value| {
        (
            size_of::<i32>() as u32,
            std::ptr::from_ref(value).cast::<c_void>(),
        )
    });
    let status = unsafe {
        AudioObjectGetPropertyData(
            object,
            NonNull::from(&address(selector)),
            qualifier_size,
            qualifier,
            NonNull::from(&mut size),
            NonNull::new_unchecked(value.as_mut_ptr().cast()),
        )
    };
    if status == kAudioHardwareBadObjectError {
        return Ok(None);
    }
    checked(status, "read an audio property")?;
    if size as usize != size_of::<T>() {
        return Err(format!(
            "An audio property returned {size} bytes instead of {}.",
            size_of::<T>()
        ));
    }
    Ok(Some(unsafe { value.assume_init() }))
}

fn process_objects() -> Result<Vec<AudioObjectID>, String> {
    let system = kAudioObjectSystemObject as AudioObjectID;
    let property = address(kAudioHardwarePropertyProcessObjectList);
    let mut size = 0u32;
    checked(
        unsafe {
            AudioObjectGetPropertyDataSize(
                system,
                NonNull::from(&property),
                0,
                std::ptr::null(),
                NonNull::from(&mut size),
            )
        },
        "list audio processes",
    )?;
    let mut objects = vec![0 as AudioObjectID; size as usize / size_of::<AudioObjectID>()];
    if objects.is_empty() {
        return Ok(objects);
    }
    checked(
        unsafe {
            AudioObjectGetPropertyData(
                system,
                NonNull::from(&property),
                0,
                std::ptr::null(),
                NonNull::from(&mut size),
                NonNull::new_unchecked(objects.as_mut_ptr().cast()),
            )
        },
        "list audio processes",
    )?;
    objects.truncate(size as usize / size_of::<AudioObjectID>());
    Ok(objects)
}

fn executable(pid: i32) -> Option<PathBuf> {
    let mut buffer = vec![0u8; libc::PROC_PIDPATHINFO_MAXSIZE as usize];
    let length =
        unsafe { libc::proc_pidpath(pid, buffer.as_mut_ptr().cast(), buffer.len() as u32) };
    (length > 0).then(|| {
        buffer.truncate(length as usize);
        PathBuf::from(String::from_utf8_lossy(&buffer).into_owned())
    })
}

fn bundle_icon(bundle: &Path) -> Option<String> {
    let path = bundle.to_string_lossy();
    icons::cached(&path, || {
        let bundle = NSBundle::bundleWithPath(&NSString::from_str(&path))?;
        let name = bundle
            .objectForInfoDictionaryKey(ns_string!("CFBundleIconFile"))?
            .downcast::<NSString>()
            .ok()?
            .to_string();
        let name = Path::new(&name).file_stem()?.to_string_lossy().into_owned();
        let file = bundle
            .pathForResource_ofType(Some(&NSString::from_str(&name)), Some(ns_string!("icns")))?;
        let icns = std::fs::read(file.to_string()).ok()?;
        icons::data_url("image/png", icons::icns_png(&icns)?)
    })
}

fn application_of(path: &Path) -> Application {
    let bundle = path
        .ancestors()
        .filter(|ancestor| {
            ancestor
                .extension()
                .is_some_and(|extension| extension == "app")
        })
        .last()
        .unwrap_or(path);
    Application {
        id: bundle.to_string_lossy().into_owned(),
        name: bundle
            .file_stem()
            .map_or_else(|| bundle.to_string_lossy(), |stem| stem.to_string_lossy())
            .into_owned(),
        icon: bundle
            .extension()
            .is_some_and(|extension| extension == "app")
            .then(|| bundle_icon(bundle))
            .flatten(),
    }
}

struct Process {
    object: AudioObjectID,
    application: Application,
    playing: bool,
}

fn processes() -> Result<Vec<Process>, String> {
    let own = std::process::id() as i32;
    let process = |object| -> Result<Option<Process>, String> {
        let Some(pid) = read_if_present::<i32>(object, kAudioProcessPropertyPID, None)? else {
            return Ok(None);
        };
        let Some(path) = executable(pid).filter(|_| pid != own) else {
            return Ok(None);
        };
        let running = read_if_present::<u32>(object, kAudioProcessPropertyIsRunningOutput, None)?;
        Ok(Some(Process {
            object,
            application: application_of(&path),
            playing: running.is_some_and(|running| running != 0),
        }))
    };
    process_objects()?
        .into_iter()
        .filter_map(|object| process(object).transpose())
        .collect()
}

fn since_boot(host_time: u64) -> Duration {
    Duration::from_nanos(unsafe { AudioConvertHostTimeToNanos(host_time) })
}

pub fn clock() -> Duration {
    since_boot(unsafe { AudioGetCurrentHostTime() })
}

fn heard_at(time: &AudioTimeStamp) -> Option<Duration> {
    time.mFlags
        .contains(AudioTimeStampFlags::HostTimeValid)
        .then(|| since_boot(time.mHostTime))
}

pub fn unsupported() -> Option<&'static str> {
    let version = NSOperatingSystemVersion {
        majorVersion: 14,
        minorVersion: 2,
        patchVersion: 0,
    };
    (!NSProcessInfo::processInfo().isOperatingSystemAtLeastVersion(version)).then_some("macos")
}

pub fn applications() -> Result<Vec<Application>, String> {
    let playing: BTreeMap<String, Application> = processes()?
        .into_iter()
        .filter(|process| process.playing)
        .map(|process| (process.application.id.clone(), process.application))
        .collect();
    Ok(playing.into_values().collect())
}

fn numbers(objects: &[AudioObjectID]) -> Retained<NSArray<NSNumber>> {
    NSArray::from_retained_slice(
        &objects
            .iter()
            .map(|object| NSNumber::new_u32(*object))
            .collect::<Vec<_>>(),
    )
}

fn key(name: &CStr) -> Retained<NSString> {
    NSString::from_str(&name.to_string_lossy())
}

fn dictionary(
    entries: Vec<(&CStr, Retained<AnyObject>)>,
) -> Retained<NSDictionary<NSString, AnyObject>> {
    let keys: Vec<Retained<NSString>> = entries.iter().map(|(name, _)| key(name)).collect();
    let values: Vec<Retained<AnyObject>> = entries.into_iter().map(|(_, value)| value).collect();
    NSDictionary::from_retained_objects(&keys.iter().map(|key| &**key).collect::<Vec<_>>(), &values)
}

fn object<T: objc2::Message>(value: Retained<T>) -> Retained<AnyObject> {
    unsafe { Retained::cast_unchecked(value) }
}

fn output_device_uid() -> Result<Retained<NSString>, String> {
    let device: AudioObjectID = read(
        kAudioObjectSystemObject as AudioObjectID,
        kAudioHardwarePropertyDefaultOutputDevice,
        None,
    )?;
    let uid: *mut NSString = read(device, kAudioDevicePropertyDeviceUID, None)?;
    unsafe { Retained::from_raw(uid) }.ok_or_else(|| "The output device has no identifier.".into())
}

type IoBlock = RcBlock<
    dyn Fn(
        NonNull<AudioTimeStamp>,
        NonNull<AudioBufferList>,
        NonNull<AudioTimeStamp>,
        NonNull<AudioBufferList>,
        NonNull<AudioTimeStamp>,
    ),
>;

type ListenerBlock = RcBlock<dyn Fn(u32, NonNull<AudioObjectPropertyAddress>)>;

fn application_processes(id: &str) -> Result<Vec<AudioObjectID>, String> {
    Ok(processes()?
        .into_iter()
        .filter(|process| process.application.id == id)
        .map(|process| process.object)
        .collect())
}

fn tap_description(
    target: &Target,
) -> Result<(Retained<CATapDescription>, Vec<AudioObjectID>), String> {
    let (description, included) = match target {
        Target::System => {
            let own = std::process::id() as i32;
            let movo: AudioObjectID = read(
                kAudioObjectSystemObject as AudioObjectID,
                kAudioHardwarePropertyTranslatePIDToProcessObject,
                Some(&own),
            )?;
            let excluded: Vec<AudioObjectID> = (movo != 0).then_some(movo).into_iter().collect();
            let description = unsafe {
                CATapDescription::initStereoGlobalTapButExcludeProcesses(
                    CATapDescription::alloc(),
                    &numbers(&excluded),
                )
            };
            (description, Vec::new())
        }
        Target::Application(id) => {
            let included = application_processes(id)?;
            if included.is_empty() {
                return Err(format!("{id} is no longer running."));
            }
            let description = unsafe {
                CATapDescription::initStereoMixdownOfProcesses(
                    CATapDescription::alloc(),
                    &numbers(&included),
                )
            };
            (description, included)
        }
    };
    unsafe {
        description.setPrivate(true);
        description.setMuteBehavior(CATapMuteBehavior::Unmuted);
    }
    Ok((description, included))
}

struct ProcessTap(AudioObjectID);

impl ProcessTap {
    fn create(description: &CATapDescription) -> Result<Self, String> {
        let mut id = 0;
        checked(
            unsafe { AudioHardwareCreateProcessTap(Some(description), &mut id) },
            "create the audio tap",
        )?;
        Ok(Self(id))
    }
}

impl Drop for ProcessTap {
    fn drop(&mut self) {
        unsafe { AudioHardwareDestroyProcessTap(self.0) };
    }
}

struct Tap {
    _process: ProcessTap,
    included: Vec<AudioObjectID>,
    uid: Retained<NSString>,
    rate: u32,
    buffers: usize,
}

fn create_tap(target: &Target) -> Result<Tap, String> {
    let (description, included) = tap_description(target)?;
    let process = ProcessTap::create(&description)?;
    let stream: AudioStreamBasicDescription = read(process.0, kAudioTapPropertyFormat, None)?;
    if stream.mFormatID != kAudioFormatLinearPCM
        || stream.mFormatFlags & kAudioFormatFlagIsFloat == 0
        || stream.mBitsPerChannel != 32
    {
        return Err("The audio tap does not deliver 32-bit float samples.".into());
    }
    Ok(Tap {
        _process: process,
        included,
        uid: unsafe { description.UUID() }.UUIDString(),
        rate: stream.mSampleRate.round() as u32,
        buffers: if stream.mFormatFlags & kAudioFormatFlagIsNonInterleaved == 0 {
            1
        } else {
            stream.mChannelsPerFrame as usize
        },
    })
}

fn buffers<'a>(list: NonNull<AudioBufferList>) -> &'a [AudioBuffer] {
    let list = list.as_ptr();
    unsafe {
        std::slice::from_raw_parts(
            (&raw const (*list).mBuffers).cast(),
            (*list).mNumberBuffers as usize,
        )
    }
}

fn last(buffers: &[AudioBuffer], count: usize) -> &[AudioBuffer] {
    &buffers[buffers.len().saturating_sub(count)..]
}

fn samples(buffer: &AudioBuffer) -> &[f32] {
    if buffer.mData.is_null() {
        return &[];
    }
    unsafe {
        std::slice::from_raw_parts(
            buffer.mData.cast(),
            buffer.mDataByteSize as usize / size_of::<f32>(),
        )
    }
}

fn channels(buffers: &[AudioBuffer]) -> usize {
    buffers
        .iter()
        .map(|buffer| buffer.mNumberChannels as usize)
        .sum()
}

fn interleave(buffers: &[AudioBuffer]) -> Vec<f32> {
    let frames = buffers
        .iter()
        .map(|buffer| {
            samples(buffer)
                .len()
                .checked_div(buffer.mNumberChannels as usize)
                .unwrap_or(0)
        })
        .min()
        .unwrap_or(0);
    let mut interleaved = Vec::with_capacity(frames * channels(buffers));
    for frame in 0..frames {
        for buffer in buffers {
            let channels = buffer.mNumberChannels as usize;
            interleaved.extend_from_slice(&samples(buffer)[frame * channels..][..channels]);
        }
    }
    interleaved
}

struct Device {
    id: AudioObjectID,
    procedure: AudioDeviceIOProcID,
    block: Option<IoBlock>,
    running: bool,
}

impl Drop for Device {
    fn drop(&mut self) {
        unsafe {
            if self.running {
                AudioDeviceStop(self.id, self.procedure);
            }
            if self.procedure.is_some() {
                AudioDeviceDestroyIOProcID(self.id, self.procedure);
            }
            if self.id != 0 {
                AudioHardwareDestroyAggregateDevice(self.id);
            }
        }
    }
}

fn open_device(tap: &Tap, sink: Sink, failed: Arc<AtomicBool>) -> Result<Device, String> {
    let output = output_device_uid()?;
    let settings = dictionary(vec![
        (
            kAudioAggregateDeviceNameKey,
            object(NSString::from_str("movo capture")),
        ),
        (
            kAudioAggregateDeviceUIDKey,
            object(NSUUID::new().UUIDString()),
        ),
        (
            kAudioAggregateDeviceMainSubDeviceKey,
            object(output.clone()),
        ),
        (
            kAudioAggregateDeviceIsPrivateKey,
            object(NSNumber::new_bool(true)),
        ),
        (
            kAudioAggregateDeviceIsStackedKey,
            object(NSNumber::new_bool(false)),
        ),
        (
            kAudioAggregateDeviceTapAutoStartKey,
            object(NSNumber::new_bool(true)),
        ),
        (
            kAudioAggregateDeviceSubDeviceListKey,
            object(NSArray::from_retained_slice(&[dictionary(vec![(
                kAudioSubDeviceUIDKey,
                object(output),
            )])])),
        ),
        (
            kAudioAggregateDeviceTapListKey,
            object(NSArray::from_retained_slice(&[dictionary(vec![
                (
                    kAudioSubTapDriftCompensationKey,
                    object(NSNumber::new_bool(true)),
                ),
                (kAudioSubTapUIDKey, object(tap.uid.clone())),
            ])])),
        ),
    ]);
    let settings: &CFDictionary = unsafe { &*Retained::as_ptr(&settings).cast::<CFDictionary>() };
    let mut device = Device {
        id: 0,
        procedure: None,
        block: None,
        running: false,
    };
    checked(
        unsafe { AudioHardwareCreateAggregateDevice(settings, NonNull::from(&mut device.id)) },
        "create the capture device",
    )?;
    let (rate, count) = (tap.rate, tap.buffers);
    let block = device.block.insert(RcBlock::new(
        move |_: NonNull<AudioTimeStamp>,
              input: NonNull<AudioBufferList>,
              time: NonNull<AudioTimeStamp>,
              _: NonNull<AudioBufferList>,
              _: NonNull<AudioTimeStamp>| {
            let tapped = last(buffers(input), count);
            let samples = interleave(tapped);
            if samples.is_empty() {
                return;
            }
            let format = Format {
                rate,
                channels: channels(tapped) as u16,
            };
            let pushed = match heard_at(unsafe { time.as_ref() }) {
                Some(start) => sink.push_at(start, format, samples),
                None => sink.push_arrived(format, samples),
            };
            if pushed.is_err() {
                failed.store(true, Ordering::Relaxed);
            }
        },
    ));
    checked(
        unsafe {
            AudioDeviceCreateIOProcIDWithBlock(
                NonNull::from(&mut device.procedure),
                device.id,
                None,
                RcBlock::as_ptr(block),
            )
        },
        "read the capture device",
    )?;
    checked(
        unsafe { AudioDeviceStart(device.id, device.procedure) },
        "start the capture device",
    )?;
    device.running = true;
    Ok(device)
}

enum Event {
    OutputChanged,
    Stop,
}

struct OutputListener {
    block: ListenerBlock,
}

impl OutputListener {
    fn register(events: Sender<Event>) -> Result<Self, String> {
        let listener = Self {
            block: RcBlock::new(move |_: u32, _: NonNull<AudioObjectPropertyAddress>| {
                let _ = events.send(Event::OutputChanged);
            }),
        };
        checked(
            unsafe {
                AudioObjectAddPropertyListenerBlock(
                    kAudioObjectSystemObject as AudioObjectID,
                    NonNull::from(&address(kAudioHardwarePropertyDefaultOutputDevice)),
                    None,
                    RcBlock::as_ptr(&listener.block),
                )
            },
            "follow the output device",
        )?;
        Ok(listener)
    }
}

impl Drop for OutputListener {
    fn drop(&mut self) {
        unsafe {
            AudioObjectRemovePropertyListenerBlock(
                kAudioObjectSystemObject as AudioObjectID,
                NonNull::from(&address(kAudioHardwarePropertyDefaultOutputDevice)),
                None,
                RcBlock::as_ptr(&self.block),
            );
        }
    }
}

struct Session {
    _device: Device,
    tap: Tap,
}

impl Session {
    fn open(tap: Tap, sink: &Sink, failed: &Arc<AtomicBool>) -> Result<Self, String> {
        Ok(Self {
            _device: open_device(&tap, sink.clone(), failed.clone())?,
            tap,
        })
    }
}

struct Capture {
    target: Target,
    sink: Sink,
    failed: Arc<AtomicBool>,
    session: Option<Session>,
    _listener: OutputListener,
}

impl Capture {
    fn open(
        target: Target,
        sink: Sink,
        failed: Arc<AtomicBool>,
        events: Sender<Event>,
    ) -> Result<Self, String> {
        let tap = create_tap(&target)?;
        let listener = OutputListener::register(events)?;
        let session = Session::open(tap, &sink, &failed)?;
        Ok(Self {
            target,
            sink,
            failed,
            session: Some(session),
            _listener: listener,
        })
    }

    fn reopen(&mut self) -> Result<(), String> {
        self.session = None;
        let tap = create_tap(&self.target)?;
        self.sink.interrupted()?;
        self.session = Some(Session::open(tap, &self.sink, &self.failed)?);
        Ok(())
    }

    fn gained_processes(&self) -> Result<bool, String> {
        let (Target::Application(id), Some(session)) = (&self.target, &self.session) else {
            return Ok(false);
        };
        Ok(application_processes(id)?
            .iter()
            .any(|process| !session.tap.included.contains(process)))
    }

    fn follow(&mut self, events: &Receiver<Event>) -> Result<(), String> {
        loop {
            match events.recv_timeout(PROCESS_CHECK) {
                Ok(Event::OutputChanged) => self.reopen()?,
                Ok(Event::Stop) | Err(RecvTimeoutError::Disconnected) => return Ok(()),
                Err(RecvTimeoutError::Timeout) => {
                    if self.gained_processes()? {
                        self.reopen()?;
                    }
                }
            }
        }
    }
}

struct TapStream {
    events: Sender<Event>,
    failed: Arc<AtomicBool>,
    thread: JoinHandle<Result<(), String>>,
}

impl Stream for TapStream {
    fn stop(self: Box<Self>) -> Result<(), String> {
        let _ = self.events.send(Event::Stop);
        self.thread
            .join()
            .map_err(|_| "The audio capture thread panicked.".to_string())??;
        if self.failed.load(Ordering::Relaxed) {
            return Err("The audio encoder stopped.".into());
        }
        Ok(())
    }

    fn ended(&self) -> bool {
        self.failed.load(Ordering::Relaxed) || self.thread.is_finished()
    }
}

pub fn start(target: Target, sink: Sink) -> Result<Box<dyn Stream>, CaptureError> {
    let failed = Arc::new(AtomicBool::new(false));
    let flag = failed.clone();
    let (ready, started) = mpsc::channel();
    let (events, received) = mpsc::channel();
    let listened = events.clone();
    let thread = thread::spawn(move || match Capture::open(target, sink, flag, listened) {
        Ok(mut capture) => {
            let _ = ready.send(Ok(()));
            capture.follow(&received)
        }
        Err(error) => {
            let _ = ready.send(Err(error));
            Ok(())
        }
    });
    started
        .recv()
        .map_err(|_| "The audio capture thread stopped.".to_string())??;
    Ok(Box::new(TapStream {
        events,
        failed,
        thread,
    }))
}

pub fn request_microphone() -> Result<(), CaptureError> {
    Ok(())
}

pub fn microphones() -> Result<Vec<Microphone>, String> {
    Ok(Vec::new())
}

pub fn start_microphone(_: Option<&str>, _: Sink) -> Result<Box<dyn Stream>, CaptureError> {
    Err(CaptureError::MicrophoneMissing)
}

#[cfg(test)]
#[path = "../../../tests/unit/desktop/capture/macos.rs"]
mod tests;
