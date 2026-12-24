use super::*;
use windows::Win32::Media::Audio::eCommunications;

#[test]
fn silent_packets_preserve_frame_count_without_reading_a_buffer() {
    let flags = AUDCLNT_BUFFERFLAGS_SILENT.0 as u32;
    let packet = unsafe { Packet::copy_from_buffer(ptr::null(), 3, 2, flags, 123) }.unwrap();
    assert_eq!(packet.samples, [0.0; 6]);
    assert_eq!(packet.timestamp, Some(Duration::from_nanos(12_300)));
}

#[test]
fn invalid_timestamps_do_not_discard_stereo_samples() {
    let samples = [0.125_f32, -0.5, 0.75, 0.0];
    let flags = AUDCLNT_BUFFERFLAGS_TIMESTAMP_ERROR.0 as u32;
    let packet =
        unsafe { Packet::copy_from_buffer(samples.as_ptr().cast(), 2, 2, flags, 456) }.unwrap();
    assert_eq!(packet.samples, samples);
    assert_eq!(packet.timestamp, None);
}

#[test]
fn tells_when_sound_was_lost_before_a_packet() {
    let after =
        |flags| unsafe { Packet::copy_from_buffer([0.5_f32].as_ptr().cast(), 1, 1, flags, 0) };
    assert!(!after(0).unwrap().follows_lost_sound);
    let lost = AUDCLNT_BUFFERFLAGS_DATA_DISCONTINUITY.0 as u32;
    assert!(after(lost).unwrap().follows_lost_sound);
}

#[test]
fn missing_audio_data_is_an_error_unless_marked_silent() {
    assert!(unsafe { Packet::copy_from_buffer(ptr::null(), 1, 1, 0, 0) }.is_err());
}

#[test]
fn tells_a_denied_and_a_missing_microphone_from_other_failures() {
    let microphone = Source::Microphone(None);
    let failure = |source: &Source, code: HRESULT| source.failure(&code.into());
    assert_eq!(
        failure(&microphone, E_ACCESSDENIED),
        CaptureError::MicrophoneDenied
    );
    for code in [MISSING, AUDCLNT_E_DEVICE_INVALIDATED] {
        assert_eq!(failure(&microphone, code), CaptureError::MicrophoneMissing);
    }
    for (source, code) in [(&microphone, E_POINTER), (&Source::System, E_ACCESSDENIED)] {
        assert!(matches!(failure(source, code), CaptureError::Failed(_)));
    }
}

#[test]
fn only_another_default_microphone_replaces_the_stream() {
    let replaced = Arc::new(AtomicBool::new(false));
    let watch: IMMNotificationClient = DefaultMicrophoneWatch {
        replaced: replaced.clone(),
    }
    .into();
    let changed = |flow, role| {
        unsafe { watch.OnDefaultDeviceChanged(flow, role, PCWSTR::null()) }.unwrap();
        replaced.load(Ordering::Relaxed)
    };
    assert!(!changed(eRender, eConsole));
    assert!(!changed(eCapture, eCommunications));
    assert!(changed(eCapture, eConsole));
}
