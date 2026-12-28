"""Always check manifest policy, use optional Pillow and c2pa-python for real round trips."""

import io
import os
import subprocess
import sys
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "optional" / "c2pa-provenance"))
import sign_draft as draft  # noqa: E402

try:
    from PIL import Image, PngImagePlugin, TiffImagePlugin
except ImportError:
    Image = None

try:
    import c2pa
    from cryptography import x509
    from cryptography.hazmat.primitives import hashes, serialization
    from cryptography.hazmat.primitives.asymmetric import ec
    from cryptography.x509.oid import NameOID, ExtendedKeyUsageOID
except (ImportError, OSError, RuntimeError):
    c2pa = None


def certificate():
    """Ephemeral, intentionally untrusted ES256 credential. No committed secrets."""
    now = datetime.now(timezone.utc)
    issuer_key, key = ec.generate_private_key(ec.SECP256R1()), ec.generate_private_key(ec.SECP256R1())

    def issue(label, private_key, issuer=None):
        name = x509.Name(
            [
                x509.NameAttribute(NameOID.ORGANIZATION_NAME, "Atelier tests"),
                x509.NameAttribute(NameOID.COMMON_NAME, label),
            ]
        )
        ca = issuer is None
        cert = (
            x509.CertificateBuilder()
            .subject_name(name)
            .issuer_name(name if ca else issuer.subject)
            .public_key(private_key.public_key())
            .serial_number(x509.random_serial_number())
            .not_valid_before(now - timedelta(minutes=5))
            .not_valid_after(now + timedelta(hours=1))
            .add_extension(x509.BasicConstraints(ca=ca, path_length=None), critical=True)
            .add_extension(
                x509.KeyUsage(
                    digital_signature=not ca,
                    key_cert_sign=ca,
                    crl_sign=ca,
                    content_commitment=False,
                    key_encipherment=False,
                    data_encipherment=False,
                    key_agreement=False,
                    encipher_only=False,
                    decipher_only=False,
                ),
                critical=True,
            )
            .add_extension(
                x509.SubjectKeyIdentifier.from_public_key(private_key.public_key()), critical=False
            )
            .add_extension(
                x509.AuthorityKeyIdentifier.from_issuer_public_key(issuer_key.public_key()), critical=False
            )
        )
        if not ca:
            cert = cert.add_extension(
                x509.ExtendedKeyUsage([ExtendedKeyUsageOID.EMAIL_PROTECTION]), critical=False
            )
        return cert.sign(issuer_key, hashes.SHA256())

    root = issue("Test Root", issuer_key)
    leaf = issue("Local signing test", key, root)
    pem = serialization.Encoding.PEM
    return (
        leaf.public_bytes(pem) + root.public_bytes(pem),
        key.private_bytes(pem, serialization.PrivateFormat.PKCS8, serialization.NoEncryption()),
    )


def private_fixture(fmt="PNG"):
    im = Image.new("RGB", (40, 24), "ivory")
    im.putpixel((0, 0), (30, 80, 50))
    exif = Image.Exif()
    exif[274] = 6  # orientation
    exif[315] = "PRIVATE-AUTHOR"
    r = TiffImagePlugin.IFDRational
    exif[34853] = {1: "N", 2: (r(23), r(12), r(34)), 3: "E", 4: (r(120), r(15), r(3))}
    stream = io.BytesIO()
    info = PngImagePlugin.PngInfo()
    info.add_text("Comment", "PRIVATE-COMMENT")
    im.save(stream, format=fmt, pnginfo=info, exif=exif, xmp=b"<x:xmpmeta>PRIVATE-XMP</x:xmpmeta>")
    return stream.getvalue()


class ManifestTests(unittest.TestCase):
    def test_draft_claim(self):
        claim = draft.build_manifest()
        self.assertEqual(claim["claim_version"], 2)
        self.assertIn("Atelier Provisional Mirror", claim["title"])
        self.assertIn("Unfinished provisional AI draft", claim["title"])
        self.assertEqual(claim["ingredients"][0]["relationship"], "inputTo")
        self.assertNotIn("data", claim["ingredients"][0])
        self.assertEqual(claim["ingredients"][0]["data_types"], [{"type": "c2pa.types.model"}])
        assertions = {a["label"]: a["data"] for a in claim["assertions"]}
        ai = assertions["c2pa.ai-disclosure"]
        self.assertEqual(ai["modelType"], "c2pa.types.model")
        self.assertEqual(ai["contentProfile"]["humanOversightLevel"], "prompt_guided")
        self.assertIs(assertions["c2pa.actions.v2"]["allActionsIncluded"], False)
        self.assertTrue(
            assertions["c2pa.actions.v2"]["actions"][0]["digitalSourceType"].endswith(
                "trainedAlgorithmicMedia"
            )
        )
        self.assertFalse(assertions[draft.STATUS]["finishedArtwork"])
        self.assertFalse(assertions[draft.STATUS]["museumOriginal"])
        self.assertEqual(draft.SETTINGS["core"]["allowed_network_hosts"], [])

    def test_profile_rejects_missing_or_misleading_labels(self):
        def fixture():
            m = draft.build_manifest()
            m["ingredients"][0]["label"] = draft.INGREDIENT
            return m

        draft.check_draft_profile(fixture())
        for change in (
            lambda m: m["ingredients"][0].update(label="c2pa.ingredient.v2"),
            lambda m: m["ingredients"][0].update(data="source.png"),
            lambda m: m["assertions"][1]["data"].pop("modelType"),
            lambda m: m["assertions"][1]["data"]["contentProfile"].update(
                humanOversightLevel="human_validated"
            ),
            lambda m: m["assertions"][2]["data"].update(museumOriginal=True),
            lambda m: m["assertions"][2]["data"].update(finishedArtwork=True),
            lambda m: m["assertions"][0]["data"]["actions"][0].update(digitalSourceType="digitalCapture"),
            lambda m: m["assertions"][0]["data"].pop("allActionsIncluded"),
            lambda m: m["assertions"][0]["data"].update(allActionsIncluded=True),
            lambda m: m["assertions"][0]["data"].update(allActionsIncluded=0),
        ):
            sample = fixture()
            change(sample)
            with self.assertRaises(ValueError):
                draft.check_draft_profile(sample)

    def test_versions_fail_closed(self):
        for value in ("0.91.0", "0.9.11", "0.91.1-rc.1", "", "unavailable"):
            self.assertFalse(draft.version_at_least(value, (0, 91, 1)))
        for value in ("0.91.1", "0.92.9", "1.0.0"):
            self.assertTrue(draft.version_at_least(value, (0, 91, 1)))

    def test_missing_or_unpatched_library_never_signs(self):
        for sdk in (
            None,
            SimpleNamespace(__version__="0.39.2"),
            SimpleNamespace(__version__="0.39.2", sdk_version=lambda: "0.91.0"),
            SimpleNamespace(__version__="0.1.0", sdk_version=lambda: "0.92.9"),
        ):
            with patch.dict(sys.modules, {"c2pa": sdk}):
                with self.assertRaisesRegex(ValueError, "Install|Refusing"):
                    draft.sign(b"", b"", b"")

    def test_no_implicit_consent(self):
        p = subprocess.run(
            [
                sys.executable,
                "-IS",
                draft.__file__,
                "private.png",
                "--cert",
                "cert",
                "--key",
                "key",
                "--out",
                "copy.png",
            ],
            capture_output=True,
            text=True,
        )
        self.assertNotEqual(p.returncode, 0)
        self.assertIn("--provisional-ai-draft", p.stderr)


