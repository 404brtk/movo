use super::*;

#[test]
fn silent_packets_preserve_frame_count_without_reading_a_buffer() {
    let flags = AUDCLNT_BUFFERFLAGS_SILENT.0 as u32;
    let packet = unsafe { Packet::copy_from_buffer(ptr::null(), 3, flags, 123) }.unwrap();
    assert_eq!(packet.samples, [0.0; 6]);
    assert_eq!(packet.timestamp, Some(123));
}

#[test]
fn invalid_timestamps_do_not_discard_stereo_samples() {
    let samples = [0.125_f32, -0.5, 0.75, 0.0];
    let flags = AUDCLNT_BUFFERFLAGS_TIMESTAMP_ERROR.0 as u32;
    let packet =
        unsafe { Packet::copy_from_buffer(samples.as_ptr().cast(), 2, flags, 456) }.unwrap();
    assert_eq!(packet.samples, samples);
    assert_eq!(packet.timestamp, None);
}

#[test]
fn missing_audio_data_is_an_error_unless_marked_silent() {
    assert!(unsafe { Packet::copy_from_buffer(ptr::null(), 1, 0, 0) }.is_err());
}
