//! A local ASR subprocess only sees one short WAV. Only explicit review reaches Node.
mod wav;

use std::collections::BTreeMap;
use std::ffi::OsString;
use std::fs::{self, File, OpenOptions};
use std::io::{self, BufReader, Read, Write};
use std::path::{Path, PathBuf};
use std::process::{Command, ExitCode, Stdio};

const HELP: &str = "atelier-voice transcribe WAV --model-dir DIR --out FILE [--threshold 0.008] [--whisper-cli PATH]
atelier-voice describe FILE --query /absolute/path/to/query_canon.mjs [--lang zh|en|both] [--node PATH]

Use a mono 16 kHz signed 16-bit PCM WAV and one local multilingual whisper.cpp GGML .bin.
Review the new UTF-8 file before running describe. The Node launcher supplies --query.";

fn local_model(dir: &Path) -> io::Result<PathBuf> {
    let error =
        || io::Error::other("Provide one local multilingual whisper.cpp GGML .bin in --model-dir.");
    let mut found = None;
    for entry in fs::read_dir(dir).map_err(|_| error())? {
        let path = entry?.path();
        if path.extension().is_some_and(|ext| ext == "bin") && path.is_file() {
            if found.is_some() {
                return Err(error());
            }
            found = Some(path);
        }
    }
    let path = found.ok_or_else(error)?.canonicalize()?;
    // whisper.cpp would silently change zh to en on an English-only checkpoint.
    let mut bytes = [0; 8];
    File::open(&path)?
        .read_exact(&mut bytes)
        .map_err(|_| error())?;
    if &bytes[..4] != b"lmgg" || i32::from_le_bytes(bytes[4..].try_into().unwrap()) < 51_865 {
        return Err(error());
    }
    Ok(path)
}

fn decode(cli: &Path, model: &Path, pcm: &[u8]) -> io::Result<String> {
    let mut child = Command::new(cli)
        .arg("-m")
        .arg(model)
        // With stdin and no output basename, whisper.cpp v1.8.3 disables its
        // stdout segment callback. No file output format is requested here.
        .args(["-l", "zh", "-nt", "-np", "-nf", "-of", "atelier", "-f", "-"])
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|_| {
            io::Error::other("Cannot start the local whisper-cli. Check --whisper-cli.")
        })?;
    let mut stdin = child.stdin.take().unwrap();
    let output = std::thread::scope(|s| {
        let writer = s.spawn(move || {
            stdin.write_all(&wav::header(pcm.len()))?;
            stdin.write_all(pcm)
        });
        let result = child.wait_with_output();
        writer.join().unwrap()?;
        result
    })?;
    let failure = || {
        io::Error::other(
            "Local ASR failed or returned an empty segment. Review the audio and model.",
        )
    };
    if !output.status.success() {
        return Err(failure());
    }
    let text = String::from_utf8(output.stdout).map_err(|_| failure())?;
    if text.trim().is_empty() {
        return Err(failure());
    }
    Ok(text.trim_matches(['\r', '\n']).to_owned())
}

