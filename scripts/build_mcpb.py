#!/usr/bin/env python3
"""Zero-dependency deterministic .mcpb (MCP Bundle) packager for bynanci/atelier.

Builds a portable, Python 3.10+ stdlib-only `.mcpb` ZIP archive with a valid
`manifest.json` (manifest_version "0.3"), deriving `tools` and `prompts`
directly from `mcp/atelier_mcp.py` so metadata can never drift.

Bundled files:
- manifest.json (generated dynamically)
- mcp/atelier_mcp.py and the negotiated studio with the shared brush CSS and JS
- skills/atelier/scripts/query_canon.py
- skills/atelier/scripts/tactile_paint.py and runtime JSON and Markdown references
- icons, zh-Hant and en-US UI strings, LICENSE and README.md

Usage:
  python3 scripts/build_mcpb.py
  python3 scripts/build_mcpb.py --version 1.2.0 --update-server-json --verify
  python3 scripts/build_mcpb.py --check-server-json
"""

from __future__ import annotations

import argparse
import hashlib
import importlib.util
import io
import json
import os
import shutil
import subprocess
import sys
import tempfile
import zipfile
from pathlib import Path
from typing import Any

REPO_ROOT = Path(__file__).resolve().parent.parent

FIXED_ZIP_DT = (2026, 1, 1, 0, 0, 0)
ICON = "skills/atelier/assets/seal.png"
LOCALES = ("zh-Hant", "en-US")
BUNDLE_FILES = (
    ICON,
    *(f"mcp/mcpb-resources/{lang}.json" for lang in LOCALES),
    "mcp/ui/studio.html",
    "gallery/brush.js",
    "gallery/brush.css",
    "mcp/atelier_mcp.py",
    "skills/atelier/scripts/query_canon.py",
    "skills/atelier/scripts/tactile_paint.py",
)
OPTIONAL_FILES = (
    "LICENSE",
    "LICENSE-CONTENT",
    "README.md",
)
REFS_REL_DIR = Path("skills/atelier/references")
RELEASE_URL_TEMPLATE = "https://github.com/bynanci/atelier/releases/download/v{version}/atelier.mcpb"


def _default_version(repo_root: Path) -> str:
    plugin_path = repo_root / ".claude-plugin" / "plugin.json"
    if plugin_path.is_file():
        data = json.loads(plugin_path.read_text(encoding="utf-8"))
        ver = data.get("version")
        if isinstance(ver, str) and ver.strip():
            return ver.strip()
    raise ValueError("Missing version in .claude-plugin/plugin.json")


def _load_mcp_module(repo_root: Path) -> Any:
    mcp_path = repo_root / "mcp" / "atelier_mcp.py"
    if not mcp_path.is_file():
        raise FileNotFoundError(f"Required MCP server missing: {mcp_path}")
    spec = importlib.util.spec_from_file_location("atelier_mcp_bundle_loader", mcp_path)
    if spec is None or spec.loader is None:
        raise RuntimeError(f"Unable to load {mcp_path}")
    prev_root = os.environ.get("ATELIER_ROOT")
    prev_sys_path = list(sys.path)
    os.environ["ATELIER_ROOT"] = str(repo_root)
    try:
        mod = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(mod)
        return mod
    finally:
        if prev_root is None:
            os.environ.pop("ATELIER_ROOT", None)
        else:
            os.environ["ATELIER_ROOT"] = prev_root
        sys.path[:] = prev_sys_path


