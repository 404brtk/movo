use super::*;

#[test]
fn only_selected_files_get_tokens_and_an_invalid_batch_registers_nothing() {
    let mut files = Files::default();
    let path = std::env::current_exe().unwrap();
    let folder = path.parent().unwrap().to_path_buf();
    assert!(files.select(vec![path.clone(), folder]).is_err());
    assert!(files.selected.is_empty());
    let selected = files.select(vec![path.clone(), path.clone()]).unwrap();
    assert_ne!(selected[0].token, selected[1].token);
    assert_eq!(files.selected[&selected[0].token], path);
    assert_eq!(selected[0].size, path.metadata().unwrap().len());
    assert!(!files.selected.contains_key(path.to_str().unwrap()));
}