@unittest.skipUnless(Image, "optional Pillow unavailable")
class MetadataTests(unittest.TestCase):
    def test_no_exif_gps_or_comments(self):
        for fmt in ("PNG", "JPEG"):
            source = private_fixture(fmt)
            with Image.open(io.BytesIO(source)) as original:
                self.assertIn(2, original.getexif().get_ifd(34853))
                expected = original.transpose(Image.Transpose.ROTATE_270)
            cleaned = draft.strip_metadata(source)
            self.assertNotIn(b"PRIVATE-", cleaned)
            with Image.open(io.BytesIO(cleaned)) as image:
                self.assertEqual(image.size, (24, 40))
                self.assertEqual(image.tobytes(), expected.tobytes())
                self.assertFalse(image.getexif())
                self.assertFalse(image.info)

    def test_transparency(self):
        buf = io.BytesIO()
        im = Image.new("RGBA", (2, 2), (30, 20, 10, 75))
        im.save(buf, "PNG")
        with Image.open(io.BytesIO(draft.strip_metadata(buf.getvalue()))) as image:
            self.assertEqual(image.tobytes(), im.tobytes())


@unittest.skipUnless(c2pa and Image, "optional c2pa-python, cryptography and Pillow unavailable")
class SigningTests(unittest.TestCase):
    def test_actual_signature_and_provenance(self):
        chain, key = certificate()
        source = private_fixture()
        signed, state = draft.sign(source, chain, key)
        self.assertIn("signer trust unverified", state)
        self.assertIn(b"c2pa.ingredient.v3", signed)
        self.assertIn(b"c2pa.ai-disclosure", signed)
        self.assertNotIn(b"PRIVATE-", signed)
        self.assertNotIn(key, signed)
        with (
            c2pa.Context.from_dict(draft.SETTINGS) as context,
            c2pa.Reader(draft.MIME, io.BytesIO(signed), context=context) as reader,
        ):
            assertions = reader.get_active_manifest()["assertions"]
            actions = next(a["data"] for a in assertions if a["label"] == "c2pa.actions.v2")
            self.assertIs(actions["allActionsIncluded"], False)
        with (
            Image.open(io.BytesIO(signed)) as im,
            Image.open(io.BytesIO(draft.strip_metadata(source))) as ref,
        ):
            self.assertFalse(im.getexif())
            self.assertEqual(im.tobytes(), ref.tobytes())
        with self.assertRaises(ValueError):
            draft.strip_metadata(signed)

    def test_cli_never_overwrites_or_signs_with_wrong_key(self):
        with tempfile.TemporaryDirectory() as folder:
            base = Path(folder)
            source, target, cert, key = (
                base / n for n in ("private-name.png", "signed.png", "chain.pem", "key.pem")
            )
            source.write_bytes(private_fixture())
            chain, private = certificate()
            cert.write_bytes(chain)
            key.write_bytes(certificate()[1])
            args = [
                sys.executable,
                draft.__file__,
                str(source),
                "--out",
                str(target),
                "--cert",
                str(cert),
                "--key",
                str(key),
                "--provisional-ai-draft",
            ]
            proc = subprocess.run(args, capture_output=True)
            self.assertNotEqual(proc.returncode, 0)
            self.assertFalse(target.exists())
            key.write_bytes(private)
            proc = subprocess.run(args, capture_output=True)
            self.assertEqual(proc.returncode, 0, proc.stderr)
            self.assertIn(b"Atelier Provisional Mirror", proc.stdout)
            self.assertNotIn(b"private-name", target.read_bytes())
            self.assertEqual(source.read_bytes(), private_fixture())
            if os.name == "posix":
                self.assertEqual(target.stat().st_mode & 0o777, 0o600)
            again = subprocess.run(args, capture_output=True)
            self.assertNotEqual(again.returncode, 0)
