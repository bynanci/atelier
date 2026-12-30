"""Development-only kit builder. No Python runtime is bundled in the v5 core."""
import hashlib
import io
import json
import shutil
import subprocess
import sys
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
import build_mcpb as mcp
import build_studio as studio

VERSION = "5.0.0"
OUT = Path(sys.argv[1]).resolve()
SKILL = OUT / "skills/atelier"


def archive(files):
    stream = io.BytesIO()
    with zipfile.ZipFile(stream, "w") as z:
        for name, data in sorted(files.items()):
            mcp._write_deterministic_entry(z, name, data)
    return stream.getvalue()


def write(path, data):
    target = OUT / path
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_bytes(data)


def dumps(data):
    return (json.dumps(data, ensure_ascii=False, indent=2) + "\n").encode()


def update(text):
    text = text.replace("Python 3.10+ stdlib tools", "Node.js 22+ tools")
    text = text.replace("Python 3.10+", "Node.js 22+").replace("需要 Python 3.10 以上", "需要 Node.js 22 以上")
    text = text.replace('scripts/chronicle.py`, `scripts/chronicle_frames.py', 'scripts/verify_chronicle_chain.mjs')
    for name in ("query_canon", "tactile_paint", "media_transfer", "lint_output", "atelier_mcp",
                 "pack_atelier_archive", "verify_chronicle_chain", "export_iiif"):
        text = text.replace(name + ".py", name + ".mjs")
        for prefix in ("python3 ", "python3 -IS ", "python3 -I "):
            text = text.replace(prefix+"scripts/"+name+".mjs","node skills/atelier/scripts/"+name+".mjs")
            for path in ("skills/atelier/scripts/", "mcp/"):
                text = text.replace(prefix+path+name+".mjs", "node "+path+name+".mjs")
    return (text.replace("~/.venvs/atelier-sign/bin/python scripts/verify_chronicle_chain.mjs",
                         "node skills/atelier/scripts/verify_chronicle_chain.mjs")
                .replace("docs/chronicle.md` 的 Python 指令", "docs/chronicle.md` 的 Node.js 指令")
                .replace("scripts/chronicle.py", "scripts/verify_chronicle_chain.mjs")
                .replace("between Python and browser rasterizers", "between the CLI and browser rasterizers")
                .replace("separately from the Python runtime", "in the source checkout")
                .replace("optional/voice-companion/", "optional/voice/")
                .replace("optional/c2pa-provenance/", "optional/c2pa/"))


def package_skill():
    source = (ROOT / "skills/atelier/SKILL.md").read_text()
    old = json.loads((ROOT / "plugin.json").read_bytes())["version"]
    (SKILL / "SKILL.md").write_text(update(source).replace('version: "'+old+'"', 'version: "'+VERSION+'"'))
    for path in (SKILL / "references").rglob("*.md"):
        path.write_text(update(path.read_text()))
    for rel in ("plugin.json", ".claude-plugin/plugin.json", "gemini-extension.json"):
        plugin = json.loads((ROOT / rel).read_bytes())
        plugin["version"] = VERSION
        write(rel, dumps(plugin))
    shutil.copyfile(ROOT / "LICENSE", SKILL / "LICENSE")
    shutil.copyfile(ROOT / "v5/vendor/zlib.LICENSE", SKILL / "zlib.LICENSE")
    allowed = {".md", ".yaml", ".png", ".json", ".mjs"}
    files = {"atelier/"+p.relative_to(SKILL).as_posix(): p.read_bytes() for p in SKILL.rglob("*")
             if p.is_file() and (p.suffix in allowed or p.name in ("LICENSE", "zlib.LICENSE"))}
    write("atelier-skill.zip", archive(files))


