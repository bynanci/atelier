//! Mono PCM WAV reader and the v4 20 ms RMS gate. Frames stay little-endian.
use std::collections::VecDeque;
use std::io::{self, Read, Seek, SeekFrom};

const FRAME: usize = 16_000 / 50 * 2;
const MAX_BYTES: usize = 30 * 16_000 * 2;
const PADDING: usize = 8 * FRAME;
const BREAK: usize = 20;
const PCM: [u8; 16] = [1, 0, 1, 0, 0x80, 0x3e, 0, 0, 0, 0x7d, 0, 0, 2, 0, 16, 0];

fn invalid() -> io::Error {
    io::Error::new(
        io::ErrorKind::InvalidData,
        "Expected a mono 16 kHz signed 16-bit PCM WAV.",
    )
}

fn data_size(reader: &mut (impl Read + Seek)) -> io::Result<usize> {
    let length = reader.seek(SeekFrom::End(0))?;
    reader.rewind()?;
    let mut riff = [0; 12];
    reader.read_exact(&mut riff)?;
    let end = 8 + u32::from_le_bytes(riff[4..8].try_into().unwrap()) as u64;
    if &riff[..4] != b"RIFF" || &riff[8..] != b"WAVE" || end > length {
        return Err(invalid());
    }

    let mut pos = 12;
    let mut has_format = false;
    while pos + 8 <= end {
        let mut chunk = [0; 8];
        reader.read_exact(&mut chunk)?;
        let size = u32::from_le_bytes(chunk[4..].try_into().unwrap()) as u64;
        pos += 8 + size + size % 2; // RIFF chunks are word-aligned.
        if pos > end {
            return Err(invalid());
        }
        match &chunk[..4] {
            b"fmt " => {
                if has_format || size < 16 {
                    return Err(invalid());
                }
                let mut fmt = [0; 16];
                reader.read_exact(&mut fmt)?;
                // WAVE_FORMAT_EXTENSIBLE with 16 valid bits and KSDATAFORMAT_SUBTYPE_PCM.
                if fmt[..2] == [0xfe, 0xff] && size >= 40 {
                    let mut ext = [0; 24];
                    reader.read_exact(&mut ext)?;
                    if ext[..4] != [22, 0, 16, 0]
                        || ext[8..] != [1, 0, 0, 0, 0, 0, 16, 0, 128, 0, 0, 170, 0, 56, 155, 113]
                    {
                        return Err(invalid());
                    }
                    fmt[..2].copy_from_slice(&PCM[..2]);
                }
                if fmt != PCM {
                    return Err(invalid());
                }
                has_format = true;
            }
            b"data" if has_format && size % 2 == 0 => return Ok(size as usize),
            b"data" => return Err(invalid()),
            _ => (),
        }
        reader.seek(SeekFrom::Start(pos))?;
    }
    Err(invalid())
}

/// Give the decoder only a minimal WAV header and the selected samples.
pub fn header(size: usize) -> [u8; 44] {
    let mut bytes = [0; 44];
    bytes[..4].copy_from_slice(b"RIFF");
    bytes[4..8].copy_from_slice(&(36 + size as u32).to_le_bytes());
    bytes[8..20].copy_from_slice(b"WAVEfmt \x10\0\0\0");
    bytes[20..36].copy_from_slice(&PCM);
    bytes[36..40].copy_from_slice(b"data");
    bytes[40..].copy_from_slice(&(size as u32).to_le_bytes());
    bytes
}

