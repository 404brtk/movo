use super::{fake_stream::FakeStream, sink::Sink, *};

fn fake(stream: &FakeStream) -> Box<dyn Stream> {
    Box::new(stream.clone())
}

fn microphone(stream: &FakeStream, sink: Sink) -> Result<Microphone, CaptureError> {
    let stream = stream.clone();
    Microphone::supervised(sink, move |_| Ok(fake(&stream)))
}

struct Fixture {
    captures: Captures,
    computer: FakeStream,
    microphone: FakeStream,
    path: PathBuf,
    _directory: tempfile::TempDir,
}

impl Drop for Fixture {
    fn drop(&mut self) {
        self.captures.discard_all();
    }
}

fn recording() -> Fixture {
    let directory = tempfile::tempdir().unwrap();
    let path = directory.path().join("capture.m4a");
    let encoder =
        Encoder::start(Path::new("ffmpeg"), &path, Layout::ComputerAndMicrophone).unwrap();
    let [computer, voice] = [FakeStream::default(), FakeStream::default()];
    let streams = Streams::open(
        Some(|| microphone(&voice, encoder.sink(Input::Microphone))),
        Some(|| Ok(fake(&computer))),
    )
    .unwrap();
    encoder.begin(platform::clock()).unwrap();
    let captures = Captures::new(directory.path().join("captures")).unwrap();
    *captures.phase.lock().unwrap() = Phase::Recording(Box::new(Recording {
        details: Details {
            id: "capture".into(),
            title: "Call".into(),
            kind: Kind::System,
            source: None,
            started_at: 1,
            transcribe: false,
            tag_ids: Vec::new(),
            pauses_playback: true,
        },
        path: path.clone(),
        streams,
        encoder,
        microphone: Some(MicrophoneStatus {
            muted: false,
            connected: true,
        }),
    }));
    Fixture {
        captures,
        computer,
        microphone: voice,
        path,
        _directory: directory,
    }
}

fn with_recording<T>(captures: &Captures, check: impl FnOnce(&mut Recording) -> T) -> T {
    match &mut *captures.phase.lock().unwrap() {
        Phase::Recording(recording) => check(recording),
        _ => panic!("The capture is not recording"),
    }
}

fn microphone_status(captures: &Captures) -> MicrophoneStatus {
    with_recording(captures, |recording| recording.microphone.unwrap())
}

#[test]
fn a_computer_stream_that_cannot_open_closes_the_microphone() {
    let (sender, _) = std::sync::mpsc::sync_channel(sink::QUEUED_MESSAGES);
    let sink = Sink::new(sender, Input::Microphone, Default::default());
    let voice = FakeStream::default();
    let opened = Streams::open(
        Some(|| microphone(&voice, sink)),
        Some(|| Err(CaptureError::Failed("unavailable".into()))),
    );
    assert_eq!(
        opened.err(),
        Some(CaptureError::Failed("unavailable".into()))
    );
    assert!(voice.stopped());
}

#[test]
fn a_microphone_that_cannot_open_keeps_the_computer_stream_closed() {
    let opened = Streams::open(
        Some(|| Err(CaptureError::MicrophoneDenied)),
        Some(|| -> Result<Box<dyn Stream>, CaptureError> { panic!("The computer stream opened") }),
    );
    assert_eq!(opened.err(), Some(CaptureError::MicrophoneDenied));
}

#[test]
fn a_capture_outlives_its_microphone_but_not_its_computer_stream() {
    let fixture = recording();
    fixture.microphone.end();
    with_recording(&fixture.captures, |recording| {
        assert!(!recording.ended());
        assert!(!recording.refresh_connection());
    });
    thread::sleep(Duration::from_millis(1_100));
    assert!(with_recording(
        &fixture.captures,
        Recording::refresh_connection
    ));
    assert!(!microphone_status(&fixture.captures).connected);
    assert!(!with_recording(&fixture.captures, |recording| recording.ended()));

    fixture.computer.end();
    assert!(with_recording(&fixture.captures, |recording| recording.ended()));
    fixture.captures.discard_all();
    assert!(!fixture.path.exists());
}

#[test]
fn muting_is_part_of_the_status_and_quitting_closes_every_stream() {
    let fixture = recording();
    fixture.captures.mute_microphone(true).unwrap();
    assert!(microphone_status(&fixture.captures).muted);
    fixture.captures.mute_microphone(false).unwrap();
    assert!(!microphone_status(&fixture.captures).muted);
    fixture.captures.discard_all();
    assert!(!fixture.captures.active());
    assert!(fixture.computer.stopped() && fixture.microphone.stopped());
    assert!(!fixture.path.exists());
}

#[test]
fn a_capture_that_lost_sound_reports_it_and_keeps_its_file() {
    let fixture = recording();
    let format = sink::Format {
        rate: 48_000,
        channels: 1,
    };
    with_recording(&fixture.captures, |recording| {
        let sink = recording.encoder.sink(Input::Microphone);
        while sink
            .push_at(platform::clock(), format, vec![0.0; 4_800])
            .is_ok()
        {}
        assert!(recording.ended());
    });
    let recording = fixture.captures.advance(saving_recording).unwrap();
    recording.encoder.end_at(platform::clock());
    let (recorded, encoded) = recording.finish();
    assert!(recorded.is_err());
    assert_eq!(encoded, Ok(()));
    assert!(fixture.path.exists());
}
