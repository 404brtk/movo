use super::*;
use crate::capture::{
    mixer::peak,
    platform,
    sink::{Format, samples_from_le_bytes},
};
use serde_json::{Value, json};
use std::{f32::consts::TAU, process::Command};

const COMPUTER: Format = Format {
    rate: RATE,
    channels: 2,
};
const MICROPHONE: Format = Format {
    rate: RATE,
    channels: 1,
};

fn tone(format: Format, frequency: f32, seconds: f32) -> Vec<f32> {
    let frames = (format.rate as f32 * seconds) as usize;
    (0..frames)
        .flat_map(|frame| {
            let sample = (TAU * frequency * frame as f32 / format.rate as f32).sin() * 0.5;
            std::iter::repeat_n(sample, usize::from(format.channels))
        })
        .collect()
}

fn peak_between(path: &Path, track: usize, from: f64, to: f64) -> f32 {
    let output = Command::new("ffmpeg")
        .args(["-v", "error", "-i"])
        .arg(path)
        .args(["-map", &format!("0:a:{track}")])
        .args(["-ss", &from.to_string(), "-to", &to.to_string()])
        .args(["-f", "f32le", "-"])
        .output()
        .expect("FFmpeg is installed");
    assert!(output.status.success());
    peak(&samples_from_le_bytes(&output.stdout))
}

fn tracks(path: &Path) -> Vec<Value> {
    let output = Command::new("ffprobe")
        .args(["-v", "error", "-show_streams", "-of", "json"])
        .arg(path)
        .output()
        .expect("FFprobe is installed");
    assert!(output.status.success());
    let probed: Value = serde_json::from_slice(&output.stdout).unwrap();
    let field = |stream: &Value, name: &str| stream[name].clone();
    probed["streams"]
        .as_array()
        .unwrap()
        .iter()
        .map(|stream| {
            json!({
                "codec": field(stream, "codec_name"),
                "channels": field(stream, "channels"),
                "start": field(stream, "start_time"),
                "handler": field(&stream["tags"], "handler_name"),
                "default": field(&stream["disposition"], "default"),
            })
        })
        .collect()
}

fn enabled_tracks(path: &Path) -> Vec<bool> {
    let bytes = std::fs::read(path).unwrap();
    bytes
        .windows(4)
        .enumerate()
        .filter(|(_, name)| name == b"tkhd")
        .map(|(at, _)| bytes[at + 7] & 1 == 1)
        .collect()
}

fn duration(path: &Path) -> f64 {
    let output = Command::new("ffprobe")
        .args([
            "-v",
            "error",
            "-show_entries",
            "format=duration",
            "-of",
            "csv=p=0",
        ])
        .arg(path)
        .output()
        .expect("FFprobe is installed");
    assert!(output.status.success());
    String::from_utf8(output.stdout)
        .unwrap()
        .trim()
        .parse()
        .unwrap()
}

fn record(
    layout: Layout,
    output: &Path,
    push: impl FnOnce(&Encoder, Duration),
) -> Result<(), String> {
    let encoder = Encoder::start(Path::new("ffmpeg"), output, layout).unwrap();
    let origin = platform::clock();
    encoder.begin(origin).unwrap();
    push(&encoder, origin);
    encoder.end_at(origin + Duration::from_secs(2));
    encoder.finish()
}

#[test]
fn keeps_pauses_of_the_computer_sound_as_silence_in_one_stereo_track() {
    let directory = tempfile::tempdir().unwrap();
    let output = directory.path().join("capture.m4a");
    record(Layout::Computer, &output, |encoder, origin| {
        let sink = encoder.sink(Input::Computer);
        for start in [0, 1_500] {
            sink.push_at(
                origin + Duration::from_millis(start),
                COMPUTER,
                tone(COMPUTER, 440.0, 0.5),
            )
            .unwrap();
        }
    })
    .unwrap();
    assert!((duration(&output) - 2.0).abs() < 0.1);
    assert!(peak_between(&output, 0, 0.1, 0.4) > 0.4);
    assert!(peak_between(&output, 0, 0.7, 1.3) < 0.001);
    assert!(peak_between(&output, 0, 1.6, 1.9) > 0.4);
    let [track] = &tracks(&output)[..] else {
        panic!("One track");
    };
    assert_eq!(
        (&track["codec"], &track["channels"]),
        (&json!("aac"), &json!(2))
    );
}

