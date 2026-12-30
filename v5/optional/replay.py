def read_chronicle(path: Path):
    import base64
    import json
    import subprocess

    verifier = Path(__file__).resolve().parents[2]/"skills/atelier/scripts/verify_chronicle_chain.mjs"
    result = subprocess.run(["node", str(verifier), "--replay-data", str(path.resolve())],
                            check=True, capture_output=True)
    header, strokes, root, pixels = json.loads(result.stdout)
    header["_verified_replay"] = base64.b64decode(pixels, validate=True)
    return header, strokes, root


def replay_image(log) -> bytes:
    return log[0]["_verified_replay"]