pub fn chunks(
    mut reader: impl Read + Seek,
    threshold: f64,
    mut decode: impl FnMut(&[u8]) -> io::Result<()>,
) -> io::Result<()> {
    if !(0.0 < threshold && threshold < 1.0) {
        return Err(io::Error::other(
            "Choose a silence threshold between 0 and 1.",
        ));
    }
    let mut left = data_size(&mut reader)?;
    let mut buf = [0; FRAME];
    let mut chunk = Vec::new();
    let mut lead = VecDeque::with_capacity(PADDING);
    let mut quiet = 0;
    while left != 0 {
        let block = &mut buf[..left.min(FRAME)];
        reader.read_exact(block)?;
        left -= block.len();
        let sum: i64 = block
            .chunks_exact(2)
            .map(|b| i64::from(i16::from_le_bytes([b[0], b[1]])).pow(2))
            .sum();
        let rms = (sum as f64 / (block.len() / 2) as f64).sqrt() / 32768.0;
        if rms >= threshold {
            chunk.extend(lead.drain(..));
            quiet = 0;
        } else if chunk.is_empty() {
            lead.drain(..(lead.len() + block.len()).saturating_sub(PADDING));
            lead.extend(block.iter().copied());
            continue;
        } else {
            quiet += 1;
        }
        chunk.extend_from_slice(block);
        if quiet == BREAK || chunk.len() == MAX_BYTES {
            decode(&chunk)?;
            chunk.clear();
            quiet = 0;
        }
    }
    if !chunk.is_empty() {
        decode(&chunk)?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Cursor;

    fn wav(segments: &[(i16, usize)]) -> Vec<u8> {
        let mut file = header(segments.iter().map(|s| 2 * s.1).sum()).to_vec();
        for &(sample, count) in segments {
            file.extend(sample.to_le_bytes().repeat(count));
        }
        file
    }

    #[test]
    fn pause_context_duration_and_signed_partial_frame() {
        let file = wav(&[
            (0, 16_000),
            (5000, 9000),
            (0, 10111),
            (-2000, 35 * 16_000 + 67),
        ]);
        let mut lengths = Vec::new();
        let mut positive = 0;
        let mut negative = 0;
        chunks(Cursor::new(file), 0.008, |data| {
            lengths.push(data.len() / 2);
            for pair in data.chunks_exact(2) {
                match i16::from_le_bytes([pair[0], pair[1]]) {
                    5000 => positive += 1,
                    -2000 => negative += 1,
                    0 => (),
                    _ => panic!("unexpected sample"),
                }
            }
            Ok(())
        })
        .unwrap();
        assert_eq!(lengths, [8 * 320 + 29 * 320 + 20 * 320, 480_000, 82_858]);
        assert_eq!((positive, negative), (9000, 35 * 16_000 + 67));
    }

    #[test]
    fn extensible_only_accepts_signed_pcm() {
        let mut file = wav(&[(i16::MIN, 9)]);
        file[4..8].copy_from_slice(&(36u32 + 24 + 18).to_le_bytes());
        file[16..20].copy_from_slice(&40u32.to_le_bytes());
        file[20..22].copy_from_slice(&0xfffeu16.to_le_bytes());
        file.splice(
            36..36,
            [
                22, 0, 16, 0, 4, 0, 0, 0, 1, 0, 0, 0, 0, 0, 16, 0, 128, 0, 0, 170, 0, 56, 155, 113,
            ],
        );
        let mut result = Vec::new();
        chunks(Cursor::new(&file), 0.999, |block| {
            result.extend_from_slice(block);
            Ok(())
        })
        .unwrap();
        assert_eq!(result, i16::MIN.to_le_bytes().repeat(9));
        file[44] = 3; // IEEE float
        assert!(chunks(Cursor::new(&file), 0.008, |_| panic!()).is_err());
    }

    #[test]
    fn reject_bad_input_before_recognition() {
        let file = wav(&[(200, 16_000)]);
        let never = |_: &[u8]| -> io::Result<()> { panic!("decoder launched") };
        for threshold in [f64::NAN, -0.1, 0., 1., 1.1] {
            assert!(chunks(Cursor::new(&file), threshold, never).is_err());
        }
        chunks(Cursor::new(&file), 0.008, never).unwrap();
        let mut called = false;
        chunks(Cursor::new(&file), 0.004, |_| {
            called = true;
            Ok(())
        })
        .unwrap();
        assert!(called);
        for index in [0, 4, 8, 16, 20, 22, 24, 32, 34, 40] {
            let mut bad = file.clone();
            bad[index] ^= 1;
            assert!(chunks(Cursor::new(bad), 0.008, never).is_err());
        }
        assert!(chunks(Cursor::new(&file[..file.len() - 1]), 0.008, never).is_err());
    }
}
