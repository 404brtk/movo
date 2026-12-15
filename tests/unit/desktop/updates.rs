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

#[test]
fn checks_replace_only_an_update_that_is_not_being_downloaded() {
    let ready = Download::Done(Vec::new());
    for found in [None, Some("0.2.0"), Some("0.3.0")] {
        assert!(keeps(&Download::Running, "0.2.0", found));
        assert!(keeps(&ready, "0.2.0", found));
    }
    assert!(keeps(&Download::Idle, "0.2.0", Some("0.2.0")));
    assert!(!keeps(&Download::Idle, "0.2.0", Some("0.3.0")));
    assert!(!keeps(&Download::Idle, "0.2.0", None));
}