def build_manifest(repo_root: Path, version: str) -> dict[str, Any]:
    mcp_mod = _load_mcp_module(repo_root)
    tools = [
        {"name": t["name"], "description": t["description"]}
        for t in getattr(mcp_mod, "TOOLS", [])
    ]
    prompts = [
        {
            "name": p["name"],
            "description": p["description"],
            "arguments": [a["name"] for a in p.get("arguments", [])],
            "text": mcp_mod.bundle_prompt_text(p["name"]),
        }
        for p in getattr(mcp_mod, "PROMPTS", [])
    ]
    if not tools or not prompts:
        raise RuntimeError("Failed to derive tools/prompts from mcp/atelier_mcp.py")

    return {
        "manifest_version": "0.3",
        "name": "atelier",
        "display_name": "Atelier · Paint in words",
        "version": version,
        "description": (
            "Turn a description into a sketch and notes. Quiet Studio is optional in MCP Apps hosts. "
            "Explore 48 public-domain works, painters’ lives and design tokens through read-only tools."
        ),
        "author": {
            "name": "bynanci",
            "url": "https://github.com/bynanci",
        },
        "repository": {
            "type": "git",
            "url": "https://github.com/bynanci/atelier",
        },
        "homepage": "https://github.com/bynanci/atelier",
        "license": "MIT AND CC-BY-4.0",
        "icons": [{"src": ICON, "size": "128x128"}],
        "localization": {"default_locale": "en-US", "resources": "mcp/mcpb-resources/${locale}.json"},
        "keywords": [
            "art-history",
            "wabi-sabi",
            "design-tokens",
            "public-domain",
            "mcp",
            "anti-ai-slop",
        ],
        "server": {
            "type": "python",
            "entry_point": "mcp/atelier_mcp.py",
            "mcp_config": {
                "command": "python3",
                "args": ["${__dirname}/mcp/atelier_mcp.py"],
                "env": {
                    "ATELIER_ROOT": "${__dirname}",
                    "PYTHONUTF8": "1",
                    "PYTHONUNBUFFERED": "1",
                },
                "platform_overrides": {
                    "win32": {
                        "command": "python",
                    }
                },
            },
        },
        "tools": tools,
        "tools_generated": False,
        "prompts": prompts,
        "prompts_generated": False,
        "compatibility": {
            "platforms": ["darwin", "win32", "linux"],
            "runtimes": {
                "python": ">=3.10",
            },
        },
    }


def _collect_files(repo_root: Path) -> list[tuple[Path, str]]:
    collected: list[tuple[Path, str]] = []
    for rel in BUNDLE_FILES:
        src = repo_root / rel
        if not src.is_file():
            raise FileNotFoundError(f"Required file missing: {src}")
        collected.append((src, rel))

    refs_dir = repo_root / REFS_REL_DIR
    if not refs_dir.is_dir():
        raise FileNotFoundError(f"Required references directory missing: {refs_dir}")
    # Only references served or opened by this server. The full Skill archive
    # still contains all of the reading guides. No generated 48-work JS here.
    runtime = _load_mcp_module(repo_root)
    refs = {path for path, _ in runtime.STATIC_RESOURCE_FILES.values()}
    refs.update(refs_dir / name for name in ("canon.json", "emotions/resonances.json", "material-directions.json"))
    for path in sorted(refs):
        if not path.is_file():
            raise FileNotFoundError(f"Missing server reference: {path}")
        collected.append((path, path.relative_to(repo_root).as_posix()))

    for rel in OPTIONAL_FILES:
        src = repo_root / rel
        if src.is_file():
            collected.append((src, rel))

    collected.sort(key=lambda item: item[1])
    return collected


def _write_deterministic_entry(zf: zipfile.ZipFile, arcname: str, data: bytes) -> None:
    zi = zipfile.ZipInfo(filename=arcname, date_time=FIXED_ZIP_DT)
    zi.compress_type = zipfile.ZIP_DEFLATED
    zi.create_system = 3  # Unix
    mode = 0o100755 if arcname.endswith(".py") else 0o100644
    zi.external_attr = mode << 16
    zf.writestr(zi, data, compress_type=zipfile.ZIP_DEFLATED, compresslevel=9)


