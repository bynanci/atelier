//! Local, opt-in fingerprints of the clean pre-embedding PNG only.
use crate::{Result, pixels, profile};
use clap::ValueEnum;
use image::{GrayImage, Luma, RgbaImage, imageops};
use serde_json::{Value, json};

#[derive(Clone, Copy, Debug, PartialEq, Eq, ValueEnum)]
pub enum Provider {
    #[value(name = "dhash64")]
    Dhash64,
    Iscc,
}
pub const STANDARD: &str = "c2pa.soft-binding";

pub trait SoftBindingProvider {
    fn assertion(&self, source: &[u8]) -> Result<Value>;
}

impl SoftBindingProvider for Provider {
    fn assertion(&self, source: &[u8]) -> Result<Value> {
        let rgba = pixels::raster(source)?;
        match self {
            Self::Dhash64 => {
                profile::soft_binding(&dhash(&rgba), rgba.width(), rgba.height(), None)
            }
            Self::Iscc => iscc(&rgba, source),
        }
    }
}

fn dhash(rgba: &RgbaImage) -> String {
    // Keep the exact sampling grid and integer weights of provenance-binding.ts.
    let sample = |x: u32, y: u32| {
        let sx = (2 * x + 1) * rgba.width() / 18;
        let sy = (2 * y + 1) * rgba.height() / 16;
        let [r, g, b, a] = rgba.get_pixel(sx, sy).0.map(u32::from);
        (2126 * r + 7152 * g + 722 * b) * a + 2_550_000 * (255 - a)
    };
    let mut bits = 0u64;
    for y in 0..8 {
        for x in 0..8 {
            if sample(x, y) > sample(x + 1, y) {
                bits |= 1 << (y * 8 + x);
            }
        }
    }
    format!("{bits:016x}")
}

fn iscc(rgba: &RgbaImage, source: &[u8]) -> Result<Value> {
    // IEP-0020 (draft). A source is the complete PNG *before* adding JUMBF.
    // Convert to grayscale on white, then resize for iscc-lib's 32x32 input.
    let mono = GrayImage::from_fn(rgba.width(), rgba.height(), |x, y| {
        let [r, g, b, a] = rgba.get_pixel(x, y).0.map(u32::from);
        let value = (299 * r + 587 * g + 114 * b) * a + 255_000 * (255 - a);
        Luma([((value + 127_500) / 255_000) as u8])
    });
    let pixels = imageops::resize(&mono, 32, 32, imageops::FilterType::Lanczos3);
    let image =
        iscc_lib::gen_image_code_v0(pixels.as_raw(), 256).map_err(|_| "ISCC Image-Code failed.")?;
    let data = iscc_lib::gen_data_code_v0(source, 256).map_err(|_| "ISCC Data-Code failed.")?;
    let instance =
        iscc_lib::gen_instance_code_v0(source, 256).map_err(|_| "ISCC Instance-Code failed.")?;
    let (_, _, _, _, body) =
        iscc_lib::iscc_decode(&image.iscc).map_err(|_| "Invalid ISCC Image-Code.")?;
    let mut units = Vec::new();
    // Exclude a featureless Image-Code when *any* 64-bit segment has <8 set bits.
    if body.len() == 32
        && body
            .chunks_exact(8)
            .all(|part| part.iter().map(|b| b.count_ones()).sum::<u32>() >= 8)
    {
        units.push(image.iscc.as_str());
    }
    units.extend([data.iscc.as_str(), instance.iscc.as_str()]);
    let value = iscc_lib::codec::encode_seq(&units).map_err(|_| "ISCC-SEQ failed.")?;
    Ok(json!({
        "label": STANDARD, "created": true,
        "data": {
            "alg": "io.iscc.v0", "blocks": [{"scope": {}, "value": value}],
            "bindingMetadata": {"io.iscc.generator": {"name": "iscc-lib", "version": "0.8.0"}}
        }
    }))
}
