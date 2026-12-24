use super::*;
use crate::capture::mixer::peak;
use std::f32::consts::TAU;

const DEVICE: Format = Format {
    rate: RATE,
    channels: 1,
};
const CHUNK: usize = RATE as usize / 100;

fn ms(milliseconds: f64) -> f64 {
    milliseconds * f64::from(RATE) / 1000.0
}

fn sine(rate: u32, from: usize, frames: usize) -> Vec<f32> {
    (from..from + frames)
        .map(|frame| (TAU * 200.0 * (frame % rate as usize) as f32 / rate as f32).sin() * 0.5)
        .collect()
}

fn copied(track: &Track, from: i64, to: i64) -> Vec<f32> {
    let mut samples = vec![1.0; (to - from) as usize * track.buffer.channels];
    track.copy_from(from, &mut samples);
    samples
}

fn loudest(samples: &[f32]) -> usize {
    (0..samples.len())
        .max_by(|a, b| samples[*a].abs().total_cmp(&samples[*b].abs()))
        .unwrap()
}

fn largest_step(samples: &[f32]) -> f32 {
    samples
        .windows(2)
        .map(|pair| (pair[1] - pair[0]).abs())
        .fold(0.0, f32::max)
}

fn click(frames: usize, at: usize) -> Vec<f32> {
    let mut samples = vec![0.0; frames];
    samples[at] = 1.0;
    samples
}

#[test]
fn keeps_every_minute_within_ten_milliseconds_of_a_drifting_device() {
    const MINUTES: usize = 10;
    let device = Format {
        rate: 8_000,
        channels: 1,
    };
    let chunk = device.rate as usize / 10;
    for drift in [1.0 + 100e-6, 1.0 - 100e-6] {
        let mut track = Track::new(1);
        let mut read = 0;
        for index in 0..MINUTES * 600 {
            let marked = index % 600 == 599;
            let samples = if marked {
                click(chunk, 0)
            } else {
                vec![0.0; chunk]
            };
            let position = ms(index as f64 * 100.0) * drift;
            track.push(position, device, &samples).unwrap();
            if index % 600 == 0 && index > 0 {
                let expected = ms((index - 1) as f64 * 100.0) * drift;
                let found = read + loudest(&copied(&track, read, track.end())) as i64;
                assert!(
                    (found as f64 - expected).abs() < ms(10.0),
                    "minute {}: {found} instead of {expected}",
                    index / 600
                );
            }
            if !marked && index % 600 < 590 {
                read = track.end();
                track.drop_before(read);
            }
        }
    }
}

#[test]
fn neither_adds_nor_removes_sound_when_chunks_arrive_with_jitter() {
    let mut track = Track::new(1);
    let mut random = 1u32;
    for index in 0..1_000 {
        random = random.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
        let jitter = ms(f64::from(random >> 16) / 65_536.0 * 40.0 - 20.0);
        let position = ms(1_000.0) + (index * CHUNK) as f64 + jitter;
        track
            .push(position, DEVICE, &sine(RATE, index * CHUNK, CHUNK))
            .unwrap();
    }
    let samples = copied(&track, ms(1_050.0) as i64, track.end());
    assert!((track.end() as f64 - ms(11_000.0)).abs() < ms(30.0));
    assert!(largest_step(&samples) < 0.5 * TAU * 200.0 / RATE as f32 * 1.02);
}

#[test]
fn places_the_first_chunk_exactly_where_it_was_recorded() {
    let mut track = Track::new(1);
    track.push(12_345.0, DEVICE, &click(4_800, 1_000)).unwrap();
    assert_eq!(loudest(&copied(&track, 0, track.end())), 13_345);
    assert!(
        copied(&track, 0, 12_000)
            .iter()
            .all(|sample| *sample == 0.0)
    );

    let mut early = Track::new(1);
    early.push(-600.0, DEVICE, &click(4_800, 1_000)).unwrap();
    assert_eq!(loudest(&copied(&early, 0, early.end())), 400);
}

