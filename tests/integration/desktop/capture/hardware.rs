use super::*;
use crate::capture::sink::samples_from_le_bytes;
use std::{env, ops::Range, process::Command};

const RESULTS: &str = "MOVO_CAPTURE_RESULTS";
const SECONDS: &str = "MOVO_CAPTURE_SECONDS";
const APPLICATION: &str = "MOVO_CAPTURE_APPLICATION";
const MICROPHONE: &str = "MOVO_CAPTURE_MICROPHONE";
const LEVEL_RATE: usize = 48_000;
const OFFSET_RATE: usize = 8_000;
const OFFSET_WINDOW: usize = 10 * OFFSET_RATE;
const MAX_OFFSET: usize = OFFSET_RATE / 2;
const OFFSET_POINTS: usize = 13;
const CLEAR_MATCH: f64 = 4.0;
const SILENCE_DB: f64 = -60.0;

struct Take {
    path: PathBuf,
    encoder: Encoder,
    streams: Streams,
}

impl Take {
    fn open(name: &str, layout: Layout) -> Self {
        let path = results().join(format!("{name}.m4a"));
        let encoder = Encoder::start(Path::new("ffmpeg"), &path, layout).unwrap();
        let microphone = (layout != Layout::Computer)
            .then_some(|| Microphone::open(chosen_microphone(), encoder.sink(Input::Microphone)));
        let computer = (layout != Layout::Microphone)
            .then_some(|| platform::start(chosen_target(), encoder.sink(Input::Computer)));
        let streams = Streams::open(microphone, computer).unwrap();
        Self {
            path,
            encoder,
            streams,
        }
    }

    fn assert_running(&self) {
        let computer_ended = self
            .streams
            .computer
            .as_ref()
            .is_some_and(|computer| computer.ended());
        assert!(!self.encoder.failed() && !computer_ended);
    }

    fn finish(self, stopped: Duration) -> PathBuf {
        self.streams.close().unwrap();
        self.encoder.finish(stopped).unwrap();
        self.path
    }
}

fn record_together<const COUNT: usize>(
    takes: [(&str, Layout); COUNT],
    seconds: u64,
) -> [PathBuf; COUNT] {
    let takes = takes.map(|(name, layout)| Take::open(name, layout));
    let origin = platform::clock();
    for take in &takes {
        take.encoder.begin(origin).unwrap();
    }
    keep_recording(&takes, seconds);
    let stopped = platform::clock();
    takes.map(|take| take.finish(stopped))
}

fn keep_recording(takes: &[Take], seconds: u64) {
    eprintln!("Recording for {seconds} s.");
    for _ in 0..seconds {
        thread::sleep(Duration::from_secs(1));
        takes.iter().for_each(Take::assert_running);
    }
}

fn results() -> PathBuf {
    let folder = PathBuf::from(env::var_os(RESULTS).expect("MOVO_CAPTURE_RESULTS is a folder"));
    fs::create_dir_all(&folder).unwrap();
    folder
}

fn seconds(usual: u64) -> u64 {
    env::var(SECONDS).map_or(usual, |seconds| {
        seconds
            .parse()
            .expect("MOVO_CAPTURE_SECONDS is a whole number")
    })
}

fn chosen_target() -> Target {
    let Ok(name) = env::var(APPLICATION) else {
        return Target::System;
    };
    let applications = platform::applications().unwrap();
    let names: Vec<_> = applications.iter().map(|found| &found.name).collect();
    let chosen = applications.iter().find(|found| found.name == name);
    Target::Application(
        chosen
            .unwrap_or_else(|| panic!("{name} is not playing. Playing: {names:?}"))
            .id
            .clone(),
    )
}

fn chosen_microphone() -> microphone::Choice {
    let id = env::var(MICROPHONE).ok().map(|name| {
        let devices = platform::microphones().unwrap();
        devices
            .iter()
            .find(|device| device.name == name)
            .unwrap_or_else(|| panic!("{name} is not connected. Connected: {devices:?}"))
            .id
            .clone()
    });
    serde_json::from_value(json!({ "id": id })).unwrap()
}

fn report(name: &str, lines: &[String]) {
    let text = lines.join("\n");
    eprintln!("{text}");
    fs::write(results().join(format!("{name}.txt")), text + "\n").unwrap();
}

