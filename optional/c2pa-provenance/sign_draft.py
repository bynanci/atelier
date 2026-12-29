#!/usr/bin/env python3
"""Sign a provisional AI draft or a verified, locally rendered stroke replay."""

from __future__ import annotations

import argparse
import io
import json
import sys
import os
import re
from pathlib import Path

VERSION = "2.9.0"
NAME = "Atelier Provisional Mirror"
TITLE = NAME + " · Unfinished provisional AI draft"
STATUS = "dev.bynanci.atelier.provisional"
INGREDIENT = "c2pa.ingredient.v3"
DISCLOSURE = "c2pa.ai-disclosure"
MODEL = "c2pa.types.model"
SOURCE = "http://cv.iptc.org/newscodes/digitalsourcetype/trainedAlgorithmicMedia"
MIME = "image/png"
SETTINGS = {
    "core": {"allowed_network_hosts": [], "allow_redirects": False},
    "verify": {"remote_manifest_fetch": False, "ocsp_fetch": False, "verify_after_reading": True},
    "builder": {"thumbnail": {"enabled": False}},
}


def version_at_least(version: str, floor: tuple[int, int, int]) -> bool:
    """Refuse missing, ambiguous and pre-release versions."""
    return (
        isinstance(version, str)
        and bool(re.fullmatch(r"\d+\.\d+\.\d+", version))
        and tuple(map(int, version.split("."))) >= floor
    )


def checked_sdk():
    try:
        import c2pa
    except (ImportError, OSError, RuntimeError) as exc:
        raise ValueError("Install the isolated C2PA requirements before signing.") from exc
    native = getattr(c2pa, "sdk_version", None)
    if not (
        version_at_least(getattr(c2pa, "__version__", ""), (0, 39, 2))
        and callable(native)
        and version_at_least(native(), (0, 91, 1))
    ):
        raise ValueError("Refusing outdated SDK. Require c2pa-python >= 0.39.2 and c2pa-rs >= 0.91.1.")
    return c2pa


def build_manifest() -> dict:
    """C2PA 2.5 §§16.4, 16.5, 16.8.2. No original bytes, prompt, source path or model identifier."""
    # For claim v2 the SDK serializes this typed input as c2pa.ingredient.v3.
    # No embedded or remote model is required for a private model ingredient.
    return {
        "claim_version": 2,
        "claim_generator_info": [{"name": NAME, "version": VERSION}],
        "title": TITLE,
        "format": MIME,
        "ingredients": [
            {
                "title": "Generative image model",
                "format": "application/octet-stream",
                "relationship": "inputTo",
                "data_types": [{"type": MODEL}],
                "description": "AI model used to generate an unfinished atmospheric draft.",
            }
        ],
        "assertions": [
            {
                "label": "c2pa.actions.v2",
                "data": {
                    # §16.4.1.3 requires a boolean. The signer receives a
                    # draft without a complete history of the model's edits.
                    "allActionsIncluded": False,
                    "actions": [
                        {"action": "c2pa.created", "digitalSourceType": SOURCE, "description": TITLE}
                    ],
                },
            },
            {
                "label": DISCLOSURE,
                "data": {
                    "modelType": MODEL,
                    "contentProfile": {"humanOversightLevel": "prompt_guided"},
                },
            },
            {
                "label": STATUS,
                "data": {
                    "name": NAME,
                    "status": "unfinished provisional AI draft",
                    "finishedArtwork": False,
                    "museumOriginal": False,
                },
            },
        ],
    }


def strip_metadata(data: bytes) -> bytes:
    """Bake in orientation, then rebuild one lossless PNG from decoded pixels only."""
    try:
        from PIL import Image, ImageOps
    except ImportError as exc:
        raise ValueError("Install the isolated Pillow requirement before signing.") from exc
    if b"caBX" in data or b"c2pa" in data or b"dcterms:provenance" in data:
        raise ValueError("Choose a fresh draft. Existing provenance must be preserved.")
    with Image.open(io.BytesIO(data), formats=("JPEG", "PNG")) as original:
        if getattr(original, "n_frames", 1) != 1 or original.mode not in {"P", "L", "LA", "RGB", "RGBA"}:
            raise ValueError("Use a single 8-bit RGB, grayscale or palette PNG/JPEG draft.")
        if original.format == "PNG" and data[24] == 16:
            raise ValueError("Use an 8-bit draft to avoid losing precision.")
        mode = "RGBA" if "A" in original.mode or "transparency" in original.info else "RGB"
        oriented = ImageOps.exif_transpose(original).convert(mode)
        # Do not copy image.info. Even an apparently empty EXIF dictionary
        # can coexist with GPS, XMP, comments or a full source thumbnail.
        clean = Image.frombytes(mode, oriented.size, oriented.tobytes())
        target = io.BytesIO()
        clean.save(target, format="PNG")
    return target.getvalue()