def package_mcp():
    metadata = OUT / "mcp/metadata.mjs"
    api = json.loads(subprocess.check_output(["node", metadata]))
    metadata.unlink()
    manifest = mcp.build_manifest(ROOT, VERSION)
    manifest.update(api)
    entry = "mcp/atelier_mcp.mjs"
    manifest["server"] = {"type":"node", "entry_point":entry, "mcp_config":{
        "command":"node", "args":["${__dirname}/"+entry]}}
    manifest["compatibility"]["runtimes"] = {"node":">=22.0.0"}
    files = {rel:p.read_bytes() for p,rel in mcp._collect_files(ROOT) if not rel.endswith(".py")}
    for path in files:
        if path.startswith("skills/atelier/references/"):
            files[path] = (OUT/path).read_bytes()
    files[entry] = (OUT / entry).read_bytes()
    files["manifest.json"] = dumps(manifest)
    files["zlib.LICENSE"] = (ROOT / "v5/vendor/zlib.LICENSE").read_bytes()
    # Keep the installation note, excluding links to optional workers that
    # only exist in the full toolkit.
    intro, marker, _ = (ROOT / "v5/README.md").read_text().partition("## Commands from the extracted toolkit")
    if not marker:
        raise ValueError("Missing boundary for MCPB installation notes")
    files["README.md"] = intro.rstrip().encode() + b"\n"
    for name, data in files.items():
        if name.startswith("mcp/"):
            write(name, data)
    # MCP Apps run in a sealed iframe without wasm-eval permission. Use the
    # independent Canvas renderer there, also when running from the toolkit.
    write("mcp/ui/brush.js", files["gallery/brush.js"])
    bundle = archive(files)
    if len(bundle) > 512000:
        raise ValueError("v5 MCPB exceeds 512000 bytes")
    print("MCPB", len(bundle), "bytes", "(above 256000 target)" if len(bundle)>256000 else "")
    write("atelier.mcpb", bundle)
    digest = hashlib.sha256(bundle).hexdigest()
    write("atelier.mcpb.sha256", (digest+"  atelier.mcpb\n").encode())
    server = json.loads((ROOT/"server.json").read_bytes())
    server["version"] = VERSION
    server["packages"][0].update(identifier=mcp.RELEASE_URL_TEMPLATE.format(version=VERSION),fileSha256=digest)
    write("server.json", dumps(server))
    write("mcp/mcp_config.example.json", dumps({"mcpServers":{"atelier":{"command":"node","args":[entry]}}}))


def package_optional():
    # Strict allowlist. Cargo targets, user models, keys and executables are
    # machine-local. Neither packaging nor normal use compiles the workers.
    tree = ROOT / "v5/optional"
    files = ["build.mjs"]
    for worker, extra in {
        "voice": ["src/wav.rs", "tests/workflow.rs", "tests/fixtures/whisper.rs"],
        "decode": ["tests/worker.rs", *("tests/fixtures/" + name for name in (
            "baseline.jpg", "progressive.jpg", "baseline.rgb", "cmyk.jpg", "cmyk.rgb",
            "alpha.webp", "alpha.rgb", "animated.webp", "animated.rgb"))],
        "c2pa": ["src/pixels.rs", "src/profile.rs", "src/sdk.rs", "src/tests.rs"],
    }.items():
        files.extend(f"{worker}/{name}" for name in ("Cargo.toml", "Cargo.lock", "src/main.rs", "README.md", *extra))
    for name in files:
        path = tree / name
        if not path.is_file() or path.resolve() != path:
            raise ValueError(f"Missing or indirect native source: {name}")
        write("optional/" + name, path.read_bytes())


def package_kit():
    # OUT starts empty and contains only named assets from assets.json and the
    # compilers. Never walk an existing install, dist/, optional/ or a user's home.
    import build_studio_demo as demos
    from build_release import check_guide_links

    write("LICENSE", (ROOT / "LICENSE").read_bytes())
    write("README.md", (ROOT / "v5/README.md").read_bytes())
    write("examples/two-days.atelier", demos.notebook())
    write("docs/quiet-studio/pressure.html", demos.pressure())
    write("evals/meaning/trial.html", demos.meaning_trial())
    write("spacetime-check.html", studio.build_benchmark().encode())
    for name in (
        "docs/guide.zh-Hant.md", "docs/archives.md", "docs/scale.md", "docs/chronicle.md",
        "docs/quiet-studio/README.md", "docs/quiet-studio/leave-the-paper.md",
        "docs/quiet-studio/lens.html", "docs/quiet-studio/video-v3.1.csv",
        "docs/quiet-studio/paper.mp4", "docs/quiet-studio/paper-2.png",
        "docs/quiet-studio/three-choices.png", "docs/quiet-studio/meaning.png",
        "docs/releases/v5.0.0.md", "lessons/README.md", "lessons/works.json",
        "lessons/pairs/light.json", "lessons/pairs/weight.json", "schemas/chronicle.schema.json",
    ):
        data = (ROOT / name).read_bytes()
        if name.endswith(".md"):
            data = update(data.decode()).encode()
        if name == "docs/quiet-studio/README.md":
            data = (ROOT / "v5/studies.md").read_bytes()
        write(name, data)
    files = {p.relative_to(OUT).as_posix(): p.read_bytes() for p in OUT.rglob("*") if p.is_file()}
    check_guide_links(files)
    kit = f"atelier-{VERSION}.zip"
    write(kit, archive(files))
    names = (kit, "atelier-skill.zip", "atelier.mcpb", "atelier.html", "server.json")
    sums = "".join(f"{hashlib.sha256((OUT/name).read_bytes()).hexdigest()}  {name}\n" for name in names)
    write("SHA256SUMS.txt", sums.encode("ascii"))
    for name in names:
        print(name, (OUT/name).stat().st_size, "bytes")


# The static studies are independent v4 interoperability fixtures. The main
# studio, collection and all new creative exports run the v5 implementation.
studio.GALLERY = OUT/"gallery"
write("atelier.html",studio.build_html().encode())
studio.GALLERY = ROOT/"gallery"
package_skill()
package_optional()
package_mcp()
package_kit()
