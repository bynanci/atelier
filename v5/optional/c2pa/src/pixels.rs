//! Decode once into oriented pixels. Rebuild PNGs without copying inherited metadata.
use crate::Result;
use image::{
    ColorType, DynamicImage, ImageDecoder, ImageFormat, Limits, RgbImage, codecs::png::PngDecoder,
    metadata::Orientation,
};
use libjpeg_turbo_rs::{DecodeLimits, Decoder, PixelFormat};
use serde_json::Value;
use std::io::Cursor;

const PIXELS: u64 = 4096 * 4096;
const INVALID: &str = "Expected a single 8-bit RGB, grayscale or palette PNG/JPEG draft.";

fn png(bytes: &[u8]) -> Result<PngDecoder<Cursor<&[u8]>>> {
    let mut limits = Limits::default();
    limits.max_alloc = Some(128 * 1024 * 1024);
    let decoder = PngDecoder::with_limits(Cursor::new(bytes), limits).map_err(|_| INVALID)?;
    let (w, h) = decoder.dimensions();
    if u64::from(w) * u64::from(h) > PIXELS
        || decoder.is_apng().map_err(|_| INVALID)?
        || !matches!(
            decoder.color_type(),
            ColorType::L8 | ColorType::La8 | ColorType::Rgb8 | ColorType::Rgba8
        )
    {
        return Err(INVALID);
    }
    Ok(decoder)
}

fn jpeg(bytes: &[u8]) -> Result<(DynamicImage, Orientation)> {
    if !bytes.ends_with(&[0xff, 0xd9]) || bytes.windows(4).any(|w| w == b"MPF\0") {
        return Err(INVALID);
    }
    let limits = DecodeLimits {
        max_pixels: PIXELS,
        max_scans: 100,
        max_memory: Some(256 * 1024 * 1024),
        ..Default::default()
    };
    let mut decoder = Decoder::new_with_limits(bytes, limits).map_err(|_| INVALID)?;
    if decoder.header().precision != 8 || !matches!(decoder.header().components.len(), 1 | 3) {
        return Err(INVALID);
    }
    decoder.set_output_format(PixelFormat::Rgb);
    decoder.set_stop_on_warning(true);
    let decoded = decoder.decode_image().map_err(|_| INVALID)?;
    if !decoded.warnings.is_empty() || decoded.pixel_format != PixelFormat::Rgb {
        return Err(INVALID);
    }
    let orientation = decoded
        .exif_orientation()
        .and_then(Orientation::from_exif)
        .unwrap_or(Orientation::NoTransforms);
    let pixels = RgbImage::from_raw(decoded.width as u32, decoded.height as u32, decoded.data)
        .ok_or(INVALID)?;
    Ok((DynamicImage::ImageRgb8(pixels), orientation))
}

fn existing_claim(bytes: &[u8]) -> bool {
    bytes.windows(4).any(|w| w == b"caBX" || w == b"c2pa")
        || bytes
            .windows(b"dcterms:provenance".len())
            .any(|w| w == b"dcterms:provenance")
}

pub fn clean(bytes: &[u8]) -> Result<Vec<u8>> {
    let refuse = "Choose a fresh draft. Existing provenance must be preserved.";
    if existing_claim(bytes) {
        return Err(refuse);
    }
    let (mut image, orientation) = match image::guess_format(bytes) {
        Ok(ImageFormat::Png) => {
            let mut decoder = png(bytes)?;
            if decoder
                .xmp_metadata()
                .map_err(|_| INVALID)?
                .is_some_and(|xmp| existing_claim(&xmp))
            {
                return Err(refuse);
            }
            let orientation = decoder.orientation().map_err(|_| INVALID)?;
            (
                DynamicImage::from_decoder(decoder).map_err(|_| INVALID)?,
                orientation,
            )
        }
        Ok(ImageFormat::Jpeg) => jpeg(bytes)?,
        _ => return Err(INVALID),
    };
    image.apply_orientation(orientation);
    // Construct a fresh image from raw channels to drop all inherited profiles.
    let clean = if image.color().has_alpha() {
        DynamicImage::ImageRgba8(image.into_rgba8())
    } else {
        DynamicImage::ImageRgb8(image.into_rgb8())
    };
    let mut out = Cursor::new(Vec::new());
    clean
        .write_to(&mut out, ImageFormat::Png)
        .map_err(|_| "PNG encoding failed.")?;
    Ok(out.into_inner())
}

pub fn check_replay(bytes: &[u8], header: &Value) -> Result<()> {
    let mut decoder = png(bytes)?;
    let (w, h) = decoder.dimensions();
    if decoder.color_type() != ColorType::Rgb8
        || decoder.exif_metadata().map_err(|_| INVALID)?.is_some()
        || !(1..=4096).contains(&w)
        || !(1..=4096).contains(&h)
        || header["width"] != w
        || header["height"] != h
    {
        return Err("Unexpected replay format.");
    }
    Ok(())
}

pub fn raster(bytes: &[u8]) -> Result<image::RgbaImage> {
    Ok(DynamicImage::from_decoder(png(bytes)?)
        .map_err(|_| INVALID)?
        .into_rgba8())
}

pub fn compare(expected: &[u8], signed: &[u8]) -> Result<()> {
    let a = png(expected)?;
    let mut b = png(signed)?;
    if a.dimensions() != b.dimensions()
        || a.color_type() != b.color_type()
        || b.exif_metadata().map_err(|_| INVALID)?.is_some()
    {
        return Err("Unexpected signed PNG format.");
    }
    let decode = |d| DynamicImage::from_decoder(d).map_err(|_| "Cannot decode PNG pixels.");
    if decode(a)?.as_bytes() != decode(b)?.as_bytes() {
        return Err("The signed image does not match the source pixels.");
    }
    Ok(())
}
