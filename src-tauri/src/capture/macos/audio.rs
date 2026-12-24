use crate::capture::{
    CaptureError, Stream,
    sink::{Format, Sink},
};
use block2::RcBlock;
use objc2::rc::Retained;
use objc2_core_audio::{
    AudioConvertHostTimeToNanos, AudioDeviceCreateIOProcIDWithBlock, AudioDeviceDestroyIOProcID,
    AudioDeviceIOProcID, AudioDeviceStart, AudioDeviceStop, AudioGetCurrentHostTime,
    AudioObjectAddPropertyListenerBlock, AudioObjectGetPropertyData,
    AudioObjectGetPropertyDataSize, AudioObjectID, AudioObjectPropertyAddress,
    AudioObjectRemovePropertyListenerBlock, kAudioDevicePropertyDeviceIsAlive,
    kAudioDevicePropertyNominalSampleRate, kAudioDevicePropertyStreams,
    kAudioHardwareBadObjectError, kAudioObjectPropertyElementMain, kAudioObjectPropertyScopeGlobal,
    kAudioObjectPropertyScopeInput, kAudioObjectSystemObject,
};
use objc2_core_audio_types::{AudioBuffer, AudioBufferList, AudioTimeStamp, AudioTimeStampFlags};
use objc2_foundation::NSString;
use std::{
    ptr::NonNull,
    sync::{
        Arc,
        atomic::{AtomicBool, Ordering},
        mpsc::{self, Receiver, Sender},
    },
    thread::{self, JoinHandle},
    time::Duration,
};

pub(super) const SYSTEM: AudioObjectID = kAudioObjectSystemObject as AudioObjectID;
const OK: i32 = 0;

pub(super) fn checked(status: i32, action: &str) -> Result<(), String> {
    if status == OK {
        Ok(())
    } else {
        Err(format!("Could not {action} (status {status})."))
    }
}

fn found(status: i32, action: &str) -> Result<bool, String> {
    if status == kAudioHardwareBadObjectError {
        return Ok(false);
    }
    checked(status, action).map(|()| true)
}

fn address(selector: u32, scope: u32) -> AudioObjectPropertyAddress {
    AudioObjectPropertyAddress {
        mSelector: selector,
        mScope: scope,
        mElement: kAudioObjectPropertyElementMain,
    }
}

fn global(selector: u32) -> AudioObjectPropertyAddress {
    address(selector, kAudioObjectPropertyScopeGlobal)
}

fn query<T: Copy, Q>(
    object: AudioObjectID,
    selector: u32,
    qualifier: Option<&Q>,
) -> Result<Option<T>, String> {
    let mut value = std::mem::MaybeUninit::<T>::uninit();
    let mut size = size_of::<T>() as u32;
    let status = unsafe {
        AudioObjectGetPropertyData(
            object,
            NonNull::from(&global(selector)),
            qualifier.map_or(0, size_of_val) as u32,
            qualifier.map_or(std::ptr::null(), |value| std::ptr::from_ref(value).cast()),
            NonNull::from(&mut size),
            NonNull::new_unchecked(value.as_mut_ptr().cast()),
        )
    };
    if !found(status, "read an audio property")? {
        return Ok(None);
    }
    if size as usize != size_of::<T>() {
        return Err(format!(
            "An audio property returned {size} bytes instead of {}.",
            size_of::<T>()
        ));
    }
    Ok(Some(unsafe { value.assume_init() }))
}

fn existing<T>(value: Option<T>) -> Result<T, String> {
    value.ok_or_else(|| "The audio object no longer exists.".into())
}

pub(super) fn read_if_present<T: Copy>(
    object: AudioObjectID,
    selector: u32,
) -> Result<Option<T>, String> {
    query(object, selector, None::<&()>)
}

pub(super) fn read<T: Copy>(object: AudioObjectID, selector: u32) -> Result<T, String> {
    existing(read_if_present(object, selector)?)
}

pub(super) fn read_text(
    object: AudioObjectID,
    selector: u32,
) -> Result<Option<Retained<NSString>>, String> {
    let text = read_if_present::<*mut NSString>(object, selector)?;
    Ok(text.and_then(|text| unsafe { Retained::from_raw(text) }))
}

pub(super) fn translate<Q>(selector: u32, value: &Q) -> Result<AudioObjectID, String> {
    existing(query(SYSTEM, selector, Some(value))?)
}

