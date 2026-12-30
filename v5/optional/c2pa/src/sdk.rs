//! No default HTTP feature, no timestamp authority, no external manifests.
//! SDK errors may contain credential details, so only return local messages.
use crate::{
    Asset, Result, pixels,
    profile::{self, INGREDIENT, MIME},
};
use c2pa::{Builder, Context, Reader, Settings, SigningAlg, ValidationState, create_signer};
use serde_json::{json, to_value};
use std::io::Cursor;

fn offline() -> Result<Context> {
    let settings = json!({
        "core": {"allowed_network_hosts": [], "allow_redirects": false},
        "verify": {"remote_manifest_fetch": false, "ocsp_fetch": false, "verify_after_reading": true, "verify_trust": true},
        "builder": {"thumbnail": {"enabled": false}}
    });
    let settings = Settings::new()
        .with_json(&settings.to_string())
        .map_err(|_| "Invalid offline SDK settings.")?;
    Context::new()
        .with_settings(settings)
        .map_err(|_| "Cannot enable offline verification.")
}

pub fn sign(asset: &Asset, cert: &[u8], key: &[u8]) -> Result<Vec<u8>> {
    let signer = create_signer::from_keys(cert, key, SigningAlg::Es256, None)
        .map_err(|_| "Check the ES256 key and certificate chain.")?;
    let mut builder = Builder::from_context(offline()?)
        .with_definition(asset.manifest.clone())
        .map_err(|_| "Invalid manifest definition.")?;
    let mut output = Cursor::new(Vec::new());
    builder
        .sign(
            signer.as_ref(),
            MIME,
            &mut Cursor::new(&asset.png),
            &mut output,
        )
        .map_err(|_| "Signing failed. Check the image, ES256 key and certificate chain.")?;
    Ok(output.into_inner())
}

pub fn verify(asset: &Asset, signed: &[u8]) -> Result<String> {
    let reader = Reader::from_context(offline()?)
        .with_stream(MIME, Cursor::new(signed))
        .map_err(|_| "Cannot read the signed PNG.")?;
    if !reader.is_embedded() {
        return Err("Expected an embedded credential.");
    }
    let manifest = reader.active_manifest().ok_or("Missing active manifest.")?;
    let actual = to_value(manifest).map_err(|_| "Cannot read the active claim.")?;
    profile::check(&actual, &asset.manifest)?;

    let result = reader
        .validation_results()
        .ok_or("Missing SDK validation.")?;
    let active = result
        .active_manifest()
        .ok_or("Missing active validation.")?;
    for code in ["claimSignature.validated", "assertion.dataHash.match"] {
        if !active.success().iter().any(|s| s.code() == code) {
            return Err("Cannot verify signature and image binding.");
        }
    }
    let assertions = manifest.assertions().iter().map(|a| a.label());
    let ingredient = asset.manifest["ingredients"]
        .is_array()
        .then_some(INGREDIENT);
    for label in assertions.chain(ingredient) {
        if !active.success().iter().any(|s| {
            s.code() == "assertion.hashedURI.match"
                && s.url().and_then(|url| url.rsplit('/').next()) == Some(label)
        }) {
            return Err("Cannot verify a required assertion.");
        }
    }
    if active
        .failure()
        .iter()
        .any(|s| s.code() != "signingCredential.untrusted")
    {
        return Err("Local C2PA checks failed.");
    }
    let trust = match reader.validation_state() {
        ValidationState::Trusted => "trusted signer",
        ValidationState::Valid => "signer trust unverified",
        ValidationState::Invalid => return Err("Invalid local credential."),
    };
    pixels::compare(&asset.png, signed)?;
    let report = to_value(result).map_err(|_| "Cannot inspect SDK report.")?;
    let version = report["specVersion"].as_str().unwrap_or("unknown");
    Ok(format!("signature valid, {trust}. SDK validator {version}"))
}
