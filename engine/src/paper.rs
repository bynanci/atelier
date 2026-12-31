// One 64ms tick of the public study. Mobile and fixed pigment never
// cross the boundary into the user layer. No in-place neighbour reads.
fn byte(v: f64) -> u8 {
    v.round() as u8
}

pub fn step(width: usize, rate: f64, seep: f64, a: &[u8], input: &[u8], b: &mut [u8]) {
    let stride = 4 * width;
    for k in (0..a.len()).step_by(4) {
        let west = if k % stride != 0 { k - 4 } else { k };
        let east = if (k + 4) % stride != 0 { k + 4 } else { k };
        let north = if k >= stride { k - stride } else { k };
        let south = if k + stride < a.len() { k + stride } else { k };
        let film = a[k] as f64;
        let cap = a[k + 1] as f64;
        let mobile = a[k + 2] as f64;
        let fixed = a[k + 3] as f64;
        if (a[k]
            | a[k + 1]
            | a[k + 2]
            | input[k]
            | input[k + 1]
            | a[west]
            | a[east]
            | a[north]
            | a[south]
            | a[west + 1]
            | a[east + 1]
            | a[north + 1]
            | a[south + 1])
            == 0
        {
            b[k..k + 4].copy_from_slice(&a[k..k + 4]);
            continue;
        }
        let paper = input[k + 2] as f64 / 255.;
        let across = 0.48 + paper * 0.25;
        let mean = |i: usize| {
            ((a[west + i] as f64 + a[east + i] as f64) * across
                + (a[north + i] as f64 + a[south + i] as f64) * (1. - across))
                * 0.5
        };
        let level = mean(0);
        let flow = 0.26 + 0.3 * seep;
        let water = film + flow * (level - film) + input[k] as f64;
        let uptake = water * (0.06 + seep * 0.12 + paper * 0.08);
        let damp = cap + (mean(1) - cap) * 0.14 + uptake;
        let carry = (mean(2) * level - mobile * film) * flow / 340.;
        let ink = (mobile + carry + input[k + 1] as f64).max(0.);
        let bind = ink.min(1. + ink * (0.063 + 0.23 * rate + 0.1 * paper));
        let action = input[k + 3];
        b[k] = if action > 0 {
            0
        } else {
            byte(water - uptake - 2. - 4. * rate)
        };
        b[k + 1] = if action > 0 {
            0
        } else {
            byte(damp - 1. - 2. * rate)
        };
        b[k + 2] = if action > 0 { 0 } else { byte(ink - bind) };
        b[k + 3] = byte(
            fixed
                + match action {
                    1 => ink,
                    2 => ink * 0.12,
                    _ => bind,
                },
        );
    }
}

const MAX_CELLS: usize = 2_073_600;

// Reuse the allocation but keep a separate Wasm instance per painting.
#[cfg(target_arch = "wasm32")]
mod api {
    use std::cell::RefCell;
    thread_local! {static PLANE:RefCell<Vec<u8>>=const{RefCell::new(Vec::new())};}
    #[no_mangle]
    pub extern "C" fn field(w: usize, h: usize) -> *mut u8 {
        let Some(bytes) = w.checked_mul(h)
            .filter(|cells| (1..=super::MAX_CELLS).contains(cells) && w <= 1920 && h <= 1080)
            .and_then(|cells| cells.checked_mul(12)) else {
            return std::ptr::null_mut();
        };
        PLANE.with(|p| {
            let mut p = p.borrow_mut();
            p.resize(bytes, 0);
            p.fill(0);
            p.as_mut_ptr()
        })
    }
    #[no_mangle]
    pub extern "C" fn tick(w: usize, rate: f64, seep: f64, phase: u32) -> i32 {
        PLANE.with(|p| {
            let mut p = p.borrow_mut();
            let n = p.len() / 3;
            if w == 0
                || w > 1920
                || n == 0
                || n % (4 * w) != 0
                || !(0.0..=1.0).contains(&rate)
                || !(0.0..=1.0).contains(&seep)
                || phase > 1
            {
                return -1;
            }
            let (input, planes) = p.split_at_mut(n);
            let (a, b) = planes.split_at_mut(n);
            if phase == 0 {
                super::step(w, rate, seep, a, input, b)
            } else {
                super::step(w, rate, seep, b, input, a)
            }
            0
        })
    }
}
#[test]
fn lift_removes_only_free_colour() {
    let mut out = [0; 4];
    step(1, 0.5, 0.5, &[0, 0, 0, 10], &[255, 100, 128, 2], &mut out);
    assert_eq!(out, [0, 0, 0, 22]);
}
