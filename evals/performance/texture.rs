//! Opt-in measurement of the 640 × 288 charcoal/tooth pass on simulated studies.
//! Binary input: seed (u32 little endian), dry, smudge, rough (u8), one raw plane.
//! Output: one equally sized plane. No filesystem, allocator shared with JS or dependencies.
const W: usize = 640;
const H: usize = 288;
const N: usize = W * H;
const HEADER: usize = 7;
const RINGS: [&[(i32, i32)]; 3] = [
    &[
        (-1, 0),
        (1, 0),
        (0, -1),
        (0, 1),
        (-1, -1),
        (1, -1),
        (-1, 1),
        (1, 1),
    ],
    &[
        (-2, 0),
        (2, 0),
        (0, -2),
        (0, 2),
        (-2, -1),
        (2, 1),
        (-1, 2),
        (1, -2),
    ],
    &[(-3, 0), (3, 0), (0, -3), (0, 3), (-3, 1), (3, -1)],
];

fn grain(x: i32, y: i32, seed: u32) -> u32 {
    let v = (x as u32)
        .wrapping_mul(374761393)
        .wrapping_add((y as u32).wrapping_mul(668265263))
        .wrapping_add(seed.wrapping_mul(1442695041));
    let v = (v ^ (v >> 13)).wrapping_mul(1274126177);
    // floor(255 * n / (2^32 - 1)), without floating-point contraction.
    (v ^ (v >> 16)) / (u32::MAX / 255)
}

fn texture(input: &[u8], out: &mut [u8]) {
    let seed = u32::from_le_bytes(input[..4].try_into().unwrap());
    let (dry, smudge, rough) = (input[4] as u32, input[5] as u32, input[6] as u32);
    let base = &input[HEADER..];
    out.copy_from_slice(base);
    if smudge > 0 {
        let rings = 1 + usize::from(smudge > 80) + usize::from(smudge > 165);
        for (i, &ink) in base.iter().enumerate() {
            if ink <= 20 {
                continue;
            }
            let (x, y) = ((i % W) as i32, (i / W) as i32);
            if x > 0
                && x < W as i32 - 1
                && y > 0
                && y < H as i32 - 1
                && base[i - 1] >= ink
                && base[i + 1] >= ink
                && base[i - W] >= ink
                && base[i + W] >= ink
            {
                continue;
            }
            for (d, &taps) in RINGS.iter().take(rings).enumerate() {
                for &(dx, dy) in taps {
                    let (a, b) = (x + dx, y + dy);
                    if !(0..W as i32).contains(&a) || !(0..H as i32).contains(&b) {
                        continue;
                    }
                    let k = b as usize * W + a as usize;
                    if base[k] >= ink {
                        continue;
                    }
                    let dust = grain(a, b, seed.wrapping_add(19));
                    if dust > 135 - smudge / 3 {
                        let clump = grain(a >> 1, b >> 1, seed.wrapping_add(43));
                        let powder =
                            ink as u32 * smudge * (dust + clump) / (510 * 255 * (d as u32 + 2));
                        out[k] = out[k].max(powder as u8);
                    }
                }
            }
        }
    }
    for (i, byte) in out.iter_mut().enumerate() {
        let v = *byte as u32;
        if v == 0 {
            continue;
        }
        let (x, y) = ((i % W) as i32, (i / W) as i32);
        let bite = grain(x, y, seed) * dry * (305 - v) / 76000;
        let edge =
            grain(x >> 1, y >> 2, seed.wrapping_add(7)) * rough * 235u32.saturating_sub(v) / 62000;
        *byte = v.saturating_sub(bite + edge) as u8;
    }
}

#[cfg(not(target_arch = "wasm32"))]
fn main() -> std::io::Result<()> {
    use std::io::{stdin, stdout, Read, Write};
    let (mut read, mut write) = (stdin().lock(), stdout().lock());
    let (mut input, mut out) = ([0; HEADER + N], [0; N]);
    while read.read(&mut input[..1])? == 1 {
        read.read_exact(&mut input[1..])?;
        texture(&input, &mut out);
        write.write_all(&out)?;
        write.flush()?;
    }
    Ok(())
}

// One fixed, non-reentrant scratch buffer per instance. Host copies bytes in and out.
#[cfg(target_arch = "wasm32")]
mod web {
    use super::*;
    use std::cell::RefCell;
    thread_local! {
        static BUFFERS: RefCell<[u8; HEADER + 2 * N]> = const { RefCell::new([0; HEADER + 2 * N]) };
    }
    #[no_mangle]
    pub extern "C" fn buffer() -> *mut u8 {
        BUFFERS.with(|slot| slot.borrow_mut().as_mut_ptr())
    }
    #[no_mangle]
    pub extern "C" fn render() {
        BUFFERS.with(|slot| {
            let mut bytes = slot.borrow_mut();
            let (input, output) = bytes.split_at_mut(HEADER + N);
            texture(input, output);
        });
    }
}
