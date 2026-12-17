use super::*;
use base64::{Engine, engine::general_purpose::STANDARD};

fn decoded(url: &str) -> png::Reader<std::io::Cursor<Vec<u8>>> {
    let encoded = url
        .strip_prefix("data:image/png;base64,")
        .expect("a PNG data URL");
    png::Decoder::new(std::io::Cursor::new(STANDARD.decode(encoded).unwrap()))
        .read_info()
        .unwrap()
}

#[test]
fn extracts_an_executable_icon_as_a_transparent_png() {
    let explorer = format!("{}\\explorer.exe", std::env::var("SystemRoot").unwrap());
    let mut reader = decoded(&icon(&explorer).expect("Explorer has an icon"));
    let mut rgba = vec![0; reader.output_buffer_size().unwrap()];
    let frame = reader.next_frame(&mut rgba).unwrap();
    assert_eq!((frame.width, frame.height), (32, 32));
    assert_eq!(frame.color_type, png::ColorType::Rgba);
    let alpha: Vec<u8> = rgba
        .as_chunks::<4>()
        .0
        .iter()
        .map(|pixel| pixel[3])
        .collect();
    assert!(alpha.contains(&0) && alpha.contains(&u8::MAX));
}

#[test]
fn reports_no_icon_for_a_file_without_one() {
    let directory = tempfile::tempdir().unwrap();
    let plain = directory.path().join("plain.txt");
    std::fs::write(&plain, "no icon").unwrap();
    assert_eq!(icon(&plain.to_string_lossy()), None);
}

#[test]
fn identifies_an_application_by_its_process_and_start_time() {
    let own = std::process::id();
    let id = application_id(own).expect("movo can read its own start time");
    assert_eq!(application_process(&id), Ok(own));
    let (_, started) = id.split_once('@').unwrap();
    let restarted = format!("{own}@{}", started.parse::<u64>().unwrap() + 1);
    assert!(application_process(&restarted).is_err());
    assert!(application_process(&own.to_string()).is_err());
}
