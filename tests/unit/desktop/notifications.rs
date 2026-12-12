use super::*;

#[test]
fn only_background_windows_with_notifications_enabled_send_banners() {
    assert!(!should_notify(true, true, true, false));
    assert!(!should_notify(false, false, false, true));
    assert!(should_notify(true, true, false, false));
    assert!(should_notify(true, false, true, false));
    assert!(should_notify(true, true, true, true));
}
