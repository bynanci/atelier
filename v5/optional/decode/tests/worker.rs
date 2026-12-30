use std::io::Write;
use std::process::{Command, Output, Stdio};

const JPEG: &[u8] = include_bytes!("fixtures/baseline.jpg");
const WEBP: &[u8] = include_bytes!("fixtures/alpha.webp");

fn worker(args: &[&str], data: &[u8]) -> Output {
    let mut process = Command::new(env!("CARGO_BIN_EXE_atelier-decode"))
        .args(args)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .unwrap();
    process.stdin.take().unwrap().write_all(data).unwrap();
    process.wait_with_output().unwrap()
}

fn rejected(args: &[&str], data: &[u8], code: i32) {
    let result = worker(args, data);
    assert_eq!(result.status.code(), Some(code), "{result:?}");
    assert!(result.stdout.is_empty());
    assert!(!result.stderr.is_empty());
}

#[test]
fn exact_v4_pillow_rgb_and_wire_format() {
    let baseline = include_bytes!("fixtures/baseline.rgb");
    for (image, expected) in [
        (JPEG, baseline),
        (include_bytes!("fixtures/progressive.jpg"), baseline),
        (
            include_bytes!("fixtures/cmyk.jpg"),
            include_bytes!("fixtures/cmyk.rgb"),
        ),
        (WEBP, include_bytes!("fixtures/alpha.rgb")),
        (
            include_bytes!("fixtures/animated.webp"),
            include_bytes!("fixtures/animated.rgb"),
        ),
    ] {
        let result = worker(&["--max-pixels", "221"], image);
        assert!(result.status.success(), "{result:?}");
        assert!(result.stderr.is_empty());
        assert_eq!(&result.stdout[..8], &[0, 0, 0, 17, 0, 0, 0, 13]);
        assert_eq!(&result.stdout[8..], expected);
    }
}

#[test]
fn enforces_both_pixel_limits() {
    rejected(&["--max-pixels", "0"], &[], 3);
    for image in [JPEG, WEBP] {
        rejected(&["--max-pixels", "220"], image, 3);
    }
    // Inflate the SOF0 dimensions and the VP8L 14-bit width/height fields.
    let mut jpeg = JPEG.to_vec();
    let sof = jpeg.windows(2).position(|m| m == [0xff, 0xc0]).unwrap();
    jpeg[sof + 5..sof + 9].copy_from_slice(&[0x10, 0, 0x10, 0]);
    let mut webp = WEBP.to_vec();
    webp[21..25].copy_from_slice(&0x0fff_ffff_u32.to_le_bytes());
    for image in [jpeg, webp] {
        rejected(&["--max-pixels", "999999999"], &image, 3);
    }
}

#[test]
fn rejects_corrupt_and_unrecognized_media_without_a_partial_frame() {
    let mut corrupt = WEBP.to_vec();
    corrupt[25..].fill(0xff);
    for data in [
        b"".as_slice(),
        b"RIFF",
        b"RIFFxxxxWAVE",
        b"\xff\xd8\xff\xd9",
        &JPEG[..JPEG.len() - 1],
        &WEBP[..WEBP.len() - 1],
        &corrupt,
    ] {
        rejected(&["--max-pixels", "221"], data, 2);
    }
}

#[test]
fn rejects_invalid_or_extra_arguments() {
    for args in [
        &[][..],
        &["--max-pixels"],
        &["--max-pixels", "-1"],
        &["--max-pixels", "abc"],
        &["--max-pixels", "221", "image.jpg"],
    ] {
        rejected(args, &[], 2);
    }
}

#[test]
fn caps_the_stdin_byte_budget() {
    // Keep a complete JPEG at the start, including its EOI marker.
    let mut input = JPEG.to_vec();
    input.resize(24 * 1024 * 1024 - 1, 0);
    input.extend_from_slice(&[0xff, 0xd9]);
    rejected(&["--max-pixels", "221"], &input, 2);
}
