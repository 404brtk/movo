use super::*;
use crate::capture::sink::Input;
use base64::{Engine, engine::general_purpose::STANDARD};

fn decoded(url: &str) -> png::Reader<std::io::Cursor<Vec<u8>>> {
    let encoded = url
        .strip_prefix("data:image/png;base64,")
        .expect("a PNG data URL");
    png::Decoder::new(std::io::Cursor::new(STANDARD.decode(encoded).unwrap()))
        .read_info()
        .unwrap()
}

#[test]
fn extracts_an_executable_icon_as_a_transparent_png() {
    let explorer = format!("{}\\explorer.exe", std::env::var("SystemRoot").unwrap());
    let mut reader = decoded(&icon(&explorer).expect("Explorer has an icon"));
    let mut rgba = vec![0; reader.output_buffer_size().unwrap()];
    let frame = reader.next_frame(&mut rgba).unwrap();
    assert_eq!((frame.width, frame.height), (32, 32));
    assert_eq!(frame.color_type, png::ColorType::Rgba);
    let alpha: Vec<u8> = rgba
        .as_chunks::<4>()
        .0
        .iter()
        .map(|pixel| pixel[3])
        .collect();
    assert!(alpha.contains(&0) && alpha.contains(&u8::MAX));
}

#[test]
fn reports_no_icon_for_a_file_without_one() {
    let directory = tempfile::tempdir().unwrap();
    let plain = directory.path().join("plain.txt");
    std::fs::write(&plain, "no icon").unwrap();
    assert_eq!(icon(&plain.to_string_lossy()), None);
}

#[test]
fn identifies_an_application_by_its_process_and_start_time() {
    let own = std::process::id();
    let id = application_id(own).expect("movo can read its own start time");
    assert_eq!(application_process(&id), Ok(own));
    let (_, started) = id.split_once('@').unwrap();
    let restarted = format!("{own}@{}", started.parse::<u64>().unwrap() + 1);
    assert!(application_process(&restarted).is_err());
    assert!(application_process(&own.to_string()).is_err());
}

#[test]
#[ignore = "Requires Windows process loopback and an audio output. Plays a quiet test tone."]
fn captures_a_test_tone_from_its_own_process() {
    use crate::capture::{encoder::Encoder, mixer::Layout};
    use windows::Win32::Media::Audio::{PlaySoundW, SND_FILENAME, SND_NODEFAULT, SND_SYNC};

    let directory = tempfile::tempdir().unwrap();
    let tone = directory.path().join("tone.wav");
    let status = std::process::Command::new("ffmpeg")
        .args([
            "-v",
            "error",
            "-f",
            "lavfi",
            "-i",
            "sine=frequency=440:duration=0.4",
            "-af",
            "volume=0.05",
        ])
        .arg(&tone)
        .status()
        .unwrap();
    assert!(status.success());
    let tone = HSTRING::from(tone.as_os_str());
    let _com = Com::initialize().unwrap();
    audio::playing_processes().unwrap();
    AudioStream::open(&Source::System).unwrap();
    let output = directory.path().join("capture.m4a");
    let encoder = Encoder::start(Path::new("ffmpeg"), &output, Layout::Computer).unwrap();
    let target = Target::Application(application_id(std::process::id()).unwrap());
    let stream = start(target, encoder.sink(Input::Computer)).unwrap();
    encoder.begin(clock()).unwrap();
    let played = unsafe { PlaySoundW(&tone, None, SND_FILENAME | SND_NODEFAULT | SND_SYNC) };
    thread::sleep(Duration::from_millis(150));
    let stopped = clock();
    encoder.end_at(stopped);
    stream.stop().unwrap();
    assert!(played.as_bool());
    encoder.finish().unwrap();
    let decoded = std::process::Command::new("ffmpeg")
        .args(["-v", "error", "-i"])
        .arg(output)
        .args(["-f", "f32le", "-ac", "1", "-ar", "48000", "-"])
        .output()
        .unwrap();
    assert!(decoded.status.success());
    let samples = samples_from_le_bytes(&decoded.stdout);
    let power = |frequency: f32| {
        let step = std::f32::consts::TAU * frequency / 48_000.0;
        let (mut real, mut imaginary) = (0.0, 0.0);
        for (index, sample) in samples.iter().enumerate() {
            let (sin, cos) = (index as f32 * step).sin_cos();
            real += sample * cos;
            imaginary += sample * sin;
        }
        real * real + imaginary * imaginary
    };
    assert!(power(440.0) > 10.0 * power(400.0).max(power(480.0)));
}

#[test]
fn a_microphone_that_does_not_exist_is_missing_before_anything_records() {
    let (sender, _receiver) = mpsc::sync_channel(1);
    let sink = Sink::new(sender, Input::Microphone, Arc::default());
    let opened = start_microphone(Some("{0.0.1.00000000}.{missing}"), sink);
    assert_eq!(opened.err(), Some(CaptureError::MicrophoneMissing));
}
