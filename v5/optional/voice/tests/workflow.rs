use std::fs;
use std::path::PathBuf;
use std::process::Command;

struct Work(PathBuf);

impl Work {
    fn new(tag: &str) -> Self {
        let dir = std::env::temp_dir().join(format!("atelier voice {} {tag}", std::process::id()));
        fs::create_dir(&dir).unwrap();
        fs::write(dir.join("package.json"), br#"{"type":"module"}"#).unwrap();
        Self(dir)
    }

    fn voice(&self) -> Command {
        let mut voice = Command::new(env!("CARGO_BIN_EXE_atelier-voice"));
        voice.current_dir(&self.0);
        voice
    }

    fn record(&self, segments: &[(i16, u32)]) {
        let mut wav = b"RIFF....WAVEJUNK\x03\0\0\0abc\0fmt \x10\0\0\0\x01\0\x01\0\x80\x3e\0\0\0\x7d\0\0\x02\0\x10\0data".to_vec();
        let size = segments.iter().map(|(_, n)| n * 2).sum::<u32>();
        wav[4..8].copy_from_slice(&(48 + size).to_le_bytes());
        wav.extend(size.to_le_bytes());
        for (sample, count) in segments {
            wav.extend(sample.to_le_bytes().repeat(*count as usize));
        }
        fs::write(self.0.join("語音.wav"), wav).unwrap();
    }
}

impl Drop for Work {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

#[test]
fn private_review_then_explicit_query() {
    let work = Work::new("review");
    let cli = work
        .0
        .join(format!("test cli{}", std::env::consts::EXE_SUFFIX));
    assert!(
        Command::new("rustc")
            .args(["--edition=2024", "tests/fixtures/whisper.rs", "-o"])
            .arg(&cli)
            .status()
            .unwrap()
            .success()
    );
    let query = work.0.join("test query.js");
    let words = work.0.join("words.txt");
    fs::write(
        &query,
        r#"
        import { readFileSync } from 'node:fs';
        import assert from 'node:assert/strict';
        assert.deepEqual(process.argv.slice(2), ['--describe', '-', '--lang', 'both']);
        assert.equal(readFileSync(0, 'utf8'), ' 改口了\n再留一點空白  ');
        console.log('ok');
    "#,
    )
    .unwrap();
    let transcribe = || {
        work.voice()
            .arg("--query")
            .arg(&query)
            .args([
                "transcribe",
                "語音.wav",
                "--out",
                "words.txt",
                "--model-dir",
                ".",
                "--threshold=0.008",
                "--whisper-cli",
            ])
            .arg(&cli)
            .output()
            .unwrap()
    };
    work.record(&[(0, 32_000)]);
    let silence = transcribe();
    assert!(!silence.status.success());
    assert!(
        String::from_utf8(silence.stderr)
            .unwrap()
            .contains("No speech")
    );
    assert!(!words.exists());
    work.record(&[(5000, 480_000), (-2000, 19)]);
    let model = work.0.join("ggml-model.bin");
    for invalid in [b"".as_slice(), b"lmgg\x98\xca\0\0", b"invalid!"] {
        fs::write(&model, invalid).unwrap();
        assert!(!transcribe().status.success());
    }
    fs::write(&model, b"lmgg\x99\xca\0\0").unwrap();
    let extra_model = work.0.join("other.bin");
    fs::copy(&model, &extra_model).unwrap();
    assert!(!transcribe().status.success());
    fs::remove_file(extra_model).unwrap();
    let first = transcribe();
    assert!(first.status.success(), "{first:?}");
    assert!(first.stdout.is_empty());
    let stderr = String::from_utf8(first.stderr).unwrap();
    assert!(!stderr.contains("我說的話") && !stderr.contains("private diagnostics"));
    assert!(!transcribe().status.success());
    assert_eq!(fs::read_to_string(&words).unwrap(), " 我說的話\n還有這些  ");
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        assert_eq!(
            fs::metadata(&words).unwrap().permissions().mode() & 0o777,
            0o600
        );
    }
    fs::write(&words, "\u{feff} 改口了\r\n再留一點空白  ").unwrap();
    let result = work
        .voice()
        .args(["describe", "words.txt", "--lang", "both", "--query"])
        .arg(&query)
        .output()
        .unwrap();
    assert!(result.status.success(), "{result:?}");
    assert_eq!(String::from_utf8(result.stdout).unwrap().trim(), "ok");
    fs::remove_file(&words).unwrap();
    #[cfg(unix)]
    {
        let missing = work.0.join("private.txt");
        std::os::unix::fs::symlink(&missing, &words).unwrap();
        assert!(!transcribe().status.success());
        assert!(!missing.exists() && words.is_symlink());
        fs::remove_file(&words).unwrap();
    }
    for sample in [7000, 8000] {
        work.record(&[(5000, 3200), (0, 8000), (sample, 3200)]);
        assert!(!transcribe().status.success());
        assert!(!words.exists());
    }
}

#[test]
fn no_truncation_or_accidental_query() {
    let work = Work::new("limits");
    let query = work.0.join("query.js");
    fs::write(
        &query,
        r#"
        import { readFileSync } from 'node:fs';
        process.exit([...readFileSync(0, 'utf8')].length === 4096 ? 14 : 15);
    "#,
    )
    .unwrap();
    let describe = |text: &[u8]| {
        fs::write(work.0.join("words.txt"), text).unwrap();
        work.voice()
            .arg("--query")
            .arg(&query)
            .args(["describe", "words.txt"])
            .output()
            .unwrap()
            .status
            .code()
    };
    for invalid in [
        b" ".as_slice(),
        &[255],
        "🌒".repeat(4097).as_bytes(),
        "a".repeat(4097).as_bytes(),
    ] {
        assert_eq!(describe(invalid), Some(2));
    }
    assert_eq!(
        describe(format!("\u{feff}{}", "🌒".repeat(4096)).as_bytes()),
        Some(14)
    );
}
