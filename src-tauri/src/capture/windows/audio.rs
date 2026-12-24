use super::samples_from_le_bytes;
use crate::capture::{CaptureError, microphone::Device, sink::Format};
use std::{
    mem::ManuallyDrop,
    ptr,
    sync::{
        Arc,
        atomic::{AtomicBool, Ordering},
        mpsc,
    },
    time::Duration,
};
use windows::{
    Win32::{
        Devices::FunctionDiscovery::PKEY_Device_FriendlyName,
        Foundation::{
            E_ACCESSDENIED, E_POINTER, ERROR_NOT_FOUND, HANDLE, PROPERTYKEY, WAIT_OBJECT_0,
            WAIT_TIMEOUT,
        },
        Media::{
            Audio::{
                AUDCLNT_BUFFERFLAGS_DATA_DISCONTINUITY, AUDCLNT_BUFFERFLAGS_SILENT,
                AUDCLNT_BUFFERFLAGS_TIMESTAMP_ERROR, AUDCLNT_E_DEVICE_INVALIDATED,
                AUDCLNT_SHAREMODE_SHARED, AUDCLNT_STREAMFLAGS_AUTOCONVERTPCM,
                AUDCLNT_STREAMFLAGS_EVENTCALLBACK, AUDCLNT_STREAMFLAGS_LOOPBACK,
                AUDCLNT_STREAMFLAGS_SRC_DEFAULT_QUALITY, AUDIOCLIENT_ACTIVATION_PARAMS,
                AUDIOCLIENT_ACTIVATION_PARAMS_0, AUDIOCLIENT_ACTIVATION_TYPE_PROCESS_LOOPBACK,
                AUDIOCLIENT_PROCESS_LOOPBACK_PARAMS, ActivateAudioInterfaceAsync,
                AudioSessionStateActive, DEVICE_STATE, DEVICE_STATE_ACTIVE, EDataFlow, ERole,
                IActivateAudioInterfaceAsyncOperation, IActivateAudioInterfaceCompletionHandler,
                IActivateAudioInterfaceCompletionHandler_Impl, IAudioCaptureClient, IAudioClient,
                IAudioSessionControl2, IAudioSessionManager2, IMMDevice, IMMDeviceEnumerator,
                IMMNotificationClient, IMMNotificationClient_Impl, MMDeviceEnumerator,
                PROCESS_LOOPBACK_MODE, PROCESS_LOOPBACK_MODE_EXCLUDE_TARGET_PROCESS_TREE,
                PROCESS_LOOPBACK_MODE_INCLUDE_TARGET_PROCESS_TREE,
                VIRTUAL_AUDIO_DEVICE_PROCESS_LOOPBACK, WAVEFORMATEX, eCapture, eConsole, eRender,
            },
            Multimedia::WAVE_FORMAT_IEEE_FLOAT,
        },
        System::{
            Com::{
                BLOB, CLSCTX_ALL, CoCreateInstance, CoTaskMemFree, STGM_READ,
                StructuredStorage::{
                    PROPVARIANT, PROPVARIANT_0, PROPVARIANT_0_0, PROPVARIANT_0_0_0,
                },
            },
            Threading::{CreateEventW, WaitForSingleObject},
            Variant::VT_BLOB,
        },
    },
    core::{ComObject, Error, HRESULT, HSTRING, Interface, Owned, PCWSTR, Ref, Result, implement},
};

const ACTIVATION_TIMEOUT: Duration = Duration::from_secs(10);
const BUFFER_100NS: i64 = 20_000_000;
const WAIT_MS: u32 = 100;
const MISSING: HRESULT = ERROR_NOT_FOUND.to_hresult();

fn device_enumerator() -> Result<IMMDeviceEnumerator> {
    unsafe { CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL) }
}

fn active_devices(flow: EDataFlow) -> Result<Vec<IMMDevice>> {
    let devices = unsafe { device_enumerator()?.EnumAudioEndpoints(flow, DEVICE_STATE_ACTIVE)? };
    (0..unsafe { devices.GetCount()? })
        .map(|index| unsafe { devices.Item(index) })
        .collect()
}

