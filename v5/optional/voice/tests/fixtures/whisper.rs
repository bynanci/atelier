// Contract fixture. Its first sample selects a reply, never a recognizer.
use std::{env, io::Read, path::Path};

fn main() {
    let args: Vec<_> = env::args_os().skip(1).collect();
    assert_eq!(args[0], "-m");
    assert!(Path::new(&args[1]).is_absolute());
    assert!(Path::new(&args[1]).ends_with("ggml-model.bin"));
    assert_eq!(
        &args[2..],
        ["-l", "zh", "-nt", "-np", "-nf", "-of", "atelier", "-f", "-"]
    );
    let mut wav = Vec::new();
    std::io::stdin().read_to_end(&mut wav).unwrap();
    assert_eq!(&wav[..4], b"RIFF");
    assert_eq!(
        u32::from_le_bytes(wav[4..8].try_into().unwrap()) as usize,
        wav.len() - 8
    );
    assert_eq!(
        &wav[8..40],
        b"WAVEfmt \x10\0\0\0\x01\0\x01\0\x80\x3e\0\0\0\x7d\0\0\x02\0\x10\0data"
    );
    assert_eq!(
        u32::from_le_bytes(wav[40..44].try_into().unwrap()) as usize,
        wav.len() - 44
    );
    assert!(wav.len() <= 44 + 960_000);
    let sample = wav[44..]
        .chunks_exact(2)
        .map(|s| i16::from_le_bytes([s[0], s[1]]))
        .find(|x| *x != 0);
    eprintln!("private diagnostics");
    match sample {
        Some(5000) => print!("\n 我說的話"),
        Some(-2000) => print!("\r\n還有這些  "),
        Some(7000) => std::process::exit(10),
        Some(8000) => (),
        _ => panic!(),
    }
}
