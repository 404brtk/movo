use super::{FORMAT, samples_from_le_bytes};
use std::{mem::ManuallyDrop, ptr, sync::mpsc, time::Duration};
use windows::{
    Win32::{
        Foundation::{E_POINTER, HANDLE, WAIT_OBJECT_0, WAIT_TIMEOUT},
        Media::{
            Audio::{
                AUDCLNT_BUFFERFLAGS_SILENT, AUDCLNT_BUFFERFLAGS_TIMESTAMP_ERROR,
                AUDCLNT_SHAREMODE_SHARED, AUDCLNT_STREAMFLAGS_AUTOCONVERTPCM,
                AUDCLNT_STREAMFLAGS_EVENTCALLBACK, AUDCLNT_STREAMFLAGS_LOOPBACK,
                AUDCLNT_STREAMFLAGS_SRC_DEFAULT_QUALITY, AUDIOCLIENT_ACTIVATION_PARAMS,
                AUDIOCLIENT_ACTIVATION_PARAMS_0, AUDIOCLIENT_ACTIVATION_TYPE_PROCESS_LOOPBACK,
                AUDIOCLIENT_PROCESS_LOOPBACK_PARAMS, ActivateAudioInterfaceAsync,
                AudioSessionStateActive, DEVICE_STATE_ACTIVE,
                IActivateAudioInterfaceAsyncOperation, IActivateAudioInterfaceCompletionHandler,
                IActivateAudioInterfaceCompletionHandler_Impl, IAudioCaptureClient, IAudioClient,
                IAudioSessionControl2, IAudioSessionManager2, IMMDeviceEnumerator,
                MMDeviceEnumerator, PROCESS_LOOPBACK_MODE_EXCLUDE_TARGET_PROCESS_TREE,
                PROCESS_LOOPBACK_MODE_INCLUDE_TARGET_PROCESS_TREE,
                VIRTUAL_AUDIO_DEVICE_PROCESS_LOOPBACK, WAVEFORMATEX, eRender,
            },
            Multimedia::WAVE_FORMAT_IEEE_FLOAT,
        },
        System::{
            Com::{
                BLOB, CLSCTX_ALL, CoCreateInstance,
                StructuredStorage::{
                    PROPVARIANT, PROPVARIANT_0, PROPVARIANT_0_0, PROPVARIANT_0_0_0,
                },
            },
            Threading::{CreateEventW, WaitForSingleObject},
            Variant::VT_BLOB,
        },
    },
    core::{ComObject, Error, HRESULT, Interface, Owned, Ref, Result, implement},
};

const ACTIVATION_TIMEOUT: Duration = Duration::from_secs(10);
const BUFFER_100NS: i64 = 20_000_000;
const WAIT_MS: u32 = 100;

pub(super) fn playing_processes() -> Result<Vec<u32>> {
    let enumerator: IMMDeviceEnumerator =
        unsafe { CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)? };
    let devices = unsafe { enumerator.EnumAudioEndpoints(eRender, DEVICE_STATE_ACTIVE)? };
    let mut playing = Vec::new();
    for index in 0..unsafe { devices.GetCount()? } {
        let device = unsafe { devices.Item(index)? };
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
}

impl Source {
    pub(super) fn activate(&self) -> Result<IAudioClient> {
        let (process, mode) = match self {
            Self::System => (
                std::process::id(),
                PROCESS_LOOPBACK_MODE_EXCLUDE_TARGET_PROCESS_TREE,
            ),
            Self::Application(id) => (*id, PROCESS_LOOPBACK_MODE_INCLUDE_TARGET_PROCESS_TREE),
        };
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
}

pub(super) struct Loopback {
    capture: IAudioCaptureClient,
    client: IAudioClient,
    event: Owned<HANDLE>,
}

pub(super) struct Packet {
    pub samples: Vec<f32>,
    pub timestamp: Option<u64>,
}

impl Loopback {
    pub(super) fn open(source: Source) -> Result<Self> {
        let client = source.activate()?;
        let block = FORMAT.channels * size_of::<f32>() as u16;
        let format = WAVEFORMATEX {
            wFormatTag: WAVE_FORMAT_IEEE_FLOAT as u16,
            nChannels: FORMAT.channels,
            nSamplesPerSec: FORMAT.rate,
            nAvgBytesPerSec: FORMAT.rate * u32::from(block),
            nBlockAlign: block,
            wBitsPerSample: size_of::<f32>() as u16 * 8,
            cbSize: 0,
        };
        let flags = AUDCLNT_STREAMFLAGS_LOOPBACK
            | AUDCLNT_STREAMFLAGS_EVENTCALLBACK
            | AUDCLNT_STREAMFLAGS_AUTOCONVERTPCM
            | AUDCLNT_STREAMFLAGS_SRC_DEFAULT_QUALITY;
        unsafe {
            client.Initialize(
                AUDCLNT_SHAREMODE_SHARED,
                flags,
                BUFFER_100NS,
                0,
                &format,
                None,
            )?
        };
        let event = unsafe { Owned::new(CreateEventW(None, false, false, None)?) };
        unsafe { client.SetEventHandle(*event)? };
        let capture = unsafe { client.GetService()? };
        Ok(Self {
            capture,
            client,
            event,
        })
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
        let packet = unsafe { Packet::copy_from_buffer(data, frames, flags, timestamp) };
        unsafe { self.capture.ReleaseBuffer(frames)? };
        packet.map(Some)
    }
}

impl Packet {
    unsafe fn copy_from_buffer(
        data: *const u8,
        frames: u32,
        flags: u32,
        timestamp: u64,
    ) -> Result<Self> {
        let count = frames as usize * usize::from(FORMAT.channels);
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
                .then_some(timestamp),
        })
    }
}

#[cfg(test)]
#[path = "../../../../tests/unit/desktop/capture/windows/audio.rs"]
mod tests;