#[test]
fn turns_a_pause_into_silence_and_resumes_exactly() {
    let mut track = Track::new(1);
    track.push(0.0, DEVICE, &sine(RATE, 0, 4_800)).unwrap();
    track.push(48_000.0, DEVICE, &click(4_800, 1_000)).unwrap();
    assert!(peak(&copied(&track, 4_000, 4_800)) > 0.4);
    assert!(peak(&copied(&track, 5_000, 47_800)) == 0.0);
    assert_eq!(loudest(&copied(&track, 0, track.end())), 49_000);
}

#[test]
fn drops_the_overlap_when_a_stream_jumps_back() {
    let mut track = Track::new(1);
    track.push(0.0, DEVICE, &sine(RATE, 0, 24_000)).unwrap();
    track.push(9_600.0, DEVICE, &vec![1.0; 24_000]).unwrap();
    assert!(peak(&copied(&track, 0, 24_000)) < 0.6);
    assert!((copied(&track, 28_000, 28_001)[0] - 1.0).abs() < 0.01);
    assert!((33_000..=33_600).contains(&track.end()));
}

#[test]
fn an_interruption_makes_the_next_chunk_set_its_position_even_after_a_short_gap() {
    let mut track = Track::new(1);
    track.push(0.0, DEVICE, &sine(RATE, 0, 4_800)).unwrap();
    track.interrupt().unwrap();
    assert_eq!(track.end(), 4_800);
    track.push(9_600.0, DEVICE, &click(4_800, 1_000)).unwrap();
    assert_eq!(loudest(&copied(&track, 0, track.end())), 10_600);
}

#[test]
fn continues_with_another_rate_and_channel_count() {
    let mut track = Track::new(2);
    track.push(0.0, DEVICE, &sine(RATE, 0, 48_000)).unwrap();
    let other = Format {
        rate: 16_000,
        channels: 3,
    };
    let second: Vec<f32> = sine(other.rate, 0, 16_000)
        .into_iter()
        .flat_map(|sample| [sample, sample, sample])
        .collect();
    track.push(48_000.0, other, &second).unwrap();
    track.interrupt().unwrap();
    assert_eq!(track.end(), 96_000);
    let stereo = copied(&track, 500, 95_500);
    let left: Vec<f32> = stereo.iter().copied().step_by(2).collect();
    let right: Vec<f32> = stereo.iter().copied().skip(1).step_by(2).collect();
    assert!(
        left.iter()
            .zip(&right)
            .all(|(left, right)| (left - right).abs() < 1e-6)
    );
    assert!(peak(&left[..47_000]) > 0.49 && peak(&left[48_500..]) > 0.49);
    assert!(largest_step(&left) < 0.03, "{}", largest_step(&left));
}

#[test]
fn averages_several_microphone_channels_into_one() {
    let mut track = Track::new(1);
    let stereo = Format {
        rate: RATE,
        channels: 2,
    };
    track.push(0.0, stereo, &[0.8, 0.2].repeat(4_800)).unwrap();
    assert!((copied(&track, 2_000, 2_001)[0] - 0.5).abs() < 0.01);
}

#[test]
fn reported_silence_moves_the_track_forward_only() {
    let mut track = Track::new(1);
    track.push(0.0, DEVICE, &sine(RATE, 0, 4_800)).unwrap();
    let heard = track.end();
    track.silent_until(1_000.0).unwrap();
    assert_eq!(track.end(), heard);
    track.silent_until(9_600.0).unwrap();
    assert_eq!(track.end(), 9_600);
    assert!(peak(&copied(&track, 4_000, 4_800)) > 0.4);
    assert!(peak(&copied(&track, 4_800, 9_600)) == 0.0);
}

#[test]
fn sound_for_positions_that_were_already_read_is_dropped() {
    let mut track = Track::new(1);
    track.drop_before(48_000);
    track.push(0.0, DEVICE, &sine(RATE, 0, 24_000)).unwrap();
    assert_eq!(track.end(), 48_000);
    track
        .push(24_000.0, DEVICE, &sine(RATE, 24_000, 48_000))
        .unwrap();
    assert!(track.end() > 71_000);
    assert!(peak(&copied(&track, 48_000, 71_000)) > 0.4);
}

#[test]
fn rejects_a_format_without_a_rate() {
    let mut track = Track::new(1);
    let silent = Format {
        rate: 0,
        channels: 1,
    };
    assert!(track.push(0.0, silent, &[0.0; 480]).is_err());
}
