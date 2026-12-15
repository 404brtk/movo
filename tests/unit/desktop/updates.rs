use super::*;

#[test]
fn download_progress_is_a_bounded_whole_percent() {
    assert_eq!(percent(0, 200), 0);
    assert_eq!(percent(199, 200), 99);
    assert_eq!(percent(200, 200), 100);
    assert_eq!(percent(300, 200), 100);
    assert_eq!(percent(10, 0), 0);
    assert_eq!(percent(usize::MAX, u64::MAX), 100);
}
