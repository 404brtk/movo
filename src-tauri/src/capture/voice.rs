use super::track::RATE;
use sonora::{
    AudioProcessing, Config, StreamConfig,
    config::{AdaptiveDigital, EchoCanceller, GainController2},
};

pub const FRAME: usize = (RATE / 100) as usize;
pub const LEAD_FRAMES: usize = 4;

pub struct VoiceProcessing(AudioProcessing);

impl VoiceProcessing {
    pub fn new(beside_the_computer: bool) -> Self {
        let mut processing = AudioProcessing::builder()
            .config(Config {
                echo_canceller: beside_the_computer.then(EchoCanceller::default),
                gain_controller2: Some(GainController2 {
                    adaptive_digital: Some(AdaptiveDigital::default()),
                    ..Default::default()
                }),
                ..Default::default()
            })
            .render_config(StreamConfig::new(RATE, 2))
            .capture_config(StreamConfig::new(RATE, 1))
            .build();
        processing
            .set_stream_delay_ms(LEAD_FRAMES as i32 * 10)
            .expect("The echo lead is a valid stream delay");
        Self(processing)
    }

    pub fn expect_echo_of(&mut self, computer: &[f32; 2 * FRAME]) {
        let [mut left, mut right, mut unused_left, mut unused_right] = [[0.0; FRAME]; 4];
        for (index, frame) in computer.as_chunks::<2>().0.iter().enumerate() {
            [left[index], right[index]] = *frame;
        }
        self.0
            .process_render_f32(&[&left, &right], &mut [&mut unused_left, &mut unused_right])
            .expect("The reference frame has the configured size");
    }

    pub fn clean(&mut self, microphone: &mut [f32; FRAME]) {
        let heard = *microphone;
        self.0
            .process_capture_f32(&[&heard], &mut [microphone])
            .expect("The microphone frame has the configured size");
    }
}

#[cfg(test)]
#[path = "../../../tests/unit/desktop/capture/voice.rs"]
mod tests;
