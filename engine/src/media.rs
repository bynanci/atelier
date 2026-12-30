//! Gaussian smoothing of the three structure tensor components.
//! Applies only to the downsampled analysis grid, never to a user bitmap.
//! These are the normalized binary64 weights for sigma=2, radius=5 in v4.
const KERNEL: [f64; 11] = [
    0.008812229292562283,
    0.027143577143479366,
    0.06511405659938266,
    0.12164907301380959,
    0.17699835683135567,
    0.2005654142388208,
    0.17699835683135567,
    0.12164907301380959,
    0.06511405659938266,
    0.027143577143479366,
    0.008812229292562283,
];

fn size(w: usize, h: usize) -> Option<usize> {
    if (1..=128).contains(&w) && (1..=128).contains(&h) {
        Some(2 * w * h)
    } else {
        None
    }
}

fn gaussian(w: usize, h: usize, field: &mut [f64]) -> bool {
    if size(w, h) != Some(field.len()) {
        return false;
    }
    let (data, work) = field.split_at_mut(w * h);
    for y in 0..h {
        let start = y * w;
        for x in 0..w {
            let mut total = 0.;
            for (tap, weight) in KERNEL.iter().enumerate() {
                let col = (x + tap).saturating_sub(5).min(w - 1);
                total += data[start + col] * weight;
            }
            work[start + x] = total;
        }
    }
    // Hoist vertical edge extension out of the innermost loop. Preserve
    // the summation order of all eleven contributions at every grid cell.
    data.fill(0.);
    for y in 0..h {
        for (tap, weight) in KERNEL.iter().enumerate() {
            let row = (y + tap).saturating_sub(5).min(h - 1);
            for x in 0..w {
                data[y * w + x] += work[row * w + x] * weight;
            }
        }
    }
    true
}

#[cfg(target_arch = "wasm32")]
mod api {
    use super::{gaussian, size};
    use std::cell::RefCell;
    thread_local! {static FIELD:RefCell<Vec<f64>>=const{RefCell::new(Vec::new())};}
    #[no_mangle]
    pub extern "C" fn tensor_buffer(width: usize, height: usize) -> *mut f64 {
        let Some(n) = size(width, height) else {
            return std::ptr::null_mut();
        };
        FIELD.with(|p| {
            let mut field = p.borrow_mut();
            field.resize(n, 0.);
            field.as_mut_ptr()
        })
    }
    #[no_mangle]
    pub extern "C" fn tensor_blur(width: usize, height: usize) -> bool {
        FIELD.with(|p| gaussian(width, height, &mut p.borrow_mut()))
    }
}

#[test]
fn impulse_and_boundaries() {
    let mut plane = [0.; 2 * 15 * 17];
    plane[15 * 8 + 7] = 1.;
    assert!(gaussian(15, 17, &mut plane));
    assert_eq!(plane[15 * 8 + 7], KERNEL[5] * KERNEL[5]);
    assert_eq!(plane[15 * 8 + 6], KERNEL[4] * KERNEL[5]);
    assert_eq!(plane[15 * 8], 0.);
    assert!(!gaussian(0, 15, &mut plane));
    assert!(!gaussian(128, 129, &mut plane));
    assert!(!gaussian(15, 16, &mut plane));
    let mut single = [1., 0.];
    assert!(gaussian(1, 1, &mut single));
    assert!((single[0] - 1.).abs() < 1e-14);
}
