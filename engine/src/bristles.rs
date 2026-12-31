//! One strand of a simulated brush. Never process captured pen samples here.
//! The host supplies the same ordered motion to each strand plus local tooth.
//! The first three slots of each row become x, y and fractional coverage.
type Sample = [f64; 10];

struct Brush {
    index: u32,
    count: u32,
    seed: u32,
    drying: f64,
    seepage: f64,
    threshold: f64,
    pause: f64,
    charge: f64,
}

fn hash(x: u32, y: u32, seed: u32) -> f64 {
    let n = x
        .wrapping_mul(374761393)
        .wrapping_add(y.wrapping_mul(668265263))
        .wrapping_add(seed.wrapping_mul(1442695041));
    let n = (n ^ (n >> 13)).wrapping_mul(1274126177);
    (n ^ (n >> 16)) as f64 / u32::MAX as f64
}

// The second coordinate is the integer strand index, so only two taps contribute.
fn split_noise(x: f64, index: u32, seed: u32) -> f64 {
    let i = x.floor() as u32;
    let t = x - i as f64;
    let u = t * t * (3. - 2. * t);
    hash(i, index, seed) * (1. - u) + hash(i.wrapping_add(1), index, seed) * u
}

impl Brush {
    fn strand(&self, rows: &mut [Sample]) -> i32 {
        let Brush {
            index,
            count,
            seed,
            drying,
            seepage,
            threshold,
            pause,
            charge,
        } = *self;
        if !(3..=4096).contains(&rows.len())
            || !(1..=64).contains(&count)
            || index >= count
            || !(0.0..=1.0).contains(&drying)
            || !(0.0..=1.0).contains(&seepage)
            || !(0.0..=1.0).contains(&threshold)
            || !(0.0..=2.0).contains(&pause)
            || !(charge > 0. && charge <= 3.)
        {
            return -1;
        }
        let n = rows.len() as f64;
        let u = if count == 1 {
            0.
        } else {
            let width = (count - 1) as f64;
            index as f64 / width - 0.5 + (hash(index, 0, seed) - 0.5) * 0.95 / width
        };
        let mut load = (1. - 0.48 * u.abs()) * (0.8 + 0.32 * hash(index, 23, seed));
        let stiffness = 0.18 + 0.22 * hash(index, 5, seed);
        let flex = 1. - (1. - stiffness).powf(72. / n);
        let lag = hash(index, 22, seed) - 0.5;
        let (mut bx, mut by) = (rows[0][2], rows[0][3]);
        let mut skipped = 0;
        for row in rows {
            let [x, y, nx, ny, pressure, s, taper, turn, speed, tooth] = *row;
            let cone = 0.24 + 0.76 * taper;
            let split = (1.45 - load)
                * 0.034
                * (split_noise(6. * s, index, seed.wrapping_add(9)) - 0.5)
                * (0.45 + 0.55 * cone);
            let normal = u * cone * (0.032 + 0.130 * pressure + 0.022 * turn) + split;
            bx += flex * (nx - bx);
            by += flex * (ny - by);
            let trail = (0.018 + 0.035 * (1. - pressure)) * lag;
            row[0] = x + normal * bx * 0.66 + trail * by;
            row[1] = y + normal * by + 0.02 * u * cone - trail * bx;
            // Beer–Lambert coverage, followed by a dry-brush threshold. Load
            // decays only after the current contact has deposited pigment.
            let hair = (pressure - 0.1 * u.abs() * (1. - taper)).clamp(0., 1.);
            let spread = 1. + (0.65 + 0.55 * seepage) * pause * (turn * turn);
            let coverage = -(-3.35 * charge * load * spread * hair).exp_m1();
            let gate = threshold
                * (0.22 + 1.02 * (1. - tooth) + 0.24 * u.abs())
                * (0.86 + 0.14 * (1. + 0.42 * drying * s));
            row[2] = ((coverage - gate) / 0.08_f64.max(1. - gate)).clamp(0., 1.);
            if row[2] == 0. {
                skipped += 1;
            }
            load *= (-(0.35 + 1.15 * seepage + 0.65 * drying) * (pressure * spread + 0.22 * speed)
                / (n - 1.))
                .exp();
        }
        skipped
    }
}

