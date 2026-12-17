use super::*;
use std::{f32::consts::TAU, process::Command};

const FORMAT: Format = Format {
    rate: 48_000,
    channels: 2,
};

fn tone(seconds: f32) -> Vec<f32> {
    let frames = (FORMAT.rate as f32 * seconds) as usize;
    (0..frames)
        .flat_map(|frame| {
            let sample = (TAU * 440.0 * frame as f32 / FORMAT.rate as f32).sin() * 0.5;
            [sample, sample]
        })
        .collect()
}

fn peak_between(path: &Path, from: f64, to: f64) -> f32 {
    let output = Command::new("ffmpeg")
        .args(["-v", "error", "-i"])
        .arg(path)
        .args(["-ss", &from.to_string(), "-to", &to.to_string()])
        .args(["-f", "f32le", "-ac", "1", "-"])
        .output()
        .expect("FFmpeg is installed");
    assert!(output.status.success());
    samples_from_le_bytes(&output.stdout)
        .into_iter()
        .fold(0.0, |peak, sample| peak.max(sample.abs()))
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

#[test]
fn encodes_chunks_into_an_m4a_that_keeps_gaps_as_silence() {
    let directory = tempfile::tempdir().unwrap();
    let output = directory.path().join("capture.m4a");
    let (encoder, sink) = Encoder::start(Path::new("ffmpeg"), &output, FORMAT).unwrap();
    sink.push_at(Duration::ZERO, tone(0.5)).unwrap();
    sink.push_at(Duration::from_millis(1_500), tone(0.5))
        .unwrap();
    assert!(encoder.take_peak() > 0.49);
    assert_eq!(encoder.take_peak(), 0.0);
    encoder.finish().unwrap();
    assert!((duration(&output) - 2.0).abs() < 0.1);
    assert!(peak_between(&output, 0.1, 0.4) > 0.4);
    assert!(peak_between(&output, 0.7, 1.3) < 0.001);
    assert!(peak_between(&output, 1.6, 1.9) > 0.4);
}

#[test]
fn reports_an_encoding_that_could_not_be_written() {
    let directory = tempfile::tempdir().unwrap();
    let output = directory.path().join("missing").join("capture.m4a");
    let (encoder, sink) = Encoder::start(Path::new("ffmpeg"), &output, FORMAT).unwrap();
    let _ = sink.push_at(Duration::ZERO, tone(0.1));
    let error = encoder.finish().unwrap_err();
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
    let error = Encoder::start(&missing, &directory.path().join("capture.m4a"), FORMAT)
        .err()
        .unwrap();
    assert!(error.starts_with("Could not start FFmpeg."), "{error}");
}
