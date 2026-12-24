use super::sink::Format;
use rubato::{
    Async, FixedAsync, Resampler, SincInterpolationParameters,
    audioadapter_buffers::direct::InterleavedSlice,
};
use std::collections::VecDeque;

pub const RATE: u32 = 48_000;
const ALLOWED_DIFFERENCE: f64 = RATE as f64 * 0.2;
const SMOOTHING_SECONDS: f64 = 2.0;
const CORRECTION_SECONDS: f64 = 10.0;
const MAX_CORRECTION: f64 = 0.001;
const STEP_BEFORE_FIRST_OUTPUT: i64 = 1;

struct Converter {
    format: Format,
    resampler: Async<f32>,
    channels: usize,
    ratio: f64,
    pending: Vec<f32>,
    pending_position: f64,
    next_output: i64,
    difference: f64,
}

impl Converter {
    fn new(format: Format, channels: usize, position: f64) -> Result<Self, String> {
        let ratio = f64::from(RATE) / f64::from(format.rate);
        let resampler = Async::new_sinc(
            ratio,
            1.0 + 2.0 * MAX_CORRECTION,
            &SincInterpolationParameters::default(),
            (format.rate / 100) as usize,
            channels,
            FixedAsync::Input,
        )
        .map_err(|error| format!("Could not convert {format:?}. {error}"))?;
        Ok(Self {
            format,
            pending_position: position,
            next_output: position.round() as i64 - resampler.output_delay() as i64
                + STEP_BEFORE_FIRST_OUTPUT,
            resampler,
            channels,
            ratio,
            pending: Vec::new(),
            difference: 0.0,
        })
    }

    fn next_input(&self) -> f64 {
        let pending = (self.pending.len() / self.channels) as f64;
        self.pending_position + pending * self.ratio
    }

    fn follow(&mut self, difference: f64, frames: usize) -> Result<(), String> {
        let seconds = frames as f64 / f64::from(self.format.rate);
        self.difference += (difference - self.difference) * seconds / (SMOOTHING_SECONDS + seconds);
        let correction = (self.difference / (f64::from(RATE) * CORRECTION_SECONDS))
            .clamp(-MAX_CORRECTION, MAX_CORRECTION);
        self.resampler
            .as_adjustable()
            .expect("A sinc resampler has an adjustable ratio")
            .set_resample_ratio(self.ratio * (1.0 + correction), true)
            .map_err(|error| error.to_string())
    }

    fn push(&mut self, samples: &[f32]) {
        remix(
            samples,
            usize::from(self.format.channels),
            self.channels,
            &mut self.pending,
        );
    }

    fn pad(&mut self) {
        let samples = self.resampler.input_frames_next() * self.channels;
        self.pending.resize(
            self.pending.len().next_multiple_of(samples).max(samples),
            0.0,
        );
    }

    fn convert(&mut self, mut place: impl FnMut(i64, &[f32])) -> Result<(), String> {
        let frames = self.resampler.input_frames_next();
        let samples = frames * self.channels;
        let whole = self.pending.len() - self.pending.len() % samples;
        for block in self.pending[..whole].chunks_exact(samples) {
            let input = InterleavedSlice::new(block, self.channels, frames)
                .map_err(|error| error.to_string())?;
            let previous_ratio = self.resampler.resample_ratio();
            let output = self
                .resampler
                .process(&input, None)
                .map_err(|error| error.to_string())?
                .take_data();
            place(self.next_output, &output);
            self.next_output += (output.len() / self.channels) as i64;
            let inputs_per_output =
                (previous_ratio.recip() + self.resampler.resample_ratio().recip()) / 2.0;
            self.pending_position += frames as f64 / inputs_per_output;
        }
        self.pending.drain(..whole);
        Ok(())
    }
}

struct Buffer {
    channels: usize,
    samples: VecDeque<f32>,
    end: i64,
}