def build_mcpb_bytes(repo_root: Path, version: str) -> tuple[bytes, str, list[str]]:
    files = _collect_files(repo_root)
    manifest = build_manifest(repo_root, version)
    manifest_bytes = (json.dumps(manifest, separators=(",", ":"), ensure_ascii=False) + "\n").encode("utf-8")

    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=9) as zf:
        _write_deterministic_entry(zf, "manifest.json", manifest_bytes)
        for src, arcname in files:
            raw = src.read_bytes()
            if arcname.endswith(".json"):
                raw = (json.dumps(json.loads(raw.decode("utf-8")), separators=(",", ":"), ensure_ascii=False) + "\n").encode("utf-8")
            _write_deterministic_entry(zf, arcname, raw)

    archive_bytes = buf.getvalue()
    sha256 = hashlib.sha256(archive_bytes).hexdigest()

    with zipfile.ZipFile(io.BytesIO(archive_bytes), "r") as zf:
        names = sorted(zf.namelist())
        parsed_manifest = json.loads(zf.read("manifest.json").decode("utf-8"))
        assert parsed_manifest["server"]["entry_point"] in names, "Entry point missing in .mcpb"
        assert "skills/atelier/references/canon.json" in names, "canon.json missing in .mcpb"
        assert "skills/atelier/scripts/query_canon.py" in names, "query_canon.py missing in .mcpb"

    return archive_bytes, sha256, names


def release_mcpb_bytes(repo_root: Path, version: str) -> tuple[bytes, str, list[str]]:
    """Check the staged Node release for its matching version, retaining the Python builder for v4."""
    package_path = repo_root / "package.json"
    if package_path.is_file() and json.loads(package_path.read_text(encoding="utf-8")).get("version") == version:
        path = repo_root / "dist" / "v5" / "atelier.mcpb"
        if not path.is_file():
            raise FileNotFoundError("Build the matching Node MCP bundle first: npm run build")
        archive_bytes = path.read_bytes()
        with zipfile.ZipFile(io.BytesIO(archive_bytes), "r") as zf:
            names = sorted(zf.namelist())
            manifest = json.loads(zf.read("manifest.json").decode("utf-8"))
            entry = manifest.get("server", {}).get("entry_point")
            if manifest.get("version") != version or manifest.get("server", {}).get("type") != "node":
                raise ValueError("Staged Node MCP bundle has a mismatched manifest")
            if not isinstance(entry, str) or entry not in names:
                raise ValueError("Staged Node MCP bundle is missing its Node entry point")
        return archive_bytes, hashlib.sha256(archive_bytes).hexdigest(), names
    return build_mcpb_bytes(repo_root, version)


def build_mcpb(
    repo_root: Path,
    output_path: Path,
    version: str,
) -> tuple[Path, str, list[str]]:
    archive_bytes, sha256, names = build_mcpb_bytes(repo_root, version)
    output_path.parent.mkdir(parents=True, exist_ok=True)
    output_path.write_bytes(archive_bytes)
    return output_path, sha256, names


