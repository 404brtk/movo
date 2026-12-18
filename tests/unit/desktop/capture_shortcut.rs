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

#[derive(Default)]
struct TestBindings {
    active: std::cell::RefCell<Option<String>>,
    taken: Option<&'static str>,
    release_failed: bool,
}

impl Bindings for TestBindings {
    fn bind(&self, keys: Option<&str>) -> Availability {
        if keys.is_some() && self.taken == keys {
            return Availability::Taken;
        }
        self.active.replace(keys.map(str::to_owned));
        Availability::Ready
    }

    fn release(&self, keys: Option<&str>) -> Result<(), Value> {
        if self.release_failed {
            return Err(capture::failure("captureShortcutRelease"));
        }
        assert_eq!(self.active.borrow().as_deref(), keys);
        self.active.replace(None);
        Ok(())
    }
}

#[test]
fn reports_a_shortcut_claimed_by_another_app_while_paused() {
    let mut bindings = TestBindings::default();
    let keys = Some("Control+KeyR");
    let mut state = bindings.bind(keys);
    state.pause(&bindings, keys, true).unwrap();
    bindings.taken = keys;
    state.pause(&bindings, keys, false).unwrap();
    assert_eq!(state, Availability::Taken);
    assert!(bindings.active.borrow().is_none());
}

#[test]
fn keeps_the_previous_binding_when_release_or_registration_fails() {
    let old = Some("Control+KeyR");
    let next = Some("Control+KeyT");
    for release_failed in [true, false] {
        let bindings = TestBindings {
            release_failed,
            taken: next,
            ..Default::default()
        };
        let mut state = bindings.bind(old);
        let error = state
            .replace(&bindings, old, next, || panic!("must not save"))
            .unwrap_err();
        assert_eq!(
            error["code"],
            if release_failed {
                "captureShortcutRelease"
            } else {
                "captureShortcutTaken"
            }
        );
        assert_eq!(state, Availability::Ready);
        assert_eq!(bindings.active.borrow().as_deref(), old);
    }
}

#[test]
fn restores_the_previous_shortcut_when_saving_fails() {
    let bindings = TestBindings::default();
    let old = Some("Control+KeyR");
    let mut state = bindings.bind(old);
    let error = state
        .replace(&bindings, old, Some("Control+KeyT"), || {
            Err(std::io::ErrorKind::PermissionDenied.into())
        })
        .unwrap_err();
    assert_eq!(error["code"], "captureShortcutSave");
    assert_eq!(bindings.active.borrow().as_deref(), old);
    assert_eq!(state, Availability::Ready);
}