fn list_size(object: AudioObjectID, property: &AudioObjectPropertyAddress) -> Result<u32, String> {
    let mut size = 0;
    let status = unsafe {
        AudioObjectGetPropertyDataSize(
            object,
            NonNull::from(property),
            0,
            std::ptr::null(),
            NonNull::from(&mut size),
        )
    };
    let present = found(status, "measure a list of audio objects")?;
    Ok(if present { size } else { 0 })
}

pub(super) fn system_objects(selector: u32) -> Result<Vec<AudioObjectID>, String> {
    let property = global(selector);
    let mut size = list_size(SYSTEM, &property)?;
    let mut objects = vec![0; size as usize / size_of::<AudioObjectID>()];
    if objects.is_empty() {
        return Ok(objects);
    }
    checked(
        unsafe {
            AudioObjectGetPropertyData(
                SYSTEM,
                NonNull::from(&property),
                0,
                std::ptr::null(),
                NonNull::from(&mut size),
                NonNull::new_unchecked(objects.as_mut_ptr().cast()),
            )
        },
        "list audio objects",
    )?;
    objects.truncate(size as usize / size_of::<AudioObjectID>());
    Ok(objects)
}

pub(super) fn has_inputs(device: AudioObjectID) -> Result<bool, String> {
    let streams = address(kAudioDevicePropertyStreams, kAudioObjectPropertyScopeInput);
    Ok(list_size(device, &streams)? > 0)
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

fn buffers<'a>(list: NonNull<AudioBufferList>) -> &'a [AudioBuffer] {
    let list = list.as_ptr();
    unsafe {
        std::slice::from_raw_parts(
            (&raw const (*list).mBuffers).cast(),
            (*list).mNumberBuffers as usize,
        )
    }
}

pub(super) fn last(buffers: &[AudioBuffer], count: usize) -> &[AudioBuffer] {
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

#[derive(Clone)]
pub(super) struct Callbacks {
    pub sink: Sink,
    failed: Arc<AtomicBool>,
    events: Sender<Event>,
}

type InputBlock = RcBlock<
    dyn Fn(
        NonNull<AudioTimeStamp>,
        NonNull<AudioBufferList>,
        NonNull<AudioTimeStamp>,
        NonNull<AudioBufferList>,
        NonNull<AudioTimeStamp>,
    ),
>;

impl Callbacks {
    fn input(
        self,
        rate: u32,
        select: impl Fn(&[AudioBuffer]) -> &[AudioBuffer] + 'static,
    ) -> InputBlock {
        RcBlock::new(
            move |_: NonNull<AudioTimeStamp>,
                  input: NonNull<AudioBufferList>,
                  time: NonNull<AudioTimeStamp>,
                  _: NonNull<AudioBufferList>,
                  _: NonNull<AudioTimeStamp>| {
                let selected = select(buffers(input));
                let samples = interleave(selected);
                if samples.is_empty() {
                    return;
                }
                let format = Format {
                    rate,
                    channels: channels(selected) as u16,
                };
                let pushed = match heard_at(unsafe { time.as_ref() }) {
                    Some(start) => self.sink.push_at(start, format, samples),
                    None => self.sink.push_arrived(format, samples),
                };
                if pushed.is_err() {
                    self.failed.store(true, Ordering::Relaxed);
                }
            },
        )
    }
}

pub(super) struct Input {
    device: AudioObjectID,
    procedure: AudioDeviceIOProcID,
}

impl Input {
    pub(super) fn start(
        device: AudioObjectID,
        rate: u32,
        select: impl Fn(&[AudioBuffer]) -> &[AudioBuffer] + 'static,
        callbacks: &Callbacks,
    ) -> Result<Self, String> {
        let block = callbacks.clone().input(rate, select);
        let mut input = Self {
            device,
            procedure: None,
        };
        checked(
            unsafe {
                AudioDeviceCreateIOProcIDWithBlock(
                    NonNull::from(&mut input.procedure),
                    device,
                    None,
                    RcBlock::as_ptr(&block),
                )
            },
            "read the audio device",
        )?;
        checked(
            unsafe { AudioDeviceStart(device, input.procedure) },
            "start the audio device",
        )?;
        Ok(input)
    }
}

impl Drop for Input {
    fn drop(&mut self) {
        if self.procedure.is_some() {
            unsafe {
                AudioDeviceStop(self.device, self.procedure);
                AudioDeviceDestroyIOProcID(self.device, self.procedure);
            }
        }
    }
}

pub(super) enum Event {
    Changed,
    Stop,
}

pub(super) struct Listener {
    object: AudioObjectID,
    selector: u32,
    block: RcBlock<dyn Fn(u32, NonNull<AudioObjectPropertyAddress>)>,
}

impl Listener {
    pub(super) fn register(
        object: AudioObjectID,
        selector: u32,
        callbacks: &Callbacks,
    ) -> Result<Self, String> {
        let events = callbacks.events.clone();
        let block = RcBlock::new(move |_: u32, _: NonNull<AudioObjectPropertyAddress>| {
            let _ = events.send(Event::Changed);
        });
        checked(
            unsafe {
                AudioObjectAddPropertyListenerBlock(
                    object,
                    NonNull::from(&global(selector)),
                    None,
                    RcBlock::as_ptr(&block),
                )
            },
            "follow the audio device",
        )?;
        Ok(Self {
            object,
            selector,
            block,
        })
    }
}

impl Drop for Listener {
    fn drop(&mut self) {
        unsafe {
            AudioObjectRemovePropertyListenerBlock(
                self.object,
                NonNull::from(&global(self.selector)),
                None,
                RcBlock::as_ptr(&self.block),
            );
        }
    }
}

#[derive(Clone, Copy, PartialEq)]
pub(super) struct Endpoint {
    pub device: AudioObjectID,
    pub rate: u32,
}

impl Endpoint {
    pub(super) fn of(device: AudioObjectID) -> Result<Option<Self>, String> {
        let alive = read_if_present::<u32>(device, kAudioDevicePropertyDeviceIsAlive)?;
        let rate = read_if_present::<f64>(device, kAudioDevicePropertyNominalSampleRate)?;
        Ok(rate
            .filter(|_| alive.is_some_and(|alive| alive != 0))
            .map(|rate| Self {
                device,
                rate: rate.round() as u32,
            }))
    }

    pub(super) fn of_default(selector: u32) -> Result<Option<Self>, String> {
        Self::of(read(SYSTEM, selector)?)
    }

    pub(super) fn listen(
        self,
        default_device: u32,
        callbacks: &Callbacks,
    ) -> Result<Vec<Listener>, String> {
        [
            (SYSTEM, default_device),
            (self.device, kAudioDevicePropertyDeviceIsAlive),
            (self.device, kAudioDevicePropertyNominalSampleRate),
        ]
        .into_iter()
        .map(|(object, selector)| Listener::register(object, selector, callbacks))
        .collect()
    }
}

struct AudioThread {
    callbacks: Callbacks,
    thread: JoinHandle<Result<(), String>>,
}

impl Stream for AudioThread {
    fn stop(self: Box<Self>) -> Result<(), String> {
        let _ = self.callbacks.events.send(Event::Stop);
        self.thread
            .join()
            .map_err(|_| "The audio capture thread panicked.".to_string())??;
        if self.callbacks.failed.load(Ordering::Relaxed) {
            return Err("The audio encoder stopped.".into());
        }
        Ok(())
    }

    fn ended(&self) -> bool {
        self.callbacks.failed.load(Ordering::Relaxed) || self.thread.is_finished()
    }
}

pub(super) fn run<T>(
    sink: Sink,
    open: impl FnOnce(Callbacks) -> Result<T, CaptureError> + Send + 'static,
    follow: impl FnOnce(T, &Receiver<Event>) -> Result<(), String> + Send + 'static,
) -> Result<Box<dyn Stream>, CaptureError> {
    let (events, received) = mpsc::channel();
    let callbacks = Callbacks {
        sink,
        failed: Arc::default(),
        events,
    };
    let (ready, started) = mpsc::channel();
    let opening = callbacks.clone();
    let thread = thread::spawn(move || match open(opening) {
        Ok(opened) => {
            let _ = ready.send(Ok(()));
            follow(opened, &received)
        }
        Err(error) => {
            let _ = ready.send(Err(error));
            Ok(())
        }
    });
    started
        .recv()
        .map_err(|_| "The audio capture thread stopped.".to_string())??;
    Ok(Box::new(AudioThread { callbacks, thread }))
}

#[cfg(test)]
#[path = "../../../../tests/unit/desktop/capture/macos/audio.rs"]
mod tests;
