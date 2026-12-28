#!/usr/bin/env python3
"""Sign a new, prompt-guided AI draft as an unfinished Atelier Provisional Mirror."""

from __future__ import annotations

import argparse
import io
import os
import re
from pathlib import Path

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
        "claim_generator_info": [{"name": NAME, "version": "2.1.0"}],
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


def verify_signed(c2pa, context, data: bytes) -> str:
    """Check labels, assertion references, content binding and signature locally."""
    with c2pa.Reader(MIME, io.BytesIO(data), context=context) as reader:
        if not reader.is_embedded():
            raise ValueError("Expected an embedded credential.")
        check_draft_profile(reader.get_active_manifest())
        result = reader.get_validation_results()
        validation = result["activeManifest"]
        success = {v["code"] for v in validation["success"]}
        failures = {v["code"] for v in validation.get("failure", [])}
        bound = {
            v["url"].split("/")[-1] for v in validation["success"] if v["code"] == "assertion.hashedURI.match"
        }
        if not {"claimSignature.validated", "assertion.dataHash.match"} <= success:
            raise ValueError("Cannot verify signature and image binding.")
        if not {INGREDIENT, DISCLOSURE, STATUS, "c2pa.actions.v2"} <= bound:
            raise ValueError("Cannot verify a required assertion.")
        state = reader.get_validation_state()
        if failures - {"signingCredential.untrusted"} or state not in ("Valid", "Trusted"):
            raise ValueError("Local C2PA checks failed.")
        trust = "trusted signer" if state == "Trusted" else "signer trust unverified"
        return f"signature valid, {trust}. SDK validator {result.get('specVersion', 'unknown')}"


def sign(source: bytes, cert_chain: bytes, key: bytes) -> tuple[bytes, str]:
    c2pa = checked_sdk()
    clean = strip_metadata(source)
    info = c2pa.C2paSignerInfo(c2pa.C2paSigningAlg.ES256, cert_chain, key, None)
    output = io.BytesIO()
    with c2pa.Context.from_dict(SETTINGS) as context:
        with (
            c2pa.Signer.from_info(info) as signer,
            c2pa.Builder(build_manifest(), context=context) as builder,
        ):
            builder.sign(signer, MIME, io.BytesIO(clean), output)
        signed = output.getvalue()
        state = verify_signed(c2pa, context, signed)
    return signed, state


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("draft", type=Path, help="Unsigned, single-frame PNG or JPEG")
    parser.add_argument("--out", type=Path, required=True, help="New, lossless signed .png path")
    parser.add_argument(
        "--cert", type=Path, required=True, help="Local signing certificate chain in PEM format"
    )
    parser.add_argument("--key", type=Path, required=True, help="Local ES256 private key file in PEM format")
    parser.add_argument(
        "--provisional-ai-draft",
        action="store_true",
        required=True,
        help="Confirm this is a prompt-guided unfinished AI draft, never a museum original.",
    )
    args = parser.parse_args()
    if args.out.suffix.lower() != ".png" or args.out.exists() or args.out.is_symlink():
        parser.error("Choose a new .png destination. Never overwrite a draft, certificate or key.")
    try:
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
    print(f"{TITLE}. Local C2PA check passed ({state}). The signer's identity may be visible to recipients.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
