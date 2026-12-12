use super::*;

#[test]
fn only_a_valid_ready_message_can_select_the_port() {
    assert_eq!(
        read_port(&mut &b"log\nMOVO_READY 4310\n"[..]).unwrap(),
        4310
    );
    for invalid in [
        "MOVO_READY 0",
        "MOVO_READY 65536",
        "MOVO_READY 4310/other",
        "log MOVO_READY 4310",
    ] {
        assert!(read_port(&mut invalid.as_bytes()).is_err());
    }
}

#[test]
fn startup_failures_show_localized_guidance_without_raw_diagnostics() {
    let pl = crate::language::Language::Pl.messages();
    let en = crate::language::Language::En.messages();
    for (code, polish, english) in [
        ("libraryBusy", "Inna instancja", "Another instance"),
        ("portBusy", "Port lokalny", "The local port"),
        (
            "configuration",
            "Sprawdź ustawienia",
            "Check the local service",
        ),
        ("unknown", "Nie udało się", "Could not start"),
    ] {
        let output = format!("MOVO_STARTUP_ERROR {code}\nprivate diagnostic\n");
        let error = read_port(&mut output.as_bytes()).unwrap_err();
        assert!(error.to_string().contains("private diagnostic"));
        assert!(error.message(pl).starts_with(polish));
        assert!(error.message(en).starts_with(english));
        assert!(!error.message(pl).contains("private diagnostic"));
    }
}
