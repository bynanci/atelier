//! V4-compatible, ten-band mixing retained for byte-stable historical renders.
//! New physical mixing requests use `spectral::mix`.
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

pub fn mix(left: u32, right: u32, w: f64) -> u32 {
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