def check_draft_profile(manifest: dict) -> None:
    """Check our strict subset of C2PA 2.5 §§16.4, 16.5, 16.8.2 and G.5.14.

    ValidationResults.specVersion describes the SDK validator. Its generic
    signature checks alone do not enforce the 2.5 AI disclosure vocabulary.
    """
    if not manifest or manifest.get("claim_version") != 2 or manifest.get("title") != TITLE:
        raise ValueError("Embedded provisional claim missing.")
    items = manifest.get("ingredients", [])
    if (
        len(items) != 1
        or items[0].get("label") != INGREDIENT
        or items[0].get("relationship") != "inputTo"
        or items[0].get("data_types") != [{"type": MODEL}]
        or any(k in items[0] for k in ("data", "thumbnail", "informational_uri"))
    ):
        raise ValueError("Expected a metadata-only c2pa.ingredient.v3 model.")
    assertions = {a["label"]: a["data"] for a in manifest.get("assertions", [])}
    if assertions.get(DISCLOSURE) != {
        "modelType": MODEL,
        "contentProfile": {"humanOversightLevel": "prompt_guided"},
    }:
        raise ValueError("Missing or unexpected C2PA 2.5 AI disclosure.")
    history = assertions.get("c2pa.actions.v2", {})
    if history.get("allActionsIncluded") is not False:
        raise ValueError("The draft must declare that its action history may be incomplete.")
    actions = history.get("actions", [])
    if (
        len(actions) != 1
        or actions[0].get("action") != "c2pa.created"
        or actions[0].get("digitalSourceType") != SOURCE
    ):
        raise ValueError("Expected a prompt-guided image creation action.")
    status = assertions.get(STATUS, {})
    if (
        status.get("name") != NAME
        or status.get("status") != "unfinished provisional AI draft"
        or status.get("finishedArtwork") is not False
        or status.get("museumOriginal") is not False
    ):
        raise ValueError("Missing unfinished draft designation.")


CHRONICLE = "io.github.bynanci.atelier.chronicle"
REPLAY = "Atelier · Stroke replay"
DIGITAL_SOURCE = "http://cv.iptc.org/newscodes/digitalsourcetype/"
SOURCES = {"simulated_study": "algorithmicMedia", "human_marks": "digitalCreation"}


def read_chronicle(path: Path):
    # Lazy and local. The provisional AI workflow remains usable by itself.
    sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "skills/atelier/scripts"))
    import chronicle

    return chronicle.read_log(path)


def replay_image(log) -> bytes:
    import chronicle_frames

    return chronicle_frames.final_png(*log[:2])


def chronicle_manifest(log) -> dict:
    """A replay has exactly the source groups in the verified JSONL, in order."""
    header, strokes, root = log
    groups, actions = [], []
    for origin, code in SOURCES.items():
        count = sum(s["origin"] == origin for s in strokes)
        if not count:
            continue
        source = DIGITAL_SOURCE + code
        groups.append({"origin": origin, "count": count, "digitalSourceType": source})
        actions.append({
            "action": "c2pa.edited" if actions else "c2pa.created",
            "digitalSourceType": source,
            "description": "Simulated material study" if origin == "simulated_study" else "Recorded pen layer",
        })
    return {
        "claim_version": 2,
        "claim_generator_info": [{"name": "Atelier Chronicle", "version": VERSION}],
        "title": REPLAY,
        "format": MIME,
        "assertions": [
            {"label": "c2pa.actions.v2", "data": {"allActionsIncluded": False, "actions": actions}},
            {"label": CHRONICLE, "data": {
                "schema": header["schema"], "chain": "SHA-256", "root": root, "count": len(strokes),
                "sources": groups, "museumOriginal": False, "physicalInputVerified": False,
            }},
        ],
    }


def check_chronicle_profile(manifest, log):
    if (not manifest or manifest.get("claim_version") != 2 or manifest.get("title") != REPLAY
            or manifest.get("ingredients")):
        raise ValueError("Expected a standalone chronicle claim.")
    actual = manifest.get("assertions", [])
    expected = chronicle_manifest(log)["assertions"]
    if len(actual) != len(expected):
        raise ValueError("Unexpected replay assertions.")
    for item in expected:
        matches = [a["data"] for a in actual if a["label"] == item["label"]]
        if json.dumps(matches, sort_keys=True) != json.dumps([item["data"]], sort_keys=True):
            raise ValueError("Chronicle root, source types or actions do not match.")


def verify_replay_pixels(data: bytes, log) -> None:
    from PIL import Image

    with Image.open(io.BytesIO(data), formats=("PNG",)) as actual:
        if (actual.size != (log[0]["width"], log[0]["height"]) or actual.mode != "RGB"
                or actual.n_frames != 1 or actual.getexif() or "transparency" in actual.info):
            raise ValueError("Unexpected replay format.")
        with Image.open(io.BytesIO(replay_image(log))) as expected:
            if actual.tobytes() != expected.tobytes():
                raise ValueError("Signed image does not match the verified replay.")


