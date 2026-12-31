use super::*;
use image::{ExtendedColorType, ImageEncoder, codecs::png::PngEncoder};
use libjpeg_turbo_rs::{Encoder, PixelFormat};
use serde_json::json;
use tempfile::tempdir;

// Little-endian TIFF containing a 90-degree orientation, a camera string
// and a GPS IFD with a latitude reference. Never use a real user's metadata.
const EXIF: &[u8] = b"II*\0\x08\0\0\0\x03\0\
    \x12\x01\x03\0\x01\0\0\0\x06\0\0\0\
    \x0f\x01\x02\0\x08\0\0\0\x32\0\0\0\
    \x25\x88\x04\0\x01\0\0\0\x3a\0\0\0\
    \0\0\0\0PRIVATE\0\x01\0\x01\0\x02\0\x02\0\0\0N\0\0\0\0\0\0\0";

fn default_tdm() -> Value {
    profile::tdm_assertion("notAllowed", None).unwrap()
}

fn png(pixels: &[u8], color: ExtendedColorType, exif: bool) -> Vec<u8> {
    let mut out = vec![];
    let mut enc = PngEncoder::new(&mut out);
    if exif {
        enc.set_exif_metadata(EXIF.to_vec()).unwrap();
    }
    enc.write_image(pixels, 3, 2, color).unwrap();
    out
}

fn contains(data: &[u8], marker: &[u8]) -> bool {
    data.windows(marker.len()).any(|part| part == marker)
}

#[test]
fn rotate_and_strip_private_metadata_for_png_and_jpeg() {
    let rgb: Vec<u8> = (0..18).collect();
    for bytes in [
        png(&rgb, ExtendedColorType::Rgb8, true),
        Encoder::new(&rgb, 3, 2, PixelFormat::Rgb)
            .exif_data(EXIF)
            .encode()
            .unwrap(),
    ] {
        assert!(contains(&bytes, b"PRIVATE"));
        let clean = pixels::clean(&bytes).unwrap();
        assert!(!contains(&clean, b"PRIVATE"));
        assert!(!contains(&clean, b"eXIf"));
        let image = image::load_from_memory(&clean).unwrap();
        assert_eq!((image.width(), image.height()), (2, 3));
        if bytes[0] == 0x89 {
            assert_eq!(&image.as_bytes()[0..3], &[9, 10, 11]);
        }
    }
}

#[test]
fn preserve_transparency_and_refuse_existing_claims_or_precision_loss() {
    let rgba: Vec<u8> = (0..24).collect();
    let source = png(&rgba, ExtendedColorType::Rgba8, false);
    let clean = pixels::clean(&source).unwrap();
    assert_eq!(image::load_from_memory(&clean).unwrap().as_bytes(), rgba);
    assert!(pixels::clean(&png(&[0; 36], ExtendedColorType::Rgb16, false)).is_err());
    for label in ["caBX", "c2pa", "dcterms:provenance"] {
        assert!(pixels::clean(&[source.as_slice(), label.as_bytes()].concat()).is_err());
    }
}

#[test]
fn require_consent_and_exclusive_modes() {
    let base = [
        "atelier-c2pa",
        "--cert",
        "cert",
        "--key",
        "key",
        "--out",
        "new.png",
    ];
    let parse = |args: &[&str]| Args::try_parse_from(base.iter().chain(args));
    assert!(parse(&["draft.png"]).is_err());
    assert!(parse(&["--provisional-ai-draft"]).is_err());
    assert!(parse(&["--chronicle", "log.jsonl", "draft.png"]).is_err());
    assert!(
        parse(&[
            "--chronicle",
            "log.jsonl",
            "draft.png",
            "--provisional-ai-draft"
        ])
        .is_err()
    );
    assert!(parse(&["--chronicle", "log.jsonl"]).is_ok());
    assert!(parse(&["draft.png", "--provisional-ai-draft"]).is_ok());
    let verify = ["verify", "log.jsonl", "signed.png", "digest"];
    let global = [
        "--verifier",
        "/verify_chronicle_chain.js",
        "--node",
        "/node",
    ];
    for args in [[&verify[..], &global[..]], [&global[..], &verify[..]]] {
        let parsed = Args::try_parse_from(
            ["atelier-c2pa"]
                .into_iter()
                .chain(args.into_iter().flatten().copied()),
        )
        .unwrap();
        assert!(matches!(parsed.command, Some(Operation::Verify { .. })));
    }
}