pub(super) fn microphones() -> Result<Vec<Device>> {
    active_devices(eCapture)?
        .into_iter()
        .map(|device| {
            let properties = unsafe { device.OpenPropertyStore(STGM_READ)? };
            let name = unsafe { properties.GetValue(&PKEY_Device_FriendlyName)? };
            Ok(Device {
                id: device_id(&device)?,
                name: name.to_string(),
            })
        })
        .collect()
}

fn device_id(device: &IMMDevice) -> Result<String> {
    let id = unsafe { device.GetId()? };
    let text = unsafe { id.to_string() };
    unsafe { CoTaskMemFree(Some(id.as_ptr().cast())) };
    Ok(text?)
}

#[implement(IMMNotificationClient)]
struct DefaultMicrophoneWatch {
    replaced: Arc<AtomicBool>,
}

impl IMMNotificationClient_Impl for DefaultMicrophoneWatch_Impl {
    fn OnDefaultDeviceChanged(&self, flow: EDataFlow, role: ERole, _: &PCWSTR) -> Result<()> {
        if flow == eCapture && role == eConsole {
            self.replaced.store(true, Ordering::Relaxed);
        }
        Ok(())
    }

    fn OnDeviceStateChanged(&self, _: &PCWSTR, _: DEVICE_STATE) -> Result<()> {
        Ok(())
    }

    fn OnDeviceAdded(&self, _: &PCWSTR) -> Result<()> {
        Ok(())
    }

    fn OnDeviceRemoved(&self, _: &PCWSTR) -> Result<()> {
        Ok(())
    }

    fn OnPropertyValueChanged(&self, _: &PCWSTR, _: &PROPERTYKEY) -> Result<()> {
        Ok(())
    }
}

struct DefaultMicrophone {
    enumerator: IMMDeviceEnumerator,
    watch: IMMNotificationClient,
    replaced: Arc<AtomicBool>,
}

impl DefaultMicrophone {
    fn follow() -> Result<Self> {
        let enumerator = device_enumerator()?;
        let replaced = Arc::new(AtomicBool::new(false));
        let watch = DefaultMicrophoneWatch {
            replaced: replaced.clone(),
        }
        .into();
        unsafe { enumerator.RegisterEndpointNotificationCallback(&watch)? };
        Ok(Self {
            enumerator,
            watch,
            replaced,
        })
    }
}

impl Drop for DefaultMicrophone {
    fn drop(&mut self) {
        if let Err(error) = unsafe {
            self.enumerator
                .UnregisterEndpointNotificationCallback(&self.watch)
        } {
            eprintln!("Could not stop following the default microphone: {error}");
        }
    }
}

pub(super) fn playing_processes() -> Result<Vec<u32>> {
    let mut playing = Vec::new();
    for device in active_devices(eRender)? {
        let manager: IAudioSessionManager2 = unsafe { device.Activate(CLSCTX_ALL, None)? };
        let sessions = unsafe { manager.GetSessionEnumerator()? };
        for index in 0..unsafe { sessions.GetCount()? } {
            let session: IAudioSessionControl2 = unsafe { sessions.GetSession(index)? }.cast()?;
            if unsafe { session.GetState()? } == AudioSessionStateActive
                && let Ok(id) = unsafe { session.GetProcessId() }
                && id != 0
            {
                playing.push(id);
            }
        }
    }
    Ok(playing)
}

#[implement(IActivateAudioInterfaceCompletionHandler)]
struct Activation {
    completed: mpsc::Sender<()>,
    properties: ManuallyDrop<PROPVARIANT>,
    _params: Box<AUDIOCLIENT_ACTIVATION_PARAMS>,
}

impl IActivateAudioInterfaceCompletionHandler_Impl for Activation_Impl {
    fn ActivateCompleted(&self, _: Ref<IActivateAudioInterfaceAsyncOperation>) -> Result<()> {
        let _ = self.completed.send(());
        Ok(())
    }
}

pub(super) enum Source {
    System,
    Application(u32),
    Microphone(Option<String>),
}