def verify_mcpb_isolated(archive_bytes: bytes, expected_version: str) -> None:
    """Extract .mcpb into a clean temp dir outside the repo and run full MCP tests."""
    with tempfile.TemporaryDirectory(prefix="atelier-mcpb-verify-") as tmpdir_str:
        tmpdir = Path(tmpdir_str).resolve()
        with zipfile.ZipFile(io.BytesIO(archive_bytes), "r") as zf:
            for member in zf.namelist():
                target = (tmpdir / member).resolve()
                if not str(target).startswith(str(tmpdir) + os.sep) and target != tmpdir:
                    raise RuntimeError(f"Unsafe archive path detected: {member}")
            zf.extractall(tmpdir)

        manifest = json.loads((tmpdir / "manifest.json").read_text(encoding="utf-8"))
        if manifest.get("version") != expected_version:
            raise AssertionError(
                f"manifest.json version mismatch: {manifest.get('version')!r} != {expected_version!r}"
            )
        entry_point = tmpdir / manifest["server"]["entry_point"]
        if not entry_point.is_file():
            raise AssertionError(f"Extracted entry_point missing: {entry_point}")

        if manifest.get("server", {}).get("type") == "node":
            node = shutil.which("node")
            if not node:
                raise RuntimeError("Node.js is required to verify the MCP bundle")
            proc = subprocess.run(
                [node, str(entry_point), "--self-test", "--stdio-smoke-test"],
                cwd=str(tmpdir),
                env={k: v for k, v in os.environ.items() if k not in ("ATELIER_ROOT", "NODE_OPTIONS")},
                capture_output=True,
                text=True,
                timeout=90,
                check=False,
            )
            if proc.returncode != 0:
                raise RuntimeError(
                    f"Isolated Node MCP self/stdio test failed (rc={proc.returncode}):\n"
                    f"stdout:\n{proc.stdout}\nstderr:\n{proc.stderr}"
                )
            return

        base_env = {
            k: v
            for k, v in os.environ.items()
            if k not in ("ATELIER_ROOT", "PYTHONPATH")
        }
        base_env["PYTHONUTF8"] = "1"
        base_env["PYTHONUNBUFFERED"] = "1"

        # 1. Verify execution with ATELIER_ROOT=${__dirname} (exact manifest.json contract)
        env_with_root = dict(base_env)
        env_with_root["ATELIER_ROOT"] = str(tmpdir)
        for flag in ("--self-test", "--stdio-smoke-test"):
            proc = subprocess.run(
                [sys.executable, str(entry_point), flag],
                cwd=str(tmpdir),
                env=env_with_root,
                capture_output=True,
                text=True,
                timeout=30,
                check=False,
            )
            if proc.returncode != 0:
                raise RuntimeError(
                    f"Isolated .mcpb {flag} (ATELIER_ROOT set) failed (rc={proc.returncode}):\n"
                    f"stdout:\n{proc.stdout}\nstderr:\n{proc.stderr}"
                )

        # 2. Verify execution without ATELIER_ROOT from unrelated cwd (fallback Path resolution)
        proc_no_env = subprocess.run(
            [sys.executable, str(entry_point), "--stdio-smoke-test"],
            cwd=tempfile.gettempdir(),
            env=base_env,
            capture_output=True,
            text=True,
            timeout=30,
            check=False,
        )
        if proc_no_env.returncode != 0:
            raise RuntimeError(
                f"Isolated .mcpb --stdio-smoke-test (no ATELIER_ROOT) failed (rc={proc_no_env.returncode}):\n"
                f"stdout:\n{proc_no_env.stdout}\nstderr:\n{proc_no_env.stderr}"
            )


def update_server_json(server_json_path: Path, version: str, sha256: str) -> None:
    data = json.loads(server_json_path.read_text(encoding="utf-8"))
    data["version"] = version
    for pkg in data.get("packages", []):
        if pkg.get("registryType") == "mcpb":
            pkg["identifier"] = RELEASE_URL_TEMPLATE.format(version=version)
            pkg["fileSha256"] = sha256
    server_json_path.write_text(
        json.dumps(data, indent=2, ensure_ascii=False) + "\n",
        encoding="utf-8",
    )


