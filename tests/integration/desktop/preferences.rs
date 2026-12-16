use super::*;

#[test]
fn update_exit_saves_geometry_only_while_remembering_the_window() {
    let temp = tempfile::tempdir().unwrap();
    let settings = Settings::load(temp.path().to_owned()).unwrap();
    let file = settings.window_file();
    settings.finish_window(|flags| {
        assert!(flags.contains(StateFlags::SIZE | StateFlags::POSITION | StateFlags::MAXIMIZED));
        fs::write(&file, "{}").unwrap();
    });
    assert!(file.exists());
    settings
        .save(Preferences {
            remember_window: false,
            ..Preferences::default()
        })
        .unwrap();
    settings.finish_window(|_| panic!("Window state should not be saved"));
    assert!(!file.exists());
}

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
                check_updates: false,
            })
            .unwrap();
        let restored = load();
        assert_eq!(restored.language(), Language::Pl);
        let saved = restored.preferences.lock().unwrap().window;
        assert_eq!(saved.close_action, action);
        assert!(!saved.remember_window);
        assert!(!saved.check_updates);
    }
    temp.close().unwrap();
    assert!(settings.save(initial).is_err());
    assert_eq!(
        settings.preferences.lock().unwrap().window.close_action,
        CloseAction::Quit
    );
}

#[test]
fn preferences_saved_before_update_checks_existed_enable_them() {
    let temp = tempfile::tempdir().unwrap();
    std::fs::write(
        temp.path().join("desktop.json"),
        r#"{"closeAction":"minimize","rememberWindow":false,"language":"pl"}"#,
    )
    .unwrap();
    let settings = Settings::load(temp.path().to_owned()).unwrap();
    let saved = settings.preferences.lock().unwrap().window;
    assert_eq!(saved.close_action, CloseAction::Minimize);
    assert!(!saved.remember_window);
    assert!(saved.check_updates);
    assert_eq!(settings.language(), Language::Pl);
}

#[test]
fn a_remembered_close_choice_keeps_the_other_window_preferences() {
    let temp = tempfile::tempdir().unwrap();
    let settings = Settings::load(temp.path().to_owned()).unwrap();
    settings
        .save(Preferences {
            close_action: CloseAction::Ask,
            remember_window: false,
            ..Preferences::default()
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