#[test]
fn reject_profile_changes_and_undeclared_sources() {
    let expected = profile::draft(default_tdm());
    let tdm = expected["assertions"]
        .as_array()
        .unwrap()
        .iter()
        .find(|a| a["label"] == "cawg.training-mining")
        .unwrap();
    assert_eq!(tdm["data"]["entries"].as_object().unwrap().len(), 4);
    for name in [
        "cawg.ai_generative_training",
        "cawg.ai_training",
        "cawg.ai_inference",
        "cawg.data_mining",
    ] {
        assert_eq!(tdm["data"]["entries"][name]["use"], "notAllowed");
    }
    assert!(profile::tdm_assertion("invalid", None).is_err());
    let mut allowed = profile::draft(profile::tdm_assertion("allowed", None).unwrap());
    // The C2PA SDK assigns this ingredient label when it finalizes the claim.
    allowed["ingredients"][0]["label"] = json!(profile::INGREDIENT);
    assert!(profile::check(&allowed, &expected).is_err());
    profile::check(&allowed, &allowed).unwrap();
    assert!(!allowed["assertions"].as_array().unwrap().iter().any(|a| {
        a["label"]
            .as_str()
            .is_some_and(|label| label.starts_with("cawg.social_"))
    }));
    let mut actual = expected.clone();
    actual["ingredients"][0]["label"] = json!(profile::INGREDIENT);
    profile::check(&actual, &expected).unwrap();
    for (path, value) in [
        ("/ingredients/0/label", json!("c2pa.ingredient.v2")),
        ("/assertions/0/data/allActionsIncluded", json!(0)),
        (
            "/assertions/1/data/contentProfile/humanOversightLevel",
            json!("human_validated"),
        ),
        ("/assertions/2/data/museumOriginal", json!(true)),
        ("/assertions/2/data/finishedArtwork", json!(true)),
    ] {
        let mut modified = actual.clone();
        *modified.pointer_mut(path).unwrap() = value;
        assert!(profile::check(&modified, &expected).is_err());
    }
    let header = json!({"schema":"atelier.chronicle/v1"});
    let root = "a".repeat(64);
    for origin in ["simulated_study", "human_marks"] {
        let claim =
            profile::chronicle(&header, &[json!({"origin":origin})], &root, default_tdm()).unwrap();
        assert_eq!(
            claim["assertions"][0]["data"]["actions"][0]["action"],
            "c2pa.created"
        );
        assert_eq!(
            claim["assertions"][1]["data"]["sources"][0]["origin"],
            origin
        );
    }
    assert!(
        profile::chronicle(
            &header,
            &[json!({"origin":"unknown"})],
            &root,
            default_tdm()
        )
        .is_err()
    );
    assert!(profile::chronicle(&header, &[], &root, default_tdm()).is_err());
}

#[test]
fn provisional_soft_binding_is_custom_offline_and_fail_closed() {
    let claim = profile::soft_binding("0123456789abcdef", 640, 288, None).unwrap();
    assert_eq!(claim["label"], profile::SOFT_BINDING);
    assert_eq!(claim["data"]["algorithm"], "dHash-64");
    assert!(
        profile::soft_binding(
            "0123456789abcdef",
            640,
            288,
            Some("https://resolver.example/{digest}")
        )
        .is_ok()
    );
    for digest in ["0123456789ABCDEF", "not-a-hash"] {
        assert!(profile::soft_binding(digest, 640, 288, None).is_err());
    }
    assert!(profile::soft_binding("0123456789abcdef", 0, 288, None).is_err());
    assert!(
        profile::soft_binding(
            "0123456789abcdef",
            640,
            288,
            Some("http://resolver.example/{digest}")
        )
        .is_err()
    );
}

