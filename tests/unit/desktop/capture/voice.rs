use super::*;

const SECONDS: usize = 12;
const FRAMES: usize = SECONDS * RATE as usize;
const ECHO_DELAY: usize = RATE as usize * 60 / 1000;
const LEAD: usize = LEAD_FRAMES * FRAME;

fn speech(mut random: u32, syllable: usize) -> Vec<f32> {
    let pitch = 100.0 + 10.0 * random as f32;
    let mut smoothed = 0.0;
    (0..FRAMES)
        .map(|frame| {
            random = random.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
            let noise = (random >> 16) as f32 / 32_768.0 - 1.0;
            smoothed += (noise - smoothed) * 0.3;
            let loudness = (std::f32::consts::PI * frame as f32 / syllable as f32).sin();
            let phase =
                std::f32::consts::TAU * pitch * (frame % RATE as usize) as f32 / RATE as f32;
            let voiced: f32 = (1..=20)
                .map(|harmonic| (phase * harmonic as f32).sin() / harmonic as f32)
                .sum();
            (smoothed + voiced * 0.3) * 0.3 * loudness.max(0.0)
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
    let mut voice = VoiceProcessing::new(true);
    for start in (0..LEAD).step_by(FRAME) {
        voice.expect_echo_of(&reference(start));
        voice.clean(&mut [0.0; FRAME]);
    }
    microphone
        .as_chunks::<FRAME>()
        .0
        .iter()
        .enumerate()
        .flat_map(|(index, frame)| {
            let mut frame = *frame;
            voice.expect_echo_of(&reference(index * FRAME + LEAD));
            voice.clean(&mut frame);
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

fn share_of_voice_lost(voice: &[f32], computer: &[f32], echo: &[f32]) -> f32 {
    let heard: Vec<f32> = voice
        .iter()
        .zip(echo)
        .map(|(voice, echo)| voice + echo)
        .collect();
    let alone = cleaned(&vec![0.0; FRAMES], voice);
    let beside_the_computer = cleaned(computer, &heard);
    let audible = decibels(&alone) - 10.0;
    let losses: Vec<f32> = alone
        .chunks(2 * FRAME)
        .zip(beside_the_computer.chunks(2 * FRAME))
        .map(|(alone, beside)| (decibels(alone), decibels(beside)))
        .filter(|(alone, _)| *alone > audible)
        .map(|(alone, beside)| alone - beside)
        .collect();
    losses.iter().filter(|loss| **loss > 10.0).count() as f32 / losses.len() as f32
}

#[test]
fn keeps_a_quiet_voice_from_the_start_when_the_microphone_hears_no_echo() {
    let computer = speech(1, 9_600);
    let voice: Vec<f32> = speech(7, 24_000)
        .iter()
        .map(|sample| sample * 0.05)
        .collect();
    let lost = share_of_voice_lost(&voice, &computer, &[0.0; FRAMES]);
    assert!(lost < 0.1, "{lost} of the voice is lost");
}

#[test]
fn keeps_a_voice_as_loud_as_the_echo() {
    let computer = speech(1, 9_600);
    let echo = echo_of(&computer);
    let voice: Vec<f32> = speech(7, 24_000)
        .iter()
        .map(|sample| sample * 0.3)
        .collect();
    let lost = share_of_voice_lost(&voice, &computer, &echo);
    assert!(lost < 0.1, "{lost} of the voice is lost");
}

#[test]
fn delays_the_microphone_by_no_more_than_the_mixer_expects() {
    let voice = speech(7, 24_000);
    let cleaned = cleaned(&vec![0.0; FRAMES], &voice);
    let start = RATE as usize;
    let similarity = |delay: usize| -> f32 {
        (start..2 * start)
            .map(|frame| voice[frame] * cleaned[frame + delay])
            .sum()
    };
    let delay = (0..4 * FRAME)
        .max_by(|a, b| similarity(*a).total_cmp(&similarity(*b)))
        .unwrap();
    assert!(delay < DELAY_FRAMES * FRAME, "{delay} samples");
}

#[test]
fn quiets_steady_noise_between_words() {
    let mut random = 3_u32;
    let noise: Vec<f32> = (0..FRAMES)
        .map(|_| {
            random = random.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
            ((random >> 16) as f32 / 32_768.0 - 1.0) * 0.003
        })
        .collect();
    let voice = speech(7, 24_000);
    let heard: Vec<f32> = voice
        .iter()
        .zip(&noise)
        .map(|(voice, noise)| voice * 0.3 + noise)
        .collect();
    let kept = cleaned(&vec![0.0; FRAMES], &heard);
    let level = |samples: &[f32], syllable: usize, from: usize| {
        decibels(&samples[syllable * 24_000 + from..][..6_000])
    };
    let contrast = |samples: &[f32]| level(samples, 16, 9_000) - level(samples, 17, 9_000);
    let gained = contrast(&kept) - contrast(&heard);
    assert!(gained > 6.0, "{gained} dB");
}

#[test]
fn raises_a_quiet_voice_and_leaves_room_above_a_loud_one() {
    let voice = speech(7, 24_000);
    let settled = 3 * RATE as usize..;
    let heard_at = |gain: f32| {
        let heard: Vec<f32> = voice.iter().map(|sample| sample * gain).collect();
        let cleaned = cleaned(&vec![0.0; FRAMES], &heard);
        (
            heard[settled.clone()].to_vec(),
            cleaned[settled.clone()].to_vec(),
        )
    };
    let (quiet, raised) = heard_at(0.03);
    let change = decibels(&raised) - decibels(&quiet);
    assert!(change > 10.0, "{change} dB");
    let (_, loud) = heard_at(3.0);
    assert!(crate::capture::mixer::peak(&loud) <= 1.0);
}