fn transcribe(input: &Path, dir: &Path, out: &Path, threshold: f64, cli: &Path) -> io::Result<()> {
    if out.try_exists()? || out.is_symlink() {
        return Err(io::Error::other("Choose a new transcript path."));
    }
    let mut model = None;
    let mut words = Vec::new();
    wav::chunks(BufReader::new(File::open(input)?), threshold, |pcm| {
        let model = match &model {
            Some(path) => path,
            None => model.insert(local_model(dir)?),
        };
        words.push(decode(cli, model, pcm)?);
        Ok(())
    })?;
    if words.is_empty() {
        return Err(io::Error::other(
            "No speech detected. Check the level or type your words directly.",
        ));
    }
    let mut options = OpenOptions::new();
    options.create_new(true).write(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    let mut file = options.open(out)?;
    if let Err(err) = file
        .write_all(words.join("\n").as_bytes())
        .and_then(|_| file.sync_all())
    {
        drop(file);
        let _ = fs::remove_file(out);
        return Err(err);
    }
    eprintln!("Review the editable transcript locally before running describe.");
    Ok(())
}

fn describe(path: &Path, lang: &str, query: &Path, node: &Path) -> io::Result<ExitCode> {
    if !query.is_absolute() || !query.is_file() {
        return Err(io::Error::other(
            "Use --query with the absolute path to query_canon.mjs.",
        ));
    }
    if !matches!(lang, "zh" | "en" | "both") {
        return Err(io::Error::other("Choose --lang zh, en or both."));
    }
    // A UTF-8 BOM plus 4096 Unicode scalars, with one extra byte to detect overflow.
    let mut text = String::new();
    File::open(path)?
        .take(3 + 4096 * 4 + 1)
        .read_to_string(&mut text)?;
    let text = text
        .strip_prefix('\u{feff}')
        .unwrap_or(&text)
        .replace("\r\n", "\n")
        .replace('\r', "\n");
    if text.trim().is_empty() || text.chars().count() > 4096 {
        return Err(io::Error::other(
            "Review a passage of 1–4096 characters. Longer text will not be truncated.",
        ));
    }
    let mut child = Command::new(node)
        .arg(query)
        .args(["--describe", "-", "--lang", lang])
        .stdin(Stdio::piped())
        .spawn()?;
    let sent = child.stdin.take().unwrap().write_all(text.as_bytes());
    let status = child.wait()?;
    if status.success() {
        sent?;
    }
    Ok(ExitCode::from(
        status
            .code()
            .and_then(|c| u8::try_from(c).ok())
            .unwrap_or(1),
    ))
}

fn run() -> io::Result<ExitCode> {
    let usage = || io::Error::other(HELP);
    let mut args = std::env::args_os().skip(1);
    let mut options = BTreeMap::new();
    let mut positional = Vec::new();
    while let Some(arg) = args.next() {
        if arg == "-h" || arg == "--help" {
            println!("{HELP}");
            return Ok(ExitCode::SUCCESS);
        }
        if arg == "--" {
            positional.extend(args);
            break;
        }
        if let Some(flag) = arg.to_str().filter(|s| s.starts_with('-')) {
            let (key, value) = match flag.split_once('=') {
                Some((key, value)) => (key, OsString::from(value)),
                None => (flag, args.next().ok_or_else(usage)?),
            };
            if value.is_empty() || options.insert(key.to_owned(), value).is_some() {
                return Err(usage());
            }
        } else {
            positional.push(arg);
        }
    }
    let [action, input] = &positional[..] else {
        return Err(usage());
    };
    let query = options.remove("--query");
    let node = options.remove("--node").unwrap_or_else(|| "node".into());
    if action == "transcribe" {
        let dir = options.remove("--model-dir").ok_or_else(usage)?;
        let out = options.remove("--out").ok_or_else(usage)?;
        let cli = options
            .remove("--whisper-cli")
            .unwrap_or_else(|| "whisper-cli".into());
        let gate = options
            .remove("--threshold")
            .unwrap_or_else(|| "0.008".into());
        let threshold = gate
            .to_str()
            .and_then(|s| s.parse().ok())
            .ok_or_else(usage)?;
        if !options.is_empty() {
            return Err(usage());
        }
        transcribe(
            input.as_ref(),
            dir.as_ref(),
            out.as_ref(),
            threshold,
            cli.as_ref(),
        )?;
        return Ok(ExitCode::SUCCESS);
    }
    if action == "describe" {
        let lang = options.remove("--lang").unwrap_or_else(|| "zh".into());
        if options.is_empty() {
            return describe(
                input.as_ref(),
                lang.to_str().ok_or_else(usage)?,
                query.ok_or_else(usage)?.as_ref(),
                node.as_ref(),
            );
        }
    }
    Err(usage())
}

fn main() -> ExitCode {
    run().unwrap_or_else(|err| {
        eprintln!("atelier-voice: {err}");
        ExitCode::from(2)
    })
}