impl Source {
    pub(super) fn activate(&self) -> Result<IAudioClient> {
        match self {
            Self::System => activate_loopback(
                std::process::id(),
                PROCESS_LOOPBACK_MODE_EXCLUDE_TARGET_PROCESS_TREE,
            ),
            Self::Application(id) => {
                activate_loopback(*id, PROCESS_LOOPBACK_MODE_INCLUDE_TARGET_PROCESS_TREE)
            }
            Self::Microphone(id) => activate_microphone(id.as_deref()),
        }
    }

    fn format(&self) -> Format {
        Format {
            rate: 48_000,
            channels: match self {
                Self::System | Self::Application(_) => 2,
                Self::Microphone(_) => 1,
            },
        }
    }

    pub(super) fn failure(&self, error: &Error) -> CaptureError {
        match (self, error.code()) {
            (Self::Microphone(_), E_ACCESSDENIED) => CaptureError::MicrophoneDenied,
            (Self::Microphone(_), MISSING | AUDCLNT_E_DEVICE_INVALIDATED) => {
                CaptureError::MicrophoneMissing
            }
            _ => CaptureError::Failed(error.to_string()),
        }
    }
}

fn activate_microphone(id: Option<&str>) -> Result<IAudioClient> {
    let enumerator = device_enumerator()?;
    let device = match id {
        Some(id) => unsafe { enumerator.GetDevice(&HSTRING::from(id))? },
        None => unsafe { enumerator.GetDefaultAudioEndpoint(eCapture, eConsole)? },
    };
    if unsafe { device.GetState()? } != DEVICE_STATE_ACTIVE {
        return Err(MISSING.into());
    }
    unsafe { device.Activate(CLSCTX_ALL, None) }
}

fn activate_loopback(process: u32, mode: PROCESS_LOOPBACK_MODE) -> Result<IAudioClient> {
    let mut params = Box::new(AUDIOCLIENT_ACTIVATION_PARAMS {
        ActivationType: AUDIOCLIENT_ACTIVATION_TYPE_PROCESS_LOOPBACK,
        Anonymous: AUDIOCLIENT_ACTIVATION_PARAMS_0 {
            ProcessLoopbackParams: AUDIOCLIENT_PROCESS_LOOPBACK_PARAMS {
                TargetProcessId: process,
                ProcessLoopbackMode: mode,
            },
        },
    });
    let properties = ManuallyDrop::new(PROPVARIANT {
        Anonymous: PROPVARIANT_0 {
            Anonymous: ManuallyDrop::new(PROPVARIANT_0_0 {
                vt: VT_BLOB,
                Anonymous: PROPVARIANT_0_0_0 {
                    blob: BLOB {
                        cbSize: size_of_val(params.as_ref()) as u32,
                        pBlobData: ptr::from_mut(params.as_mut()).cast(),
                    },
                },
                ..Default::default()
            }),
        },
    });
    let (sender, receiver) = mpsc::channel();
    let activation = ComObject::new(Activation {
        completed: sender,
        properties,
        _params: params,
    });
    let handler = activation.to_interface::<IActivateAudioInterfaceCompletionHandler>();
    let operation = unsafe {
        ActivateAudioInterfaceAsync(
            VIRTUAL_AUDIO_DEVICE_PROCESS_LOOPBACK,
            &IAudioClient::IID,
            Some(&*activation.get().properties),
            &handler,
        )?
    };
    receiver.recv_timeout(ACTIVATION_TIMEOUT).map_err(|_| {
        Error::new(
            HRESULT::from_win32(WAIT_TIMEOUT.0),
            "Timed out activating Windows audio capture.",
        )
    })?;
    let mut status = HRESULT::default();
    let mut interface = None;
    unsafe { operation.GetActivateResult(&mut status, &mut interface)? };
    status.ok()?;
    interface.ok_or_else(|| Error::from(E_POINTER))?.cast()
}

pub(super) struct AudioStream {
    pub format: Format,
    pub pauses_in_silence: bool,
    default_microphone: Option<DefaultMicrophone>,
    capture: IAudioCaptureClient,
    client: IAudioClient,
    event: Owned<HANDLE>,
}

pub(super) struct Packet {
    pub samples: Vec<f32>,
    pub timestamp: Option<Duration>,
    pub follows_lost_sound: bool,
}

