use super::*;

const SECONDS: usize = 12;
const FRAMES: usize = SECONDS * RATE as usize;
const ECHO_DELAY: usize = RATE as usize * 60 / 1000;
const LEAD: usize = LEAD_FRAMES * FRAME;

fn speech(mut random: u32, syllable: usize) -> Vec<f32> {
    let mut smoothed = 0.0;
    (0..FRAMES)
        .map(|frame| {
            random = random.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
            let noise = (random >> 16) as f32 / 32_768.0 - 1.0;
            smoothed += (noise - smoothed) * 0.3;
            let loudness = (std::f32::consts::PI * frame as f32 / syllable as f32).sin();
            smoothed * 0.4 * loudness.max(0.0)
        })
        .collect()
}

fn cleaned(computer: &[f32], microphone: &[f32]) -> Vec<f32> {
    let reference = |start: usize| {
        let mut frame = [0.0; 2 * FRAME];
        for (index, pair) in frame.as_chunks_mut::<2>().0.iter_mut().enumerate() {
            pair.fill(computer.get(start + index).copied().unwrap_or(0.0));
        }
        frame
    };
    let mut echo = EchoRemoval::new();
    for start in (0..LEAD).step_by(FRAME) {
        echo.clean(&reference(start), &mut [0.0; FRAME]);
    }
    microphone
        .as_chunks::<FRAME>()
        .0
        .iter()
        .enumerate()
        .flat_map(|(index, frame)| {
            let mut frame = *frame;
            echo.clean(&reference(index * FRAME + LEAD), &mut frame);
            frame
        })
        .collect()
}

fn decibels(samples: &[f32]) -> f32 {
    let power = samples.iter().map(|sample| sample * sample).sum::<f32>() / samples.len() as f32;
    10.0 * power.max(1e-12).log10()
}

fn echo_of(computer: &[f32]) -> Vec<f32> {
    (0..FRAMES)
        .map(|frame| {
            let direct = frame.checked_sub(ECHO_DELAY).map_or(0.0, |at| computer[at]);
            let reflected = frame
                .checked_sub(ECHO_DELAY + 400)
                .map_or(0.0, |at| computer[at]);
            direct * 0.3 + reflected * 0.1
        })
        .collect()
}

#[test]
fn removes_the_computer_sound_that_the_microphone_hears() {
    let computer = speech(1, 9_600);
    let echo = echo_of(&computer);
    let settled = 3 * RATE as usize..;
    let removed = decibels(&echo[settled.clone()]) - decibels(&cleaned(&computer, &echo)[settled]);
    assert!(removed >= 25.0, "Only {removed} dB");
}

#[test]
fn keeps_the_voice_at_the_microphone_while_the_computer_plays() {
    let computer = speech(1, 9_600);
    let voice = speech(7, 24_000);
    let heard: Vec<f32> = voice
        .iter()
        .zip(echo_of(&computer))
        .map(|(voice, echo)| voice + echo)
        .collect();
    let settled = 4 * RATE as usize..;
    let change = decibels(&cleaned(&computer, &heard)[settled.clone()]) - decibels(&voice[settled]);
    assert!(change.abs() < 3.0, "{change} dB");
}

#[test]
fn delays_the_microphone_by_less_than_one_frame() {
    let voice = speech(7, 24_000);
    let cleaned = cleaned(&vec![0.0; FRAMES], &voice);
    let start = RATE as usize;
    let similarity = |delay: usize| -> f32 {
        (start..2 * start)
            .map(|frame| voice[frame] * cleaned[frame + delay])
            .sum()
    };
    let delay = (0..2 * FRAME)
        .max_by(|a, b| similarity(*a).total_cmp(&similarity(*b)))
        .unwrap();
    assert!(delay < FRAME, "{delay} samples");
}