fn issue_fixture(dir: &Path) {
    let openssl = |args: &[&str]| {
        let status = Command::new("openssl")
            .current_dir(dir)
            .args(args)
            .output()
            .expect("Install OpenSSL for tests");
        assert!(
            status.status.success(),
            "Unable to generate disposable test certificate"
        );
    };
    openssl(&[
        "req",
        "-new",
        "-x509",
        "-newkey",
        "ec",
        "-pkeyopt",
        "ec_paramgen_curve:P-256",
        "-nodes",
        "-keyout",
        "root-key.pem",
        "-days",
        "1",
        "-subj",
        "/O=Atelier tests/CN=Test Root",
        "-addext",
        "basicConstraints=critical,CA:TRUE",
        "-addext",
        "keyUsage=critical,keyCertSign,cRLSign",
        "-addext",
        "subjectKeyIdentifier=hash",
        "-out",
        "root.pem",
    ]);
    openssl(&[
        "req",
        "-new",
        "-newkey",
        "ec",
        "-pkeyopt",
        "ec_paramgen_curve:P-256",
        "-nodes",
        "-keyout",
        "key.pem",
        "-subj",
        "/O=Atelier tests/CN=Disposable ES256",
        "-out",
        "leaf.csr",
    ]);
    fs::write(dir.join("extensions"), "basicConstraints=critical,CA:FALSE\nkeyUsage=critical,digitalSignature\nextendedKeyUsage=emailProtection\nsubjectKeyIdentifier=hash\nauthorityKeyIdentifier=keyid\n").unwrap();
    openssl(&[
        "x509",
        "-req",
        "-in",
        "leaf.csr",
        "-CA",
        "root.pem",
        "-CAkey",
        "root-key.pem",
        "-days",
        "1",
        "-extfile",
        "extensions",
        "-out",
        "leaf.pem",
    ]);
    let read = |file| fs::read(dir.join(file)).unwrap();
    fs::write(
        dir.join("chain.pem"),
        [read("leaf.pem"), read("root.pem")].concat(),
    )
    .unwrap();
}

#[test]
fn real_draft_signing_requires_matching_key_and_new_private_output() {
    let dir = tempdir().unwrap();
    issue_fixture(dir.path());
    let source = dir.path().join("private-input.png");
    let target = dir.path().join("copy.png");
    let input = png(&[34; 18], ExtendedColorType::Rgb8, true);
    fs::write(&source, &input).unwrap();
    let sign = |key| {
        run(Args {
            chronicle: None,
            draft: Some(source.clone()),
            provisional_ai_draft: true,
            cert: Some(dir.path().join("chain.pem")),
            key: Some(dir.path().join(key)),
            tdm_policy: TdmPolicy::NotAllowed,
            tdm_constraint: None,
            soft_binding: None,
            out: Some(target.clone()),
            node: None,
            verifier: None,
            command: None,
        })
    };
    assert!(sign("root-key.pem").is_err());
    assert!(!target.exists());
    let message = sign("key.pem").unwrap();
    assert!(message.contains("signer trust unverified"));
    assert!(sign("key.pem").is_err());
    let signed = fs::read(&target).unwrap();
    assert_eq!(input, fs::read(source).unwrap());
    assert!(!contains(&signed, b"PRIVATE"));
    assert!(!contains(&signed, b"private-input.png"));
    assert!(contains(&signed, b"c2pa.ingredient.v3"));
    assert!(contains(&signed, b"c2pa.ai-disclosure"));
    assert!(pixels::clean(&signed).is_err());
    #[cfg(unix)]
    assert_eq!(
        std::os::unix::fs::PermissionsExt::mode(&target.metadata().unwrap().permissions()) & 0o777,
        0o600
    );
}