impl Buffer {
    fn start(&self) -> i64 {
        self.end - (self.samples.len() / self.channels) as i64
    }

    fn place(&mut self, position: i64, samples: &[f32]) {
        let overlap = (self.end - position).max(0) as usize * self.channels;
        let placed = samples.get(overlap..).unwrap_or_default();
        self.fill_until(position);
        self.samples.extend(placed);
        self.end += (placed.len() / self.channels) as i64;
    }

    fn fill_until(&mut self, position: i64) {
        let gap = (position - self.end).max(0);
        self.samples
            .extend(std::iter::repeat_n(0.0, gap as usize * self.channels));
        self.end += gap;
    }

    fn copy_from(&self, position: i64, frame: &mut [f32]) {
        let first = (position - self.start()) * self.channels as i64;
        for (offset, sample) in (first..).zip(frame) {
            *sample = usize::try_from(offset)
                .ok()
                .and_then(|offset| self.samples.get(offset).copied())
                .unwrap_or(0.0);
        }
    }

    fn drop_before(&mut self, position: i64) {
        let passed = (position - self.start()).max(0) as usize * self.channels;
        self.samples.drain(..passed.min(self.samples.len()));
        self.end = self.end.max(position);
    }
}

pub struct Track {
    buffer: Buffer,
    converter: Option<Converter>,
}

impl Track {
    pub fn new(channels: usize) -> Self {
        Self {
            buffer: Buffer {
                channels,
                samples: VecDeque::new(),
                end: 0,
            },
            converter: None,
        }
    }

    pub fn end(&self) -> i64 {
        self.buffer.end
    }

    pub fn push(&mut self, position: f64, format: Format, samples: &[f32]) -> Result<(), String> {
        let continued = self.converter.as_ref().and_then(|converter| {
            let difference = position - converter.next_input();
            (converter.format == format && difference.abs() <= ALLOWED_DIFFERENCE)
                .then_some(difference)
        });
        if continued.is_none() {
            self.interrupt()?;
        }
        let converter = match &mut self.converter {
            Some(converter) => converter,
            None => self
                .converter
                .insert(Converter::new(format, self.buffer.channels, position)?),
        };
        if let Some(difference) = continued {
            converter.follow(difference, samples.len() / usize::from(format.channels))?;
        }
        converter.push(samples);
        converter.convert(|position, samples| self.buffer.place(position, samples))
    }

    pub fn silent_until(&mut self, position: f64) -> Result<(), String> {
        let position = position.round() as i64;
        if self
            .converter
            .as_ref()
            .is_none_or(|converter| converter.next_input() < position as f64)
        {
            self.interrupt()?;
            self.buffer.fill_until(position);
        }
        Ok(())
    }

    pub fn interrupt(&mut self) -> Result<(), String> {
        let Some(mut converter) = self.converter.take() else {
            return Ok(());
        };
        let last = converter.next_input().round() as i64;
        while converter.next_output < last {
            converter.pad();
            converter.convert(|position, samples| {
                let kept = (last - position).max(0) as usize * self.buffer.channels;
                self.buffer
                    .place(position, &samples[..kept.min(samples.len())]);
            })?;
        }
        Ok(())
    }

    pub fn copy_from(&self, position: i64, frame: &mut [f32]) {
        self.buffer.copy_from(position, frame);
    }

    pub fn drop_before(&mut self, position: i64) {
        self.buffer.drop_before(position);
    }
}

fn remix(samples: &[f32], from: usize, to: usize, output: &mut Vec<f32>) {
    if from == to {
        output.extend_from_slice(samples);
        return;
    }
    for frame in samples.chunks_exact(from) {
        for channel in 0..to {
            let sources = frame.iter().skip(channel % from).step_by(to);
            let count = sources.len() as f32;
            output.push(sources.sum::<f32>() / count);
        }
    }
}

#[cfg(test)]
#[path = "../../../tests/unit/desktop/capture/track.rs"]
mod tests;
