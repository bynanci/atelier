#!/usr/bin/env python3
"""Check a public GitHub MCPB and optionally its exact official Registry version."""

from __future__ import annotations

import argparse
import hashlib
import json
import time
import urllib.parse
import urllib.request
from pathlib import Path

NAME = "io.github.bynanci/atelier"
REGISTRY = "https://registry.modelcontextprotocol.io/v0.1/servers"
RELEASE = "https://github.com/bynanci/atelier/releases/download/v{version}/atelier.mcpb"


def fetch(url: str) -> bytes:
    with urllib.request.urlopen(url, timeout=25) as response:
        data = response.read(1_000_001)
    if len(data) > 1_000_000:
        raise ValueError("Oversized publication response")
    return data


def verify(manifest: dict, version: str, registry: bool) -> None:
    if manifest.get("name") != NAME or manifest.get("version") != version:
        raise ValueError("Server namespace or version mismatch")
    (package,) = manifest["packages"]
    url = RELEASE.format(version=version)
    if package.get("identifier") != url or package.get("registryType") != "mcpb":
        raise ValueError("Unexpected GitHub Release URL or package type")
    if hashlib.sha256(fetch(url)).hexdigest() != package["fileSha256"]:
        raise ValueError("Downloaded release bundle does not match server.json")
    if registry:
        record = json.loads(fetch(f"{REGISTRY}/{urllib.parse.quote(NAME, safe='')}/versions/{version}"))
        server = record["server"]
        if server.get("name") != NAME or server.get("version") != version:
            raise ValueError("Registry returned a different name or version")
        if server.get("packages") != manifest["packages"]:
            raise ValueError("Registry package identity, digest or transport mismatch")
        if record["_meta"]["io.modelcontextprotocol.registry/official"]["status"] != "active":
            raise ValueError("Expected an active entry in the official Registry")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("version")
    parser.add_argument("--server", type=Path, default=Path("server.json"))
    parser.add_argument("--registry", action="store_true")
    args = parser.parse_args()
    manifest = json.loads(args.server.read_text(encoding="utf-8"))
    for attempt in range(5):
        try:
            verify(manifest, args.version, args.registry)
            break
        except (OSError, json.JSONDecodeError):
            # New public URLs can lag behind GitHub or Registry publication.
            if attempt == 4:
                raise
            time.sleep(2**attempt)
    target = "GitHub Release and Registry" if args.registry else "GitHub Release"
    print(f"Verified {NAME}@{args.version} on {target}.")


if __name__ == "__main__":
    main()
