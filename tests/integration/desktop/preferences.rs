use super::*;

#[test]
fn preferences_survive_restarts_and_failed_writes_do_not_change_the_active_choice() {
    let temp = tempfile::tempdir().unwrap();
    let load = || Settings::load(temp.path().to_owned()).unwrap();
    let settings = load();
    let initial = settings.preferences.lock().unwrap().window;
    settings.remember_language(Language::Pl).unwrap();
    assert_eq!(initial.close_action, CloseAction::Ask);
    assert!(initial.remember_window);
    for action in [CloseAction::Minimize, CloseAction::Quit] {
        settings
            .save(Preferences {
                close_action: action,
                remember_window: false,
            })
            .unwrap();
        let restored = load();
        assert_eq!(restored.language(), Language::Pl);
        let saved = restored.preferences.lock().unwrap().window;
        assert_eq!(saved.close_action, action);
        assert!(!saved.remember_window);
    }
    temp.close().unwrap();
    assert!(settings.save(initial).is_err());
    assert_eq!(
        settings.preferences.lock().unwrap().window.close_action,
        CloseAction::Quit
    );
}

#[test]
fn a_remembered_close_choice_keeps_the_other_window_preferences() {
    let temp = tempfile::tempdir().unwrap();
    let settings = Settings::load(temp.path().to_owned()).unwrap();
    settings
        .save(Preferences {
            close_action: CloseAction::Ask,
            remember_window: false,
        })
        .unwrap();
    settings
        .remember_close_action(CloseAction::Minimize)
        .unwrap();
    let restored = Settings::load(temp.path().to_owned()).unwrap();
    let saved = restored.preferences.lock().unwrap().window;
    assert_eq!(saved.close_action, CloseAction::Minimize);
    assert!(!saved.remember_window);
}
