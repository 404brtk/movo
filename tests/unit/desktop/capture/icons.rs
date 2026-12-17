use super::*;

fn entry(kind: &[u8; 4], data: &[u8]) -> Vec<u8> {
    [kind, &(data.len() as u32 + 8).to_be_bytes()[..], data].concat()
}

fn icns(entries: &[Vec<u8>]) -> Vec<u8> {
    let body = entries.concat();
    [b"icns", &(body.len() as u32 + 8).to_be_bytes()[..], &body].concat()
}

#[test]
fn picks_the_preferred_png_entry_of_an_icns_file() {
    let small = [PNG_SIGNATURE, b"small"].concat();
    let retina = [PNG_SIGNATURE, b"retina"].concat();
    let file = icns(&[
        entry(b"ic07", &small),
        entry(b"ic11", &retina),
        entry(b"TOC ", b"listing"),
    ]);
    assert_eq!(icns_png(&file), Some(&retina[..]));
}

#[test]
fn skips_entries_that_are_not_png() {
    let png = [PNG_SIGNATURE, b"large"].concat();
    let file = icns(&[entry(b"ic11", b"\0\0\0\x0cjP  "), entry(b"ic12", &png)]);
    assert_eq!(icns_png(&file), Some(&png[..]));
    assert_eq!(icns_png(&icns(&[entry(b"ic11", b"jpeg 2000")])), None);
}

#[test]
fn rejects_truncated_or_foreign_files() {
    let png = [PNG_SIGNATURE, b"icon"].concat();
    let mut truncated = icns(&[entry(b"ic11", &png)]);
    truncated.truncate(truncated.len() - 2);
    assert_eq!(icns_png(&truncated), None);
    assert_eq!(icns_png(b"\x89PNG"), None);
    assert_eq!(icns_png(&[]), None);
}

#[test]
fn encodes_small_icons_as_data_urls_and_caches_each_lookup() {
    assert_eq!(
        data_url("image/png", b"icon").as_deref(),
        Some("data:image/png;base64,aWNvbg==")
    );
    assert_eq!(data_url("image/png", &vec![0; MAX_ICON_BYTES + 1]), None);
    let key = format!("test-{}", uuid::Uuid::new_v4());
    assert_eq!(cached(&key, || Some("first".into())), Some("first".into()));
    assert_eq!(
        cached(&key, || unreachable!("a cached icon is not loaded again")),
        Some("first".into())
    );
}
