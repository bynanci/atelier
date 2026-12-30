//! Optional, one-frame stdin/stdout worker for v5/cli/media-codecs.ts.
use libjpeg_turbo_rs::{DecodeLimits, Decoder, JpegError, PixelFormat};
use libwebp_sys as webp;
use std::io::{self, Read, Write};
use std::process::ExitCode;
use std::ptr;

const MAX_BYTES: u64 = 24 * 1024 * 1024;
const MAX_PIXELS: u64 = 16_000_000;

enum Error {
    Usage,
    Invalid,
    Budget,
    Io,
}

impl From<io::Error> for Error {
    fn from(_: io::Error) -> Self {
        Self::Io
    }
}

struct Frame {
    width: u32,
    height: u32,
    rgb: Vec<u8>,
}

fn jpeg(data: &[u8], limit: u64) -> Result<Frame, Error> {
    if !data.ends_with(&[0xff, 0xd9]) {
        return Err(Error::Invalid);
    }
    let limits = DecodeLimits {
        max_pixels: limit,
        max_scans: 100,
        max_memory: Some(256 * 1024 * 1024),
        ..Default::default()
    };
    let classify = |e| match e {
        JpegError::LimitExceeded {
            what: "total pixels",
            ..
        } => Error::Budget,
        _ => Error::Invalid,
    };
    let mut decoder = Decoder::new_with_limits(data, limits).map_err(classify)?;
    decoder.set_stop_on_warning(true);
    decoder.set_output_format(PixelFormat::Rgb);
    let image = decoder.decode_image().map_err(classify)?;
    if image.precision != 8 || image.pixel_format != PixelFormat::Rgb || !image.warnings.is_empty()
    {
        return Err(Error::Invalid);
    }
    Ok(Frame {
        width: image.width as u32,
        height: image.height as u32,
        rgb: image.data,
    })
}

fn webp(data: &[u8], limit: u64) -> Result<Frame, Error> {
    if data.get(8..12) != Some(b"WEBP") || data[4..8] != ((data.len() - 8) as u32).to_le_bytes() {
        return Err(Error::Invalid);
    }

    // Bound the canvas before libwebp allocates its frame buffers.
    let source = webp::WebPData {
        bytes: data.as_ptr(),
        size: data.len(),
    };
    let (mut w, mut h) = (0, 0);
    // SAFETY: the slice and both out parameters are valid for this call.
    if unsafe { webp::WebPGetInfo(source.bytes, source.size, &mut w, &mut h) } == 0
        || w <= 0
        || h <= 0
    {
        return Err(Error::Invalid);
    }
    let pixels = w as u64 * h as u64;
    if pixels > limit {
        return Err(Error::Budget);
    }

    // Like Pillow, decode only the first composited frame (stills included).
    struct DecoderHandle(*mut webp::WebPAnimDecoder);
    impl Drop for DecoderHandle {
        fn drop(&mut self) {
            // SAFETY: the non-null handle has one owner and data is still live.
            unsafe { webp::WebPAnimDecoderDelete(self.0) }
        }
    }
    // SAFETY: source and data remain live and immutable through decoder drop.
    // Null options request the documented default, unpremultiplied RGBA.
    let decoder = unsafe { webp::WebPAnimDecoderNew(&source, ptr::null()) };
    if decoder.is_null() {
        return Err(Error::Invalid);
    }
    let decoder = DecoderHandle(decoder);
    let mut info = webp::WebPAnimInfo::default();
    let mut buf = ptr::null_mut();
    let mut timestamp = 0;
    // SAFETY: both calls use a live decoder and valid out parameters. On
    // success libwebp owns width*height*4 bytes until advance/reset/drop.
    let rgba = unsafe {
        if webp::WebPAnimDecoderGetInfo(decoder.0, &mut info) == 0
            || info.canvas_width != w as u32
            || info.canvas_height != h as u32
            || webp::WebPAnimDecoderGetNext(decoder.0, &mut buf, &mut timestamp) == 0
            || buf.is_null()
        {
            return Err(Error::Invalid);
        }
        std::slice::from_raw_parts(buf, pixels as usize * 4)
    };
    let mut rgb = Vec::with_capacity(pixels as usize * 3);
    for p in rgba.chunks_exact(4) {
        rgb.extend_from_slice(&p[..3]);
    }
    Ok(Frame {
        width: info.canvas_width,
        height: info.canvas_height,
        rgb,
    })
}

fn run() -> Result<(), Error> {
    let mut args = std::env::args_os().skip(1);
    let (Some(flag), Some(value), None) = (args.next(), args.next(), args.next()) else {
        return Err(Error::Usage);
    };
    if flag != "--max-pixels" {
        return Err(Error::Usage);
    }
    let limit = value
        .to_str()
        .and_then(|v| v.parse::<u64>().ok())
        .ok_or(Error::Usage)?
        .min(MAX_PIXELS);
    if limit == 0 {
        return Err(Error::Budget);
    }
    let mut data = Vec::new();
    io::stdin()
        .lock()
        .take(MAX_BYTES + 1)
        .read_to_end(&mut data)?;
    if data.len() as u64 > MAX_BYTES {
        return Err(Error::Invalid);
    }
    let frame = if data.starts_with(&[0xff, 0xd8]) {
        jpeg(&data, limit)?
    } else if data.starts_with(b"RIFF") {
        webp(&data, limit)?
    } else {
        return Err(Error::Invalid);
    };
    let pixels = u64::from(frame.width) * u64::from(frame.height);
    if pixels == 0 || pixels > limit || frame.rgb.len() != pixels as usize * 3 {
        return Err(Error::Invalid);
    }
    let mut out = io::stdout().lock();
    out.write_all(&frame.width.to_be_bytes())?;
    out.write_all(&frame.height.to_be_bytes())?;
    out.write_all(&frame.rgb)?;
    out.flush()?;
    Ok(())
}

fn main() -> ExitCode {
    let message = match run() {
        Ok(()) => return ExitCode::SUCCESS,
        Err(Error::Budget) => {
            eprintln!("Image pixel budget exceeded");
            return ExitCode::from(3);
        }
        Err(Error::Usage) => "Usage: atelier-decode --max-pixels N < image > frame",
        Err(Error::Invalid) => "Unsupported, oversized or invalid image",
        Err(Error::Io) => "Image input/output error",
    };
    eprintln!("{message}");
    ExitCode::from(2)
}
