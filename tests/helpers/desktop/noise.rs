pub fn noise(seed: u32) -> impl Iterator<Item = f32> {
    std::iter::successors(Some(next(seed)), |random| Some(next(*random)))
        .map(|random| (random >> 16) as f32 / 32_768.0 - 1.0)
}

fn next(random: u32) -> u32 {
    random.wrapping_mul(1_664_525).wrapping_add(1_013_904_223)
}
