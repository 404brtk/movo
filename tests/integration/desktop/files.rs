use super::*;

#[test]
fn suggestions_keep_unicode_but_cannot_select_a_path_or_another_extension() {
    assert_eq!(suggestion("../Próba: 1.exe", "txt"), "_Próba_ 1.txt");
    assert_eq!(suggestion(".wav", "wav"), "movo.wav");
    let name = suggestion(&"語".repeat(300), "srt");
    assert!(name.ends_with(".srt"));
    assert!(name.len() <= 204);
}

#[test]
fn a_failed_export_preserves_the_previous_file_and_discards_partial_output() {
    let directory = tempfile::tempdir().unwrap();
    let path = directory.path().join("Próba.txt");
    std::fs::write(&path, "original").unwrap();
    let result = write_atomic(&path, |file| {
        file.write_all(b"partial")?;
        Err(io::Error::other("write failed"))
    });
    assert!(result.is_err());
    assert_eq!(std::fs::read_to_string(&path).unwrap(), "original");
    assert_eq!(directory.path().read_dir().unwrap().count(), 1);
    write_atomic(&path, |file| file.write_all(b"complete")).unwrap();
    assert_eq!(std::fs::read_to_string(&path).unwrap(), "complete");
}
