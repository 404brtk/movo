#[path = "macos/audio.rs"]
mod audio;

use super::{
    Application, CaptureError, Stream, Target, icons, microphone::Device as Microphone, sink::Sink,
};
pub use audio::clock;
use audio::{
    Callbacks, Endpoint, Event, Input, Listener, SYSTEM, checked, last, read, read_if_present,
    read_list, read_text, translate,
};
use objc2::{AnyThread, rc::Retained, runtime::AnyObject};
use objc2_core_audio::{
    AudioHardwareCreateAggregateDevice, AudioHardwareCreateProcessTap,
    AudioHardwareDestroyAggregateDevice, AudioHardwareDestroyProcessTap, AudioObjectID,
    CATapDescription, CATapMuteBehavior, kAudioAggregateDeviceIsPrivateKey,
    kAudioAggregateDeviceIsStackedKey, kAudioAggregateDeviceMainSubDeviceKey,
    kAudioAggregateDeviceNameKey, kAudioAggregateDeviceSubDeviceListKey,
    kAudioAggregateDeviceTapAutoStartKey, kAudioAggregateDeviceTapListKey,
    kAudioAggregateDeviceUIDKey, kAudioDevicePropertyDeviceUID,
    kAudioHardwarePropertyDefaultOutputDevice, kAudioHardwarePropertyProcessObjectList,
    kAudioHardwarePropertyTranslatePIDToProcessObject, kAudioProcessPropertyIsRunningOutput,
    kAudioProcessPropertyPID, kAudioSubDeviceUIDKey, kAudioSubTapDriftCompensationKey,
    kAudioSubTapUIDKey, kAudioTapPropertyFormat,
};
use objc2_core_audio_types::{
    AudioStreamBasicDescription, kAudioFormatFlagIsFloat, kAudioFormatFlagIsNonInterleaved,
    kAudioFormatLinearPCM,
};
use objc2_core_foundation::CFDictionary;
use objc2_foundation::{
    NSArray, NSBundle, NSDictionary, NSNumber, NSOperatingSystemVersion, NSProcessInfo, NSString,
    NSUUID, ns_string,
};
use std::{
    collections::BTreeMap,
    ffi::CStr,
    path::{Path, PathBuf},
    ptr::NonNull,
    sync::mpsc::{Receiver, RecvTimeoutError},
    time::Duration,
};

pub const SYSTEM_CAPTURE_HEARS_MOVO: bool = true;
const CHECK_INTERVAL: Duration = Duration::from_secs(1);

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
        let Some(pid) = read_if_present::<i32>(object, kAudioProcessPropertyPID)? else {
            return Ok(None);
        };
        let Some(path) = executable(pid).filter(|_| pid != own) else {
            return Ok(None);
        };
        let running = read_if_present::<u32>(object, kAudioProcessPropertyIsRunningOutput)?;
        Ok(Some(Process {
            object,
            application: application_of(&path),
            playing: running.is_some_and(|running| running != 0),
        }))
    };
    read_list(SYSTEM, kAudioHardwarePropertyProcessObjectList)?
        .into_iter()
        .filter_map(|object| process(object).transpose())
        .collect()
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
            let movo = translate(
                kAudioHardwarePropertyTranslatePIDToProcessObject,
                &(std::process::id() as i32),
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
    let stream: AudioStreamBasicDescription = read(process.0, kAudioTapPropertyFormat)?;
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

struct Aggregate(AudioObjectID);

impl Aggregate {
    fn create(output: Retained<NSString>, tap: Retained<NSString>) -> Result<Self, String> {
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
                    (kAudioSubTapUIDKey, object(tap)),
                ])])),
            ),
        ]);
        let settings: &CFDictionary =
            unsafe { &*Retained::as_ptr(&settings).cast::<CFDictionary>() };
        let mut id = 0;
        checked(
            unsafe { AudioHardwareCreateAggregateDevice(settings, NonNull::from(&mut id)) },
            "create the capture device",
        )?;
        Ok(Self(id))
    }
}

impl Drop for Aggregate {
    fn drop(&mut self) {
        unsafe { AudioHardwareDestroyAggregateDevice(self.0) };
    }
}

fn default_output() -> Result<Option<Endpoint>, String> {
    Endpoint::of(read(SYSTEM, kAudioHardwarePropertyDefaultOutputDevice)?)
}

struct Session {
    _input: Input,
    _aggregate: Aggregate,
    tap: Tap,
    output: Endpoint,
    _listeners: Vec<Listener>,
}

impl Session {
    fn open(target: &Target, callbacks: &Callbacks) -> Result<Self, String> {
        let output = default_output()?.ok_or("There is no output device.")?;
        let listeners = output.listen(kAudioHardwarePropertyDefaultOutputDevice, callbacks)?;
        let uid = read_text(output.device, kAudioDevicePropertyDeviceUID)?
            .ok_or("The output device has no identifier.")?;
        let tap = create_tap(target)?;
        let aggregate = Aggregate::create(uid, tap.uid.clone())?;
        let count = tap.buffers;
        let input = Input::start(
            aggregate.0,
            tap.rate,
            move |buffers| last(buffers, count),
            callbacks,
        )?;
        Ok(Self {
            _input: input,
            _aggregate: aggregate,
            tap,
            output,
            _listeners: listeners,
        })
    }

    fn outdated(&self, target: &Target) -> Result<bool, String> {
        let output_changed = default_output()?.is_some_and(|output| output != self.output);
        Ok(output_changed || self.gained_processes(target)?)
    }

    fn gained_processes(&self, target: &Target) -> Result<bool, String> {
        let Target::Application(id) = target else {
            return Ok(false);
        };
        Ok(application_processes(id)?
            .iter()
            .any(|process| !self.tap.included.contains(process)))
    }
}

struct Capture {
    target: Target,
    callbacks: Callbacks,
    session: Session,
}

impl Capture {
    fn open(target: Target, callbacks: Callbacks) -> Result<Self, CaptureError> {
        Ok(Self {
            session: Session::open(&target, &callbacks)?,
            target,
            callbacks,
        })
    }

    fn follow(mut self, events: &Receiver<Event>) -> Result<(), String> {
        loop {
            match events.recv_timeout(CHECK_INTERVAL) {
                Ok(Event::Changed) | Err(RecvTimeoutError::Timeout) => {}
                Ok(Event::Stop) | Err(RecvTimeoutError::Disconnected) => return Ok(()),
            }
            if self.session.outdated(&self.target)? {
                drop(self.session);
                self.callbacks.sink.interrupted()?;
                self.session = Session::open(&self.target, &self.callbacks)?;
            }
        }
    }
}

pub fn start(target: Target, sink: Sink) -> Result<Box<dyn Stream>, CaptureError> {
    audio::run(
        sink,
        |callbacks| Capture::open(target, callbacks),
        Capture::follow,
    )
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