// Opt-in display projection of a simulated strand. Rows contain position,
// time, coverage, tangent, normalized force, signed lean, local speed and
// tooth. No allocation or mutation of the archival pen buffer occurs.
fn dynamics(rows: &mut [Sample], wet: f64, side: f64) -> i32 {
    if !(3..=4096).contains(&rows.len()) || !(0.0..=1.).contains(&wet)
        || !(-1.0..=1.).contains(&side) {
        return -1;
    }
    let mut memory = 0_f64;
    let mut charge = 1. - 0.18 * side.abs();
    let mut previous = rows[0];
    for row in rows {
        let [x, y, ms, coverage, tx, ty, pressure, tilt, speed, tooth] = *row;
        if !row.iter().all(|v| v.is_finite()) || ms < previous[2] { return -1; }
        let dt = (ms - previous[2]).clamp(1., 120.);
        let distance = (x-previous[0]).hypot(y-previous[1]);
        previous = *row;
        if coverage <= 0. {
            memory = 0.;
            continue;
        }
        // Wet hairs release more slowly; a lift always breaks contact.
        let tau = if pressure >= memory { 12. } else { 22. + 48. * wet };
        memory += (pressure - memory) * -(-dt / tau).exp_m1();
        let effective = (0.72 * pressure + 0.28 * memory + 0.08 * wet * tilt * side).clamp(0., 1.);
        let drag = (1. - 0.65 * wet) * (0.25 + 0.75 * effective);
        let along = (0.32 + 1.45 * speed) * drag;
        let across = (0.6 * tilt + 0.85 * side * (1. - charge)) * drag;
        row[0] = x - along * tx - across * ty;
        row[1] = y - along * ty + across * tx;
        let gap = ((0.4 + 0.45 * tooth - charge) * (1. - wet) * 3.).clamp(0., 1.);
        row[3] = (coverage * (0.64 + 0.44 * effective) * (1. - gap)).round().clamp(0., 255.);
        charge *= (-distance * (0.001 + effective * 0.0035) * (1. + side.abs()) * (1. - 0.6 * wet)).exp();
    }
    0
}

#[cfg(target_arch = "wasm32")]
mod api {
    use super::{Brush, Sample};
    use std::cell::RefCell;
    thread_local! { static ROWS:RefCell<Vec<Sample>>=const{RefCell::new(Vec::new())}; }
    #[no_mangle]
    pub extern "C" fn strand_buffer(samples: usize) -> *mut Sample {
        if !(3..=4096).contains(&samples) {
            return std::ptr::null_mut();
        }
        ROWS.with(|slot| {
            let mut rows = slot.borrow_mut();
            rows.resize(samples, [0.; 10]);
            rows.as_mut_ptr()
        })
    }
    #[no_mangle]
    pub extern "C" fn strand_dynamics(wet: f64, side: f64) -> i32 {
        ROWS.with(|slot| super::dynamics(&mut slot.borrow_mut(), wet, side))
    }
    #[no_mangle]
    pub extern "C" fn strand(
        index: u32,
        count: u32,
        seed: u32,
        drying: f64,
        seepage: f64,
        threshold: f64,
        pause: f64,
        charge: f64,
    ) -> i32 {
        let brush = Brush {
            index,
            count,
            seed,
            drying,
            seepage,
            threshold,
            pause,
            charge,
        };
        ROWS.with(|slot| brush.strand(&mut slot.borrow_mut()))
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn trial_drag_load_and_lift() {
        let mut dry = [[0., 0., 0., 200., 1., 0., 0.9, 0.8, 0.7, 0.8]; 80];
        for (i, row) in dry.iter_mut().enumerate() {
            row[0] = 6. * i as f64;
            row[2] = 10. * i as f64;
        }
        dry[40][3] = 0.;
        let mut wet = dry;
        assert_eq!(dynamics(&mut dry, 0., 0.7), 0);
        assert_eq!(dynamics(&mut wet, 1., 0.7), 0);
        assert_eq!(dry[40][3], 0.);
        assert_eq!(wet[40][3], 0.);
        assert!(dry[2][0] < wet[2][0] && dry[2][1] > 0.);
        assert!(dry[79][3] < wet[79][3]);
        assert_eq!(dynamics(&mut dry, f64::NAN, 0.), -1);
    }
    #[test]
    fn an_unloaded_tip_never_deposits() {
        let brush = Brush {
            index: 3,
            count: 7,
            seed: 42,
            drying: 0.6,
            seepage: 0.4,
            threshold: 0.1,
            pause: 1.,
            charge: 1.,
        };
        let mut rows = [[0., 0., 0., 1., 0.75, 0., 1., 0.2, 0.5, 0.5]; 3];
        rows[2][4] = 0.;
        assert_eq!(brush.strand(&mut rows), 1);
        assert!(rows[0][2] > rows[1][2] && rows[1][2] > 0.);
        assert_eq!(rows[2][2], 0.);
        assert_eq!(brush.strand(&mut rows[..2]), -1);
        assert_eq!(Brush { index: 7, ..brush }.strand(&mut rows), -1);
    }
}