fn decoded(path: &Path, track: usize, rate: usize) -> Vec<f32> {
    let output = Command::new("ffmpeg")
        .args(["-v", "error", "-i"])
        .arg(path)
        .args(["-map", &format!("0:a:{track}"), "-af", "highpass=f=200"])
        .args(["-ac", "1", "-ar", &rate.to_string(), "-f", "f32le", "-"])
        .output()
        .unwrap();
    assert!(output.status.success());
    samples_from_le_bytes(&output.stdout)
}

fn decibels(samples: &[f32]) -> f64 {
    let energy: f64 = samples
        .iter()
        .map(|sample| f64::from(*sample).powi(2))
        .sum();
    10.0 * (energy / samples.len() as f64).max(1e-12).log10()
}

fn level(path: &Path, track: usize, seconds: Range<u64>) -> f64 {
    let samples = decoded(path, track, LEVEL_RATE);
    let [start, end] = [seconds.start, seconds.end].map(|second| second as usize * LEVEL_RATE);
    decibels(&samples[start..end.min(samples.len())])
}

fn offset_ms(computer: &[f32], microphone: &[f32], start: usize) -> f64 {
    let reference = &computer[start + MAX_OFFSET..start + MAX_OFFSET + OFFSET_WINDOW];
    let matches: Vec<f64> = microphone[start..start + OFFSET_WINDOW + 2 * MAX_OFFSET]
        .windows(OFFSET_WINDOW)
        .map(|heard| {
            let sum: f32 = reference.iter().zip(heard).map(|(a, b)| a * b).sum();
            f64::from(sum.abs())
        })
        .collect();
    let (best, highest) = matches
        .iter()
        .copied()
        .enumerate()
        .max_by(|(_, one), (_, other)| one.total_cmp(other))
        .unwrap();
    let usual =
        (matches.iter().map(|value| value.powi(2)).sum::<f64>() / matches.len() as f64).sqrt();
    assert!(
        highest > CLEAR_MATCH * usual,
        "The microphone does not hear the computer clearly {} s into the recording.",
        start / OFFSET_RATE
    );
    (best as f64 - MAX_OFFSET as f64) * 1_000.0 / OFFSET_RATE as f64
}

#[test]
fn the_offset_measurement_finds_a_quiet_delayed_copy_in_noise() {
    let mut state = 1u32;
    let mut noise = || {
        state = state.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
        state as f32 / u32::MAX as f32 - 0.5
    };
    let length = OFFSET_WINDOW + 2 * MAX_OFFSET;
    let computer: Vec<f32> = (0..length).map(|_| noise()).collect();
    let delayed = std::iter::repeat_n(0.0, 240).chain(computer.iter().copied());
    let microphone: Vec<f32> = delayed
        .take(length)
        .map(|sample| 0.2 * sample + noise())
        .collect();
    assert_eq!(offset_ms(&computer, &microphone, 0), 30.0);
}

#[test]
#[ignore = "Records. Play speech aloud through the speakers and stay silent. Needs MOVO_CAPTURE_RESULTS."]
fn removes_the_echo_when_only_the_computer_talks() {
    let seconds = seconds(120);
    let [both, computer, raw] = record_together(
        [
            ("echo-both", Layout::ComputerAndMicrophone),
            ("echo-computer", Layout::Computer),
            ("echo-microphone-raw", Layout::Microphone),
        ],
        seconds,
    );
    let settled = 5..seconds;
    let played = level(&computer, 0, settled.clone());
    let heard = level(&raw, 0, settled.clone());
    let left = level(&both, 1, settled);
    let removed = heard - left;
    report(
        "echo",
        &[
            format!("Computer sound: {played:.1} dBFS"),
            format!("Microphone before echo removal: {heard:.1} dBFS"),
            format!("Microphone after echo removal: {left:.1} dBFS"),
            format!("Removed: {removed:.1} dB, at least 25 dB is needed"),
        ],
    );
    assert!(played > SILENCE_DB, "The computer played nothing.");
    assert!(removed >= 25.0);
}

