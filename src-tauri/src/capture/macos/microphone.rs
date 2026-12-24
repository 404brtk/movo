use super::audio::{
    self, Callbacks, Endpoint, Event, Input, Listener, has_inputs, read_text, system_objects,
    translate,
};
use crate::capture::{CaptureError, Stream, microphone::Device, sink::Sink};
use block2::RcBlock;
use objc2::runtime::Bool;
use objc2_av_foundation::{AVAuthorizationStatus, AVCaptureDevice, AVMediaType, AVMediaTypeAudio};
use objc2_core_audio::{
    AudioObjectID, kAudioDevicePropertyDeviceUID, kAudioHardwarePropertyDefaultInputDevice,
    kAudioHardwarePropertyDevices, kAudioHardwarePropertyTranslateUIDToDevice,
    kAudioObjectPropertyName,
};
use objc2_foundation::NSString;
use std::sync::mpsc::{self, Receiver};

fn audio_media() -> &'static AVMediaType {
    unsafe { AVMediaTypeAudio }.expect("AVFoundation has an audio media type")
}

pub fn request_microphone() -> Result<(), CaptureError> {
    let (answer, answered) = mpsc::channel();
    let handler = RcBlock::new(move |granted: Bool| {
        let _ = answer.send(granted.as_bool());
    });
    unsafe {
        AVCaptureDevice::requestAccessForMediaType_completionHandler(audio_media(), &handler);
    }
    drop(handler);
    match answered.recv() {
        Ok(true) => Ok(()),
        Ok(false) => Err(CaptureError::MicrophoneDenied),
        Err(_) => Err("The microphone request was not answered."
            .to_string()
            .into()),
    }
}

fn allowed() -> bool {
    let status = unsafe { AVCaptureDevice::authorizationStatusForMediaType(audio_media()) };
    status == AVAuthorizationStatus::Authorized
}

fn microphone(device: AudioObjectID) -> Result<Option<Device>, String> {
    if !has_inputs(device)? {
        return Ok(None);
    }
    let id = read_text(device, kAudioDevicePropertyDeviceUID)?;
    let name = read_text(device, kAudioObjectPropertyName)?;
    Ok(id.zip(name).map(|(id, name)| Device {
        id: id.to_string(),
        name: name.to_string(),
    }))
}

pub fn microphones() -> Result<Vec<Device>, String> {
    system_objects(kAudioHardwarePropertyDevices)?
        .into_iter()
        .filter_map(|device| microphone(device).transpose())
        .collect()
}

fn find(id: Option<&str>) -> Result<Option<Endpoint>, String> {
    match id {
        Some(id) => Endpoint::of(translate(
            kAudioHardwarePropertyTranslateUIDToDevice,
            &&*NSString::from_str(id),
        )?),
        None => Endpoint::of_default(kAudioHardwarePropertyDefaultInputDevice),
    }
}

struct Session {
    id: Option<String>,
    microphone: Endpoint,
    _input: Input,
    _listeners: Vec<Listener>,
}

impl Session {
    fn open(id: Option<String>, callbacks: &Callbacks) -> Result<Self, CaptureError> {
        if !allowed() {
            return Err(CaptureError::MicrophoneDenied);
        }
        let microphone = find(id.as_deref())?.ok_or(CaptureError::MicrophoneMissing)?;
        Ok(Self {
            id,
            microphone,
            _listeners: microphone.listen(kAudioHardwarePropertyDefaultInputDevice, callbacks)?,
            _input: Input::start(
                microphone.device,
                microphone.rate,
                |buffers| buffers,
                callbacks,
            )?,
        })
    }

    fn follow(self, events: &Receiver<Event>) -> Result<(), String> {
        while find(self.id.as_deref())? == Some(self.microphone) {
            if !matches!(events.recv(), Ok(Event::Changed)) {
                break;
            }
        }
        Ok(())
    }
}

pub fn start_microphone(id: Option<&str>, sink: Sink) -> Result<Box<dyn Stream>, CaptureError> {
    let id = id.map(str::to_owned);
    audio::run(
        sink,
        |callbacks| Session::open(id, &callbacks),
        Session::follow,
    )
}
