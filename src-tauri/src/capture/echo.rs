use super::track::RATE;
use sonora::{AudioProcessing, Config, StreamConfig, config::EchoCanceller};

pub const FRAME: usize = (RATE / 100) as usize;
pub const LEAD_FRAMES: usize = 4;

pub struct EchoRemoval {
    processing: AudioProcessing,
}

impl EchoRemoval {
    pub fn new() -> Self {
        let mut processing = AudioProcessing::builder()
            .config(Config {
                echo_canceller: Some(EchoCanceller::default()),
                ..Default::default()
            })
            .render_config(StreamConfig::new(RATE, 2))
            .capture_config(StreamConfig::new(RATE, 1))
            .build();
        processing
            .set_stream_delay_ms(LEAD_FRAMES as i32 * 10)
            .expect("The echo lead is a valid stream delay");
        Self { processing }
    }

    pub fn clean(&mut self, reference_ahead: &[f32; 2 * FRAME], microphone: &mut [f32; FRAME]) {
        let [mut left, mut right, mut unused_left, mut unused_right] = [[0.0; FRAME]; 4];
        for (index, frame) in reference_ahead.as_chunks::<2>().0.iter().enumerate() {
            [left[index], right[index]] = *frame;
        }
        self.processing
            .process_render_f32(&[&left, &right], &mut [&mut unused_left, &mut unused_right])
            .expect("The reference frame has the configured size");
        let heard = *microphone;
        self.processing
            .process_capture_f32(&[&heard], &mut [microphone])
            .expect("The microphone frame has the configured size");
    }
}

#[cfg(test)]
#[path = "../../../tests/unit/desktop/capture/echo.rs"]
mod tests;