#[test]
#[ignore = "Records. Read the chosen text aloud while the computer is silent. Needs MOVO_CAPTURE_RESULTS."]
fn records_the_text_read_in_silence() {
    let seconds = seconds(120);
    let [voice] = record_together([("reading-in-silence", Layout::Microphone)], seconds);
    let voice = level(&voice, 0, 0..seconds);
    report(
        "reading-in-silence",
        &[format!("Microphone: {voice:.1} dBFS")],
    );
    assert!(voice > SILENCE_DB, "The microphone heard nothing.");
}

#[test]
#[ignore = "Records. Read the same text aloud while speech plays through the speakers. Needs MOVO_CAPTURE_RESULTS."]
fn records_the_text_read_over_the_computer() {
    let seconds = seconds(120);
    let [both, raw] = record_together(
        [
            ("reading-over-computer", Layout::ComputerAndMicrophone),
            ("reading-over-computer-raw", Layout::Microphone),
        ],
        seconds,
    );
    let heard = level(&raw, 0, 0..seconds);
    let kept = level(&both, 1, 0..seconds);
    report(
        "reading-over-computer",
        &[
            format!("Microphone before echo removal: {heard:.1} dBFS"),
            format!("Microphone after echo removal: {kept:.1} dBFS"),
        ],
    );
    assert!(kept > SILENCE_DB, "The microphone heard nothing.");
}

#[test]
#[ignore = "Records for an hour. Play a quiet sound without pauses through the speakers. Needs MOVO_CAPTURE_RESULTS."]
fn keeps_both_tracks_together_for_an_hour() {
    let [computer, microphone] = record_together(
        [
            ("drift-computer", Layout::Computer),
            ("drift-microphone", Layout::Microphone),
        ],
        seconds(3_600),
    )
    .map(|path| decoded(&path, 0, OFFSET_RATE));
    let last = computer.len().min(microphone.len()) - OFFSET_WINDOW - 2 * MAX_OFFSET;
    let starts = (0..OFFSET_POINTS).map(|point| last * point / (OFFSET_POINTS - 1));
    let offsets: Vec<(usize, f64)> = starts
        .map(|start| (start, offset_ms(&computer, &microphone, start)))
        .collect();
    let drift = offsets[OFFSET_POINTS - 1].1 - offsets[0].1;
    let mut lines: Vec<String> = offsets
        .iter()
        .map(|(start, offset)| {
            let second = start / OFFSET_RATE;
            format!("At {second} s the microphone is {offset:.1} ms behind the computer")
        })
        .collect();
    lines.push(format!("Drift: {drift:.1} ms, less than 20 ms is needed"));
    report("drift", &lines);
    assert!(drift.abs() < 20.0);
}

#[test]
#[ignore = "Records. Play a steady tone in another application. Needs MOVO_CAPTURE_RESULTS."]
fn opening_the_microphone_does_not_lower_another_application() {
    let half = seconds(20) / 2;
    let computer = Take::open("volume-computer", Layout::Computer);
    computer.encoder.begin(platform::clock()).unwrap();
    keep_recording(std::slice::from_ref(&computer), half);
    let microphone = Take::open("volume-microphone", Layout::Microphone);
    microphone.encoder.begin(platform::clock()).unwrap();
    let takes = [computer, microphone];
    keep_recording(&takes, half);
    let stopped = platform::clock();
    let [computer, _] = takes.map(|take| take.finish(stopped));
    let before = level(&computer, 0, 1..half - 1);
    let after = level(&computer, 0, half + 2..2 * half);
    report(
        "volume",
        &[
            format!("Before the microphone opened: {before:.1} dBFS"),
            format!("While it was open: {after:.1} dBFS, at most 1 dB lower is allowed"),
        ],
    );
    assert!(before > SILENCE_DB, "The application played nothing.");
    assert!(before - after < 1.0);
}

#[test]
#[ignore = "Turn off microphone access for desktop apps in the system settings first. Needs MOVO_CAPTURE_RESULTS."]
fn reports_a_microphone_that_the_system_does_not_allow() {
    let (sender, _messages) = std::sync::mpsc::sync_channel(sink::QUEUED_MESSAGES);
    let sink = sink::Sink::new(sender, Input::Microphone, Default::default());
    let opened = platform::request_microphone()
        .and_then(|()| Microphone::open(chosen_microphone(), sink).map(Microphone::stop));
    report("access-off", &[format!("Opening gave: {opened:?}")]);
    assert_eq!(opened, Err(CaptureError::MicrophoneDenied));
}