#[test]
fn records_a_microphone_alone_as_one_unmarked_mono_track() {
    let directory = tempfile::tempdir().unwrap();
    let output = directory.path().join("capture.m4a");
    record(Layout::Microphone, &output, |encoder, origin| {
        encoder
            .sink(Input::Microphone)
            .push_at(origin, MICROPHONE, tone(MICROPHONE, 440.0, 2.0))
            .unwrap();
    })
    .unwrap();
    assert!(peak_between(&output, 0, 0.1, 1.9) > 0.4);
    let [track] = &tracks(&output)[..] else {
        panic!("One track");
    };
    assert_eq!(track["channels"], 1);
    assert_ne!(track["handler"], MICROPHONE_TRACK);
}

#[test]
fn adds_the_microphone_and_the_computer_as_marked_and_disabled_tracks_after_the_mix() {
    let directory = tempfile::tempdir().unwrap();
    let output = directory.path().join("capture.m4a");
    record(Layout::ComputerAndMicrophone, &output, |encoder, origin| {
        encoder
            .sink(Input::Computer)
            .push_at(
                origin + Duration::from_secs(1),
                COMPUTER,
                tone(COMPUTER, 440.0, 1.0),
            )
            .unwrap();
        encoder
            .sink(Input::Microphone)
            .push_at(origin, MICROPHONE, tone(MICROPHONE, 700.0, 0.5))
            .unwrap();
    })
    .unwrap();
    assert_eq!(
        tracks(&output),
        [
            json!({"codec": "aac", "channels": 2, "start": "0.000000", "handler": "SoundHandler", "default": 1}),
            json!({"codec": "aac", "channels": 1, "start": "0.000000", "handler": MICROPHONE_TRACK, "default": 0}),
            json!({"codec": "aac", "channels": 1, "start": "0.000000", "handler": COMPUTER_TRACK, "default": 0}),
        ]
    );
    assert_eq!(enabled_tracks(&output), [true, false, false]);
    assert!((duration(&output) - 2.0).abs() < 0.1);
    assert!(peak_between(&output, 0, 0.1, 0.4) > 0.3);
    assert!(peak_between(&output, 0, 1.2, 1.9) > 0.4);
    assert!(peak_between(&output, 1, 0.1, 0.4) > 0.3);
    assert!(peak_between(&output, 1, 1.2, 1.9) < 0.01);
    assert!(peak_between(&output, 2, 0.1, 0.4) < 0.01);
    assert!(peak_between(&output, 2, 1.2, 1.9) > 0.4);
}

#[test]
fn a_mix_louder_than_full_scale_is_limited() {
    let directory = tempfile::tempdir().unwrap();
    let output = directory.path().join("capture.m4a");
    record(Layout::ComputerAndMicrophone, &output, |encoder, origin| {
        let loud = tone(COMPUTER, 440.0, 2.0)
            .into_iter()
            .map(|sample| sample * 3.0)
            .collect();
        encoder
            .sink(Input::Computer)
            .push_at(origin, COMPUTER, loud)
            .unwrap();
    })
    .unwrap();
    let loudest = peak_between(&output, 0, 0.5, 1.5);
    assert!((0.9..1.0).contains(&loudest), "{loudest}");
}

#[test]
fn reports_an_encoding_that_could_not_be_written() {
    let directory = tempfile::tempdir().unwrap();
    let output = directory.path().join("missing").join("capture.m4a");
    let error = record(Layout::Computer, &output, |_, _| {}).unwrap_err();
    assert!(
        error.starts_with("FFmpeg could not encode the capture.")
            || error.starts_with("Could not write the capture."),
        "{error}"
    );
    assert!(!output.exists());
}

#[test]
fn reports_a_missing_ffmpeg() {
    let directory = tempfile::tempdir().unwrap();
    let missing = directory.path().join("ffmpeg-missing");
    let error = Encoder::start(
        &missing,
        &directory.path().join("capture.m4a"),
        Layout::Computer,
    )
    .err()
    .unwrap();
    assert!(error.starts_with("Could not start FFmpeg."), "{error}");
}