#[test]
fn real_mixed_replay_rejects_wrong_root_pixels_or_broken_binding() {
    let dir = tempdir().unwrap();
    issue_fixture(dir.path());
    let cert = fs::read(dir.path().join("chain.pem")).unwrap();
    let key = fs::read(dir.path().join("key.pem")).unwrap();
    let header = json!({"schema":"atelier.chronicle/v1","width":3,"height":2});
    let strokes = [
        json!({"origin":"simulated_study"}),
        json!({"origin":"human_marks"}),
    ];
    let asset = Asset {
        manifest: profile::chronicle(&header, &strokes, &"a".repeat(64), default_tdm()).unwrap(),
        png: png(&[48; 18], ExtendedColorType::Rgb8, false),
    };
    pixels::check_replay(&asset.png, &header).unwrap();
    let mut signed = sdk::sign(&asset, &cert, &key).unwrap();
    let status = sdk::verify(&asset, &signed).unwrap();
    assert!(status.contains("signer trust unverified"));
    assert!(contains(&signed, b"algorithmicMedia") && contains(&signed, b"digitalCreation"));
    assert!(!contains(&signed, b"c2pa.ai-disclosure"));
    let mut modified = Asset {
        manifest: profile::chronicle(&header, &strokes, &"b".repeat(64), default_tdm()).unwrap(),
        png: asset.png.clone(),
    };
    assert!(sdk::verify(&modified, &signed).is_err());
    modified.manifest = asset.manifest.clone();
    modified.png = png(&[49; 18], ExtendedColorType::Rgb8, false);
    assert!(sdk::verify(&modified, &signed).is_err());
    let index = signed.windows(4).position(|w| w == b"IDAT").unwrap() + 5;
    signed[index] ^= 1;
    assert!(sdk::verify(&asset, &signed).is_err());
}

#[test]
fn tdm_requires_consistent_public_terms_and_no_identity() {
    for policy in ["allowed", "notAllowed"] {
        assert!(profile::tdm_assertion(policy, Some("private")).is_err());
    }
    for invalid in [
        None,
        Some("  "),
        Some("terms\nsecret"),
        Some("x".repeat(1025).as_str()),
    ] {
        assert!(profile::tdm_assertion("constrained", invalid).is_err());
    }
    let tdm = profile::tdm_assertion("constrained", Some("Only with advance permission")).unwrap();
    let entries = tdm["data"]["entries"].as_object().unwrap();
    assert_eq!(entries.len(), 4);
    assert!(entries.values().all(
        |e| *e == json!({"use":"constrained","constraint_info":"Only with advance permission"})
    ));
    let mut actual = profile::draft(tdm);
    actual["ingredients"][0]["label"] = json!(profile::INGREDIENT);
    let mut wrong = actual.clone();
    wrong["assertions"][3]["data"]["entries"]["cawg.ai_inference"]["use"] = json!("allowed");
    assert!(profile::check(&wrong, &actual).is_err());
    let mut identity = actual.clone();
    identity["assertions"]
        .as_array_mut()
        .unwrap()
        .push(json!({"label":"cawg.identity","data":{}}));
    assert!(profile::check(&identity, &actual).is_err());
}

fn sample_raster(w: u32, h: u32, rgba: impl Fn(u32, u32) -> [u8; 4]) -> Vec<u8> {
    let pixels = image::RgbaImage::from_fn(w, h, |x, y| image::Rgba(rgba(x, y)));
    let mut bytes = Vec::new();
    PngEncoder::new(&mut bytes)
        .write_image(&pixels, w, h, ExtendedColorType::Rgba8)
        .unwrap();
    bytes
}