impl AudioStream {
    pub(super) fn open(source: &Source) -> Result<Self> {
        let default_microphone = matches!(source, Source::Microphone(None))
            .then(DefaultMicrophone::follow)
            .transpose()?;
        let client = source.activate()?;
        let format = source.format();
        let loopback = !matches!(source, Source::Microphone(_));
        let block = format.channels * size_of::<f32>() as u16;
        let wave_format = WAVEFORMATEX {
            wFormatTag: WAVE_FORMAT_IEEE_FLOAT as u16,
            nChannels: format.channels,
            nSamplesPerSec: format.rate,
            nAvgBytesPerSec: format.rate * u32::from(block),
            nBlockAlign: block,
            wBitsPerSample: size_of::<f32>() as u16 * 8,
            cbSize: 0,
        };
        let flags = if loopback {
            AUDCLNT_STREAMFLAGS_LOOPBACK
        } else {
            0
        } | AUDCLNT_STREAMFLAGS_EVENTCALLBACK
            | AUDCLNT_STREAMFLAGS_AUTOCONVERTPCM
            | AUDCLNT_STREAMFLAGS_SRC_DEFAULT_QUALITY;
        unsafe {
            client.Initialize(
                AUDCLNT_SHAREMODE_SHARED,
                flags,
                BUFFER_100NS,
                0,
                &wave_format,
                None,
            )?
        };
        let event = unsafe { Owned::new(CreateEventW(None, false, false, None)?) };
        unsafe { client.SetEventHandle(*event)? };
        let capture = unsafe { client.GetService()? };
        Ok(Self {
            format,
            pauses_in_silence: loopback,
            default_microphone,
            capture,
            client,
            event,
        })
    }

    pub(super) fn replaced(&self) -> bool {
        self.default_microphone
            .as_ref()
            .is_some_and(|microphone| microphone.replaced.load(Ordering::Relaxed))
    }

    pub(super) fn start(&self) -> Result<()> {
        unsafe { self.client.Start() }
    }

    pub(super) fn stop(&self) -> Result<()> {
        unsafe { self.client.Stop() }
    }

    pub(super) fn wait(&self) -> Result<()> {
        match unsafe { WaitForSingleObject(*self.event, WAIT_MS) } {
            WAIT_OBJECT_0 | WAIT_TIMEOUT => Ok(()),
            _ => Err(Error::from_thread()),
        }
    }

    pub(super) fn read(&self) -> Result<Option<Packet>> {
        let mut data = ptr::null_mut();
        let mut frames = 0;
        let mut flags = 0;
        let mut timestamp = 0;
        unsafe {
            self.capture.GetBuffer(
                &mut data,
                &mut frames,
                &mut flags,
                None,
                Some(&mut timestamp),
            )?
        };
        if frames == 0 {
            return Ok(None);
        }
        let packet = unsafe {
            Packet::copy_from_buffer(data, frames, self.format.channels, flags, timestamp)
        };
        unsafe { self.capture.ReleaseBuffer(frames)? };
        packet.map(Some)
    }
}

impl Packet {
    unsafe fn copy_from_buffer(
        data: *const u8,
        frames: u32,
        channels: u16,
        flags: u32,
        timestamp: u64,
    ) -> Result<Self> {
        let count = frames as usize * usize::from(channels);
        let samples = if flags & AUDCLNT_BUFFERFLAGS_SILENT.0 as u32 != 0 {
            vec![0.0; count]
        } else if data.is_null() {
            return Err(Error::from(E_POINTER));
        } else {
            let bytes = unsafe { std::slice::from_raw_parts(data, count * size_of::<f32>()) };
            samples_from_le_bytes(bytes)
        };
        Ok(Self {
            samples,
            timestamp: (flags & AUDCLNT_BUFFERFLAGS_TIMESTAMP_ERROR.0 as u32 == 0)
                .then(|| Duration::from_nanos(timestamp.saturating_mul(100))),
            follows_lost_sound: flags & AUDCLNT_BUFFERFLAGS_DATA_DISCONTINUITY.0 as u32 != 0,
        })
    }
}

#[cfg(test)]
#[path = "../../../../tests/unit/desktop/capture/windows/audio.rs"]
mod tests;
