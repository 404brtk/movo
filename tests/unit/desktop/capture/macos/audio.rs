use super::*;

fn buffer(channels: u32, samples: &mut [f32]) -> AudioBuffer {
    AudioBuffer {
        mNumberChannels: channels,
        mDataByteSize: size_of_val(samples) as u32,
        mData: samples.as_mut_ptr().cast(),
    }
}

#[test]
fn an_interleaved_tap_is_read_after_the_inputs_of_the_output_device() {
    let mut microphone = [9.0; 2];
    let mut tap = [1.0, 2.0, 3.0, 4.0];
    let buffers = [buffer(1, &mut microphone), buffer(2, &mut tap)];
    let tapped = last(&buffers, 1);
    assert_eq!(channels(tapped), 2);
    assert_eq!(interleave(tapped), [1.0, 2.0, 3.0, 4.0]);
}

#[test]
fn a_tap_with_separate_channels_is_read_after_the_inputs_of_the_output_device() {
    let mut inputs = [[8.0; 2], [9.0; 2]];
    let [first, second] = &mut inputs;
    let mut left = [1.0, 3.0];
    let mut right = [2.0, 4.0];
    let buffers = [
        buffer(1, first),
        buffer(1, second),
        buffer(1, &mut left),
        buffer(1, &mut right),
    ];
    let tapped = last(&buffers, 2);
    assert_eq!(channels(tapped), 2);
    assert_eq!(interleave(tapped), [1.0, 2.0, 3.0, 4.0]);
}

#[test]
fn a_tap_alone_is_read_whole() {
    let mut tap = [1.0, 2.0];
    let buffers = [buffer(2, &mut tap)];
    assert_eq!(interleave(last(&buffers, 1)), [1.0, 2.0]);
}

#[test]
fn streams_of_one_microphone_are_joined_whatever_their_channels() {
    let mut stereo = [1.0, 2.0, 4.0, 5.0];
    let mut mono = [3.0, 6.0];
    let buffers = [buffer(2, &mut stereo), buffer(1, &mut mono)];
    assert_eq!(channels(&buffers), 3);
    assert_eq!(interleave(&buffers), [1.0, 2.0, 3.0, 4.0, 5.0, 6.0]);
}

#[test]
fn a_disabled_or_absent_stream_gives_no_sound() {
    let mut left = [1.0, 3.0];
    let disabled = AudioBuffer {
        mData: std::ptr::null_mut(),
        ..buffer(1, &mut [0.0; 2])
    };
    assert!(interleave(&[buffer(1, &mut left), disabled]).is_empty());
    assert!(interleave(last(&[], 2)).is_empty());
}

#[test]
fn only_a_valid_host_time_places_the_sound() {
    let mut time: AudioTimeStamp = unsafe { std::mem::zeroed() };
    time.mHostTime = 48_000;
    assert_eq!(heard_at(&time), None);
    time.mFlags = AudioTimeStampFlags::SampleHostTimeValid;
    assert_eq!(heard_at(&time), Some(since_boot(48_000)));
}
