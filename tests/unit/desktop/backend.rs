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