def check_server_json(repo_root: Path, version: str, expected_sha: str | None = None) -> list[str]:
    errors: list[str] = []
    server_json_path = repo_root / "server.json"
    if not server_json_path.is_file():
        return [f"Missing {server_json_path}"]
    try:
        data = json.loads(server_json_path.read_text(encoding="utf-8"))
    except json.JSONDecodeError as exc:
        return [f"server.json invalid JSON: {exc}"]

    if data.get("version") != version:
        errors.append(
            f"server.json version ({data.get('version')!r}) != expected version ({version!r})."
        )

    if expected_sha is None:
        _, expected_sha, _ = release_mcpb_bytes(repo_root, version)
    expected_url = RELEASE_URL_TEMPLATE.format(version=version)
    mcpb_pkgs = [p for p in data.get("packages", []) if isinstance(p, dict) and p.get("registryType") == "mcpb"]
    if not mcpb_pkgs:
        errors.append("server.json missing packages entry with registryType='mcpb'.")
        return errors

    pkg = mcpb_pkgs[0]
    if pkg.get("identifier") != expected_url:
        errors.append(
            f"server.json packages[0].identifier ({pkg.get('identifier')!r}) != {expected_url!r}."
        )
    if pkg.get("fileSha256") != expected_sha:
        errors.append(
            f"server.json packages[0].fileSha256 ({pkg.get('fileSha256')!r}) != computed deterministic SHA-256 ({expected_sha!r}). "
            "Run: python3 scripts/build_mcpb.py --update-server-json"
        )
    return errors


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Build and verify zero-dependency atelier.mcpb bundle.")
    parser.add_argument("--repo-root", type=Path, default=REPO_ROOT, help="Repository root directory.")
    parser.add_argument(
        "--output",
        "--out",
        dest="output",
        type=Path,
        default=None,
        help="Output .mcpb path (default: <repo-root>/dist/atelier.mcpb).",
    )
    parser.add_argument(
        "--version",
        default=None,
        help="Semver release version (default: read from .claude-plugin/plugin.json).",
    )
    parser.add_argument(
        "--update-server-json",
        "--sync-server-json",
        dest="update_server_json",
        action="store_true",
        help="Write version, release URL, and deterministic fileSha256 into <repo-root>/server.json.",
    )
    parser.add_argument(
        "--check-server-json",
        action="store_true",
        help="Check server.json against the staged Node bundle or the version-specific Python build.",
    )
    parser.add_argument(
        "--verify",
        action="store_true",
        help="Extract built .mcpb into a clean temp dir outside repo and run full MCP self/stdio tests.",
    )
    return parser.parse_args()


def _validate_semver(version: str) -> None:
    parts = version.split(".")
    if len(parts) != 3 or not all(p.isdigit() for p in parts):
        raise ValueError(f"Version must be strict X.Y.Z semver, got {version!r}")


def main() -> int:
    args = parse_args()
    repo_root = args.repo_root.resolve()
    version = args.version or _default_version(repo_root)
    try:
        _validate_semver(version)
    except ValueError as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        return 2

    if args.check_server_json:
        archive_bytes, sha256, names = release_mcpb_bytes(repo_root, version)
        errors = check_server_json(repo_root, version, sha256)
        if errors:
            for err in errors:
                print(f"ERROR: {err}", file=sys.stderr)
            return 1
        if args.verify:
            if len(archive_bytes) >= 256_000:
                raise ValueError(f"Bundle exceeds size limit ({len(archive_bytes):,} bytes)")
            if release_mcpb_bytes(repo_root, version)[0] != archive_bytes:
                raise ValueError("Bundle changed between verification reads")
            verify_mcpb_isolated(archive_bytes, version)
        print(
            f"OK: server.json is in sync with deterministic atelier.mcpb v{version} "
            f"({len(archive_bytes):,} bytes, {len(names)} files, sha256={sha256[:16]}...)."
        )
        return 0

    archive_bytes, sha256, names = release_mcpb_bytes(repo_root, version)
    if args.verify:
        verify_mcpb_isolated(archive_bytes, version)

    output_path = (args.output or (repo_root / "dist" / "atelier.mcpb")).resolve()
    output_path.parent.mkdir(parents=True, exist_ok=True)
    output_path.write_bytes(archive_bytes)
    sha_file = output_path.parent / f"{output_path.name}.sha256"
    sha_file.write_text(f"{sha256}  {output_path.name}\n", encoding="utf-8")

    if args.update_server_json:
        server_json_path = repo_root / "server.json"
        if not server_json_path.is_file():
            print(f"ERROR: {server_json_path} not found.", file=sys.stderr)
            return 1
        update_server_json(server_json_path, version, sha256)

    print(f"Built:    {output_path}")
    print(f"Version:  {version}")
    print(f"Size:     {len(archive_bytes):,} bytes")
    print(f"Files:    {len(names)}")
    print(f"SHA-256:  {sha256}")
    if args.verify:
        print("Verified: isolated extraction + MCP --self-test + --stdio-smoke-test OK")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
