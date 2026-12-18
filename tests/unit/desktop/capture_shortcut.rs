use super::*;

#[test]
fn accepts_shortcuts_with_a_command_modifier_and_one_key() {
    for keys in [
        "Control+Alt+Shift+KeyR",
        "Super+Shift+Digit1",
        "Alt+F9",
        "CommandOrControl+Shift+KeyR",
    ] {
        assert!(parse(keys).is_some(), "{keys}");
    }
}

#[test]
fn rejects_shortcuts_that_would_swallow_typing_or_cannot_be_read() {
    for keys in [
        "KeyR",
        "Shift+KeyR",
        "Control+Alt",
        "Control+KeyR+KeyT",
        "",
        "Control+Nope",
    ] {
        assert!(parse(keys).is_none(), "{keys}");
    }
}
