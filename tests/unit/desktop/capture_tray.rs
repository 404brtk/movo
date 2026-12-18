use super::*;

fn pixel(rgba: &[u8], width: u32, x: u32, y: u32) -> &[u8] {
    let start = ((y * width + x) * 4) as usize;
    &rgba[start..start + 4]
}

#[test]
fn paints_an_opaque_red_dot_in_the_corner_with_a_clear_gap_and_keeps_the_rest() {
    let size = 64;
    let icon = [10, 20, 30, 255].repeat((size * size) as usize);
    let painted = with_recording_dot(&icon, size, size);
    assert_eq!(painted.len(), icon.len());
    let dot_center = size - (size as f32 * 0.28) as u32;
    assert_eq!(
        pixel(&painted, size, dot_center, dot_center),
        [229, 72, 77, 255]
    );
    assert_eq!(pixel(&painted, size, 2, 2), [10, 20, 30, 255]);
    let gap = dot_center - (size as f32 * 0.29) as u32;
    assert_eq!(pixel(&painted, size, gap, dot_center)[3], 0);
}

#[test]
fn keeps_transparent_areas_transparent_outside_the_dot() {
    let size = 32;
    let painted = with_recording_dot(&vec![0; (size * size * 4) as usize], size, size);
    assert_eq!(pixel(&painted, size, 1, 1), [0, 0, 0, 0]);
    assert_eq!(pixel(&painted, size, 24, 24)[3], 255);
}

#[test]
fn formats_the_menu_bar_timer_like_a_clock() {
    assert_eq!(elapsed(0), "0:00");
    assert_eq!(elapsed(65), "1:05");
    assert_eq!(elapsed(3600 + 61), "1:01:01");
}
