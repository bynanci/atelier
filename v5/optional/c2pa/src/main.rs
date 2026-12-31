//! Optional, offline ES256 signer. Credentials never enter the replay process.
mod binding;
mod pixels;
use binding::{Provider, SoftBindingProvider};
mod profile;
mod sdk;

use std::{
    fs::{self, File, OpenOptions},
    io::{Read, Write},
    path::{Path, PathBuf},
    process::{Command, ExitCode},
};

use base64::{Engine, engine::general_purpose::STANDARD};
use clap::{Parser, Subcommand, ValueEnum};
use serde_json::Value;
use zeroize::Zeroizing;

type Result<T> = std::result::Result<T, &'static str>;
const MAX_IMAGE: u64 = 80 * 1024 * 1024;

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, ValueEnum)]
enum TdmPolicy {
    #[default]
    #[value(name = "notAllowed")]
    NotAllowed,
    #[value(name = "allowed")]
    Allowed,
    #[value(name = "constrained")]
    Constrained,
}

impl TdmPolicy {
    fn as_str(self) -> &'static str {
        match self {
            Self::NotAllowed => "notAllowed",
            Self::Allowed => "allowed",
            Self::Constrained => "constrained",
        }
    }
}

#[derive(Parser)]
#[command(version, about, subcommand_negates_reqs = true)]
struct Args {
    #[command(subcommand)]
    command: Option<Operation>,
    /// Unsigned single-frame PNG or JPEG. Requires explicit AI draft consent.
    #[arg(requires = "provisional_ai_draft", conflicts_with = "chronicle")]
    draft: Option<PathBuf>,
    /// Confirm an unfinished, prompt-guided AI draft.
    #[arg(long, requires = "draft", required_unless_present = "chronicle")]
    provisional_ai_draft: bool,
    /// Sign only the pixels rendered by Atelier from this validated log.
    #[arg(long, conflicts_with = "provisional_ai_draft")]
    chronicle: Option<PathBuf>,
    /// New PNG destination. The certificate holder may be visible to recipients.
    #[arg(long, required = true)]
    out: Option<PathBuf>,
    /// Local PEM certificate chain, leaf first.
    #[arg(long, required = true)]
    cert: Option<PathBuf>,
    /// Local ES256 PEM private key.
    #[arg(long, required = true)]
    key: Option<PathBuf>,
    /// CAWG v1.1 machine-readable TDM intent; this is not a DRM control.
    #[arg(long, value_enum, default_value = "notAllowed")]
    tdm_policy: TdmPolicy,
    /// Public terms required with constrained. Do not include private data.
    #[arg(long)]
    tdm_constraint: Option<String>,
    /// Include a local fingerprint. A copy can be correlated with the source.
    #[arg(long, value_enum)]
    soft_binding: Option<Provider>,
    /// Absolute Node executable path, otherwise use node on PATH.
    #[arg(long, global = true)]
    node: Option<PathBuf>,
    /// Absolute path to the trusted, locally installed verify_chronicle_chain.js.
    #[arg(long, global = true)]
    verifier: Option<PathBuf>,
}

#[derive(Subcommand)]
enum Operation {
    /// Re-render a pinned chronicle, verify the signature, attribution and exact pixels.
    Verify {
        chronicle: PathBuf,
        signed_png: PathBuf,
        expected_root: String,
    },
}

fn read(file: &Path, limit: u64) -> Result<Vec<u8>> {
    let input = File::open(file).map_err(|_| "Cannot open local file.")?;
    let info = input.metadata().map_err(|_| "Cannot inspect local file.")?;
    if !info.is_file() || info.len() > limit {
        return Err("Expected a bounded local file.");
    }
    let mut bytes = Vec::new();
    input
        .take(limit + 1)
        .read_to_end(&mut bytes)
        .map_err(|_| "Cannot read local file.")?;
    if bytes.len() as u64 > limit {
        return Err("Local file too large.");
    }
    Ok(bytes)
}

fn write_new(path: &Path, bytes: &[u8]) -> Result<()> {
    let mut options = OpenOptions::new();
    options.write(true).create_new(true);
    #[cfg(unix)]
    std::os::unix::fs::OpenOptionsExt::mode(&mut options, 0o600);
    let mut target = options
        .open(path)
        .map_err(|_| "Choose a new writable .png path.")?;
    if target
        .write_all(bytes)
        .and_then(|_| target.sync_all())
        .is_err()
    {
        drop(target);
        let _ = fs::remove_file(path);
        return Err("Cannot write signed PNG.");
    }
    Ok(())
}

