//! Deterministic pigment and paper operations for simulated marks.
#![cfg_attr(not(target_arch = "wasm32"), allow(dead_code))]
mod bristles;
mod media;
mod paper;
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

/// The ABI describes only numeric planes. Pointers are never persisted in a log.
#[no_mangle]
pub extern "C" fn abi() -> u32 {
    1
}

/// Ten bands spaced 30 nm apart. Keep binary64 order and JavaScript tie
/// behavior at the display boundary. Rust does not fuse multiply-adds.
const BASIS: [[f64; 10]; 3] = [
    [0., 0., 0., 0., 0.04, 0.28, 0.78, 1., 1., 1.],
    [0., 0., 0.08, 0.44, 0.8, 0.72, 0.22, 0., 0., 0.],
    [1., 1., 0.92, 0.56, 0.16, 0., 0., 0., 0., 0.],
];
fn dot(a: &[f64; 10], b: &[f64; 10]) -> f64 {
    a.iter().zip(b).map(|(x, y)| x * y).sum()
}
fn absorption(rgb: u32) -> [f64; 10] {
    let channels = [16, 8, 0].map(|shift| {
        let v = ((rgb >> shift) & 255u32) as f64 / 255.;
        if v <= 0.04045 {
            v / 12.92
        } else {
            ((v + 0.055) / 1.055).powf(2.4)
        }
    });
    std::array::from_fn(|k| {
        let r = (0..3)
            .map(|i| channels[i] * BASIS[i][k])
            .sum::<f64>()
            .clamp(0.004, 0.996);
        (1. - r) * (1. - r) / (2. * r)
    })
}
#[no_mangle]
pub extern "C" fn mix(left: u32, right: u32, w: f64) -> u32 {
    if w <= 0. {
        return left;
    }
    if w >= 1. {
        return right;
    }
    let [[a, b, c], [d, e, f], [g, h, i]] = BASIS.map(|r| BASIS.map(|s| dot(&r, &s)));
    let det = a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g);
    let inverse = [
        [e * i - f * h, c * h - b * i, b * f - c * e],
        [f * g - d * i, a * i - c * g, c * d - a * f],
        [d * h - e * g, b * g - a * h, a * e - b * d],
    ];
    let (first, second) = (absorption(left), absorption(right));
    let bands = std::array::from_fn(|k| {
        let v = first[k] * (1. - w) + second[k] * w;
        1. + v - (v * v + 2. * v).sqrt()
    });
    inverse.iter().fold(0, |acc, row| {
        let dual = std::array::from_fn(|k| (0..3).map(|j| row[j] / det * BASIS[j][k]).sum());
        let linear = dot(&dual, &bands).clamp(0., 1.);
        let srgb = if linear <= 0.0031308 {
            linear * 12.92
        } else {
            1.055 * linear.powf(1. / 2.4) - 0.055
        };
        (acc << 8) | (srgb * 255.).round() as u32
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn no_ink_does_not_deposit() {
        let mut input = vec![0; N + HEADER];
        input[..HEADER].fill(255);
        let mut out = vec![255; N];
        texture(&input, &mut out);
        assert!(out.iter().all(|v| *v == 0));
    }
    #[test]
    fn endpoints_and_symmetry() {
        assert_eq!(mix(1, 2, 1.), 2);
        assert_eq!(mix(1, 2, 0.), 1);
        assert_eq!(mix(0xff0000, 0x0000ff, 0.25), mix(0x0000ff, 0xff0000, 0.75));
    }
}
