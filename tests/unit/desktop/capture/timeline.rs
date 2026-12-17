use super::*;

const RATE: u32 = 48_000;

fn ms(milliseconds: u64) -> Duration {
    Duration::from_millis(milliseconds)
}

#[test]
fn keeps_contiguous_and_slightly_late_chunks_together() {
    let mut timeline = Timeline::new(RATE);
    assert_eq!(timeline.place(ms(30), 480), 0);
    assert_eq!(timeline.place(ms(40), 480), 0);
    assert_eq!(timeline.place(ms(200), 480), 0);
}

#[test]
fn fills_a_silent_start_a_pause_and_a_silent_ending() {
    let mut timeline = Timeline::new(RATE);
    assert_eq!(timeline.place(ms(5_000), 480), 240_000);
    assert_eq!(timeline.place(ms(8_010), 480), 144_000);
    assert_eq!(timeline.finish(ms(9_020)), 48_000);
    assert_eq!(timeline.finish(ms(9_020)), 0);
}

#[test]
fn measures_gaps_from_the_previous_chunk_so_clock_drift_never_adds_silence() {
    let mut timeline = Timeline::new(RATE);
    let frames = 480;
    let mut start = Duration::ZERO;
    for _ in 0..100_000 {
        assert_eq!(timeline.place(start, frames), 0);
        start += Duration::from_micros(10_010);
    }
}

#[test]
fn ignores_chunks_that_arrive_before_the_previous_one_ended() {
    let mut timeline = Timeline::new(RATE);
    timeline.place(ms(1_000), 4_800);
    assert_eq!(timeline.place(ms(1_050), 480), 0);
    assert_eq!(timeline.finish(ms(1_000)), 0);
}