struct Asset {
    png: Vec<u8>,
    manifest: Value,
}

fn replay(
    node: Option<&Path>,
    verifier: Option<&Path>,
    log: &Path,
    expected: Option<&str>,
    tdm: Value,
) -> Result<Asset> {
    let script = verifier
        .filter(|path| {
            path.is_absolute()
                && path.is_file()
                && path
                    .file_name()
                    .is_some_and(|s| s == "verify_chronicle_chain.js")
        })
        .ok_or("Supply --verifier with an absolute path to Atelier's verify_chronicle_chain.js.")?;
    if node.is_some_and(|path| !path.is_absolute() || !path.is_file()) {
        return Err("Expected an absolute path to the installed Node executable.");
    }
    let mut cmd = Command::new(node.unwrap_or_else(|| Path::new("node")));
    cmd.env_remove("NODE_OPTIONS")
        .arg(script)
        .arg("--replay-data");
    if let Some(root) = expected {
        cmd.arg("--expected-root").arg(root);
    }
    let log = log.canonicalize().map_err(|_| "Cannot open chronicle.")?;
    let result = cmd
        .arg(log)
        .output()
        .map_err(|_| "Cannot run the local Node verifier.")?;
    if !result.status.success() {
        return Err("Chronicle verification failed.");
    }
    let (header, strokes, root, encoded): (Value, Vec<Value>, String, String) =
        serde_json::from_slice(&result.stdout).map_err(|_| "Invalid replay response.")?;
    if expected.is_some_and(|e| e != root) {
        return Err("Chronicle root changed.");
    }
    let manifest = profile::chronicle(&header, &strokes, &root, tdm)?;
    let png = STANDARD
        .decode(encoded)
        .map_err(|_| "Invalid replay PNG.")?;
    pixels::check_replay(&png, &header)?;
    Ok(Asset { png, manifest })
}

fn run(args: Args) -> Result<String> {
    let node = args.node.as_deref();
    let verifier = args.verifier.as_deref();
    let tdm = profile::tdm_assertion(args.tdm_policy.as_str(), args.tdm_constraint.as_deref())?;
    if let Some(Operation::Verify {
        chronicle,
        signed_png,
        expected_root,
    }) = args.command
    {
        if args.draft.is_some()
            || args.chronicle.is_some()
            || args.cert.is_some()
            || args.key.is_some()
            || args.out.is_some()
            || args.provisional_ai_draft
            || args.tdm_policy != TdmPolicy::NotAllowed
            || args.tdm_constraint.is_some()
            || args.soft_binding.is_some()
        {
            return Err("Verification cannot be combined with signing options.");
        }
        let asset = replay(node, verifier, &chronicle, Some(&expected_root), tdm)?;
        return sdk::verify_replay(&asset, &read(&signed_png, MAX_IMAGE)?);
    }
    let out = args.out.ok_or("Missing --out.")?;
    if !out
        .extension()
        .is_some_and(|s| s.eq_ignore_ascii_case("png"))
        || out.symlink_metadata().is_ok()
    {
        return Err("Choose a new .png destination.");
    }
    let mut asset = match (args.chronicle, args.draft, args.provisional_ai_draft) {
        (Some(log), None, false) => replay(node, verifier, &log, None, tdm)?,
        (None, Some(draft), true) => Asset {
            png: pixels::clean(&read(&draft, MAX_IMAGE)?)?,
            manifest: profile::draft(tdm),
        },
        _ => return Err("Choose --chronicle or a draft with --provisional-ai-draft."),
    };
    if let Some(provider) = args.soft_binding {
        let assertion = provider.assertion(&asset.png)?;
        asset.manifest["assertions"]
            .as_array_mut()
            .ok_or("Invalid manifest.")?
            .push(assertion);
    }
    let cert = read(&args.cert.ok_or("Missing --cert.")?, 1024 * 1024)?;
    let key = Zeroizing::new(read(&args.key.ok_or("Missing --key.")?, 64 * 1024)?);
    let signed = sdk::sign(&asset, &cert, &key)?;
    let state = sdk::verify(&asset, &signed)?;
    write_new(&out, &signed)?;
    Ok(format!(
        "{}. Local C2PA check passed ({state}). The signer's identity may be visible to recipients.",
        asset.manifest["title"].as_str().unwrap_or_default()
    ))
}

fn main() -> ExitCode {
    match run(Args::parse()) {
        Ok(message) => {
            println!("{message}");
            ExitCode::SUCCESS
        }
        Err(error) => {
            eprintln!("{error}");
            ExitCode::FAILURE
        }
    }
}

#[cfg(test)]
mod tests;