#[test]
fn dhash_js_parity_and_featureless_iscc() {
    for (alpha, expected) in [(255, "0808080808080808"), (0, "0000000000000000")] {
        let bytes = sample_raster(9, 8, |x, _| {
            let c = if x < 4 { 255 } else { 0 };
            [c, c, c, alpha]
        });
        let dhash = Provider::Dhash64.assertion(&bytes).unwrap();
        assert_eq!(dhash["data"]["digest"], expected);
    }
    let uniform = sample_raster(32, 32, |_, _| [255; 4]);
    let code = Provider::Iscc.assertion(&uniform).unwrap();
    let seq: Vec<u8> = serde_json::from_value(code["data"]["blocks"][0]["value"].clone()).unwrap();
    assert_eq!(seq.len(), 68);
    let units = iscc_lib::codec::decode_seq(&seq).unwrap();
    assert_eq!(
        units[0],
        iscc_lib::gen_data_code_v0(&uniform, 256).unwrap().iscc
    );
    assert_eq!(
        units[1],
        iscc_lib::gen_instance_code_v0(&uniform, 256).unwrap().iscc
    );
}

#[test]
fn sign_read_and_recompute_both_local_fingerprints() {
    let dir = tempdir().unwrap();
    issue_fixture(dir.path());
    let cert = fs::read(dir.path().join("chain.pem")).unwrap();
    let key = fs::read(dir.path().join("key.pem")).unwrap();
    let header = json!({"schema":"atelier.chronicle/v1","width":32,"height":32});
    let image = sample_raster(32, 32, |x, y| {
        [
            (x * y) as u8,
            (x * 17 + y * 91) as u8,
            (x * 31 + y * 42) as u8,
            255,
        ]
    });
    let base = profile::chronicle(
        &header,
        &[json!({"origin":"human_marks"})],
        &"1".repeat(64),
        default_tdm(),
    )
    .unwrap();
    let local = Asset {
        png: image.clone(),
        manifest: base.clone(),
    };
    for provider in [Provider::Iscc, Provider::Dhash64] {
        let mut manifest = base.clone();
        manifest["assertions"][2] =
            profile::tdm_assertion("constrained", Some("Ask first")).unwrap();
        let binding = provider.assertion(&image).unwrap();
        if provider == Provider::Iscc {
            assert_eq!(binding["data"]["alg"], "io.iscc.v0");
            assert_eq!(
                binding["data"]["blocks"][0]["value"]
                    .as_array()
                    .unwrap()
                    .len(),
                102
            );
        }
        manifest["assertions"].as_array_mut().unwrap().push(binding);
        let asset = Asset {
            png: image.clone(),
            manifest,
        };
        let signed = sdk::sign(&asset, &cert, &key).unwrap();
        assert!(
            sdk::verify(&asset, &signed)
                .unwrap()
                .contains("constrained")
        );
        assert!(sdk::verify(&local, &signed).is_err());
        let recovered = sdk::verify_replay(&local, &signed).unwrap();
        assert!(recovered.contains("constrained"));
        assert!(!contains(&signed, b"cawg.identity"));
        if provider == Provider::Iscc {
            // CBOR byte-string header for 102 bytes precedes the image unit.
            assert!(contains(&signed, &[0x58, 0x66, 0x21, 0x07]));
        }
        let mut bad = Asset {
            png: image.clone(),
            manifest: asset.manifest.clone(),
        };
        bad.manifest["assertions"][3] = provider
            .assertion(&sample_raster(32, 32, |x, _| {
                [if x > 12 { 0 } else { 255 }, 0, 0, 255]
            }))
            .unwrap();
        let signed_bad = sdk::sign(&bad, &cert, &key).unwrap();
        assert!(sdk::verify_replay(&local, &signed_bad).is_err());
    }
    let mut old = base.clone();
    old["claim_generator_info"][0]["version"] = json!("5.0.1");
    old["assertions"].as_array_mut().unwrap().pop();
    let signed = sdk::sign(
        &Asset {
            png: image.clone(),
            manifest: old,
        },
        &cert,
        &key,
    )
    .unwrap();
    assert!(
        sdk::verify_replay(&local, &signed)
            .unwrap()
            .contains("undeclared")
    );
    let mut broken = base;
    broken["assertions"].as_array_mut().unwrap().pop();
    let signed = sdk::sign(
        &Asset {
            png: image,
            manifest: broken,
        },
        &cert,
        &key,
    )
    .unwrap();
    assert!(sdk::verify_replay(&local, &signed).is_err());
}