def verify_chronicle(data: bytes, log) -> str:
    c2pa = checked_sdk()
    with c2pa.Context.from_dict(SETTINGS) as context:
        return verify_signed(c2pa, context, data, log)


def verify_signed(c2pa, context, data: bytes, log=None) -> str:
    """Check labels, assertion references, content binding and signature locally."""
    with c2pa.Reader(MIME, io.BytesIO(data), context=context) as reader:
        if not reader.is_embedded():
            raise ValueError("Expected an embedded credential.")
        if log is None:
            check_draft_profile(reader.get_active_manifest())
            required = {INGREDIENT, DISCLOSURE, STATUS, "c2pa.actions.v2"}
        else:
            check_chronicle_profile(reader.get_active_manifest(), log)
            required = {CHRONICLE, "c2pa.actions.v2"}
        result = reader.get_validation_results()
        validation = result["activeManifest"]
        success = {v["code"] for v in validation["success"]}
        failures = {v["code"] for v in validation.get("failure", [])}
        bound = {
            v["url"].split("/")[-1] for v in validation["success"] if v["code"] == "assertion.hashedURI.match"
        }
        if not {"claimSignature.validated", "assertion.dataHash.match"} <= success:
            raise ValueError("Cannot verify signature and image binding.")
        if not required <= bound:
            raise ValueError("Cannot verify a required assertion.")
        state = reader.get_validation_state()
        if failures - {"signingCredential.untrusted"} or state not in ("Valid", "Trusted"):
            raise ValueError("Local C2PA checks failed.")
        if log is not None:
            verify_replay_pixels(data, log)
        trust = "trusted signer" if state == "Trusted" else "signer trust unverified"
        return f"signature valid, {trust}. SDK validator {result.get('specVersion', 'unknown')}"


def sign(source: bytes, cert_chain: bytes, key: bytes) -> tuple[bytes, str]:
    return _sign(source, cert_chain, key)


def sign_chronicle(path: Path, cert_chain: bytes, key: bytes) -> tuple[bytes, str]:
    log = read_chronicle(path)
    return _sign(replay_image(log), cert_chain, key, log)


def _sign(source: bytes, cert_chain: bytes, key: bytes, log=None) -> tuple[bytes, str]:
    c2pa = checked_sdk()
    clean = strip_metadata(source) if log is None else source
    manifest = build_manifest() if log is None else chronicle_manifest(log)
    info = c2pa.C2paSignerInfo(c2pa.C2paSigningAlg.ES256, cert_chain, key, None)
    output = io.BytesIO()
    with c2pa.Context.from_dict(SETTINGS) as context:
        with (
            c2pa.Signer.from_info(info) as signer,
            c2pa.Builder(manifest, context=context) as builder,
        ):
            builder.sign(signer, MIME, io.BytesIO(clean), output)
        signed = output.getvalue()
        state = verify_signed(c2pa, context, signed, log)
    return signed, state


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("draft", nargs="?", type=Path, help="Unsigned, single-frame PNG or JPEG")
    parser.add_argument("--out", type=Path, required=True, help="New, lossless signed .png path")
    parser.add_argument(
        "--cert", type=Path, required=True, help="Local signing certificate chain in PEM format"
    )
    parser.add_argument("--key", type=Path, required=True, help="Local ES256 private key file in PEM format")
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--chronicle", type=Path, help="Verify JSONL and sign only the replay rendered from it")
    mode.add_argument(
        "--provisional-ai-draft",
        action="store_true",
        help="Confirm this is a prompt-guided unfinished AI draft, never a museum original.",
    )
    args = parser.parse_args()
    if bool(args.draft) != args.provisional_ai_draft:
        parser.error("Provide a draft only with --provisional-ai-draft. --chronicle renders its own PNG.")
    if args.out.suffix.lower() != ".png" or args.out.exists() or args.out.is_symlink():
        parser.error("Choose a new .png destination. Never overwrite a draft, certificate or key.")
    try:
        if args.chronicle:
            signed, state = sign_chronicle(args.chronicle, args.cert.read_bytes(), args.key.read_bytes())
        else:
            signed, state = sign(args.draft.read_bytes(), args.cert.read_bytes(), args.key.read_bytes())
        with open(args.out, "xb", opener=lambda name, flags: os.open(name, flags, 0o600)) as target:
            target.write(signed)
    except ValueError as exc:
        parser.error(str(exc))
    except Exception:
        # Native errors may include local credential details.
        parser.error(
            "Signing failed. Check the input, optional dependencies, ES256 key and certificate chain."
        )
    print(f"{REPLAY if args.chronicle else TITLE}. Local C2PA check passed ({state}). The signer's identity may be visible to recipients.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
