"""Exercise self-contained copies without Python, npm or access to a checkout."""
import hashlib
import json
import mimetypes
import os
import shutil
import subprocess
import sys
import tempfile
import zipfile
from pathlib import Path

DIST = Path(__file__).resolve().parents[2] / "dist/v5"
NODE = shutil.which("node")
assert NODE is not None
# Fresh Windows/Python 3.11 installations can lack the registered Markdown
# type (RFC 7763). Supply only known fallbacks, keeping strict OS entries first.
mimetypes.add_type("text/markdown", ".md", strict=False)
mimetypes.add_type("application/yaml", ".yaml", strict=False)


def run(root, entry, *args, data=None, code=0):
    env = dict(os.environ, PATH="", PYTHONHOME="unavailable")
    for key in ("NODE_PATH","NODE_OPTIONS","ATELIER_ROOT","ATELIER_NATIVE_DIR"):
        env.pop(key,None)
    result = subprocess.run([NODE,root/entry,*args],input=data,capture_output=True,
                            cwd=root.parent,env=env,timeout=60)
    assert result.returncode == code, (entry,args,result.stderr[-800:])
    return result.stdout


def verify(tmp):
    for line in (DIST/"SHA256SUMS.txt").read_text().splitlines():
        expected, name = line.split("  ")
        assert hashlib.sha256((DIST/name).read_bytes()).hexdigest()==expected
    kit=tmp/"Atelier 先試"
    with zipfile.ZipFile(DIST/"atelier-6.0.0.zip") as z:
        assert z.testzip() is None
        assert all(not n.endswith((".py",".exe",".pem",".key",".bin")) and
                   "/target/" not in n and "/bin/" not in n for n in z.namelist())
        assert "LICENSE.txt" in z.namelist()
        assert "gallery/vendor/mediabunny-LICENSE.txt" in z.namelist()
        # Preserve measured reports, demo and source-only reproduction commands.
        reports=DIST.parents[1]/"docs/quiet-studio/v6"
        for report in reports.iterdir():
            if report.suffix in {".csv",".html",".md",".json"}:
                assert z.read("docs/quiet-studio/v6/"+report.name)==report.read_bytes()
        release="docs/releases/v6.0.0.md"
        assert z.read(release)==(DIST.parents[1]/release).read_bytes()
        assert not any("pr36-supplement" in n for n in z.namelist())
        z.extractall(kit)
    # The extracted toolkit must use its own Tier 1 before resolving a model.
    entry = "optional/semantic-lint/semantic-lint.js"
    args = ("--response", "-", "--model-dir", "missing-local-model")
    blocked = json.loads(run(kit, entry, *args, data="這幅畫證明你壓抑了創傷。".encode(), code=1))
    assert blocked["tier2"] == "skipped" and not blocked["tier1"]["ok"]
    assert run(kit, entry, *args, data=b"Only a line on paper.", code=2) == b""
    for worker in ("voice", "c2pa", "decode"):
        assert (kit/"optional"/worker/"Cargo.lock").is_file()
    run(kit,"optional/voice/voice.js","--help",code=2)
    run(kit,"optional/c2pa/sign_draft.js","--help",code=2)
    run(kit,"optional/build.js","--help",code=2)
    run(kit,"skills/atelier/scripts/media_transfer.js","--image",
        kit/"optional/decode/tests/fixtures/baseline.jpg",code=2)
    for rel in ["plugin.json",".claude-plugin/plugin.json","gemini-extension.json","server.json"]:
        assert json.loads((kit/rel).read_bytes())["version"]=="6.0.0"
    assert b'version: "6.0.0"' in (kit/"skills/atelier/SKILL.md").read_bytes()
    run(kit,"skills/atelier/scripts/pack_atelier_archive.js","verify",kit/"examples/two-days.atelier")
    run(kit,"mcp/atelier_mcp.js","--self-test","--stdio-smoke-test")
    for name in ("atelier.mcpb","atelier-skill.zip"):
        folder = tmp/name
        with zipfile.ZipFile(DIST/name) as z:
            assert z.testzip() is None
            assert all(not p.endswith(".py") and "node_modules/" not in p for p in z.namelist())
            z.extractall(folder)
            if name == "atelier-skill.zip":
                skill_files = [p for p in z.namelist() if not p.endswith("/")]
                assert all(not p.endswith((".mjs", ".LICENSE")) for p in skill_files)
                assert "atelier/LICENSE.txt" in skill_files
                assert "atelier/zlib-LICENSE.txt" in skill_files
                assert "atelier/scripts/package.json" in skill_files
                assert json.loads(z.read("atelier/scripts/package.json")) == {"type": "module"}
                for path in skill_files:
                    mime, _ = mimetypes.guess_type(path, strict=False)
                    assert mime and mime != "application/octet-stream", (path, mime)
                    if path.startswith("atelier/scripts/") and path.endswith(".js"):
                        assert b".mjs" not in z.read(path), path
            assert all(not p.endswith(".LICENSE") and p not in ("LICENSE", "LICENSE-CONTENT")
                       for p in z.namelist())
    root = tmp/"atelier.mcpb"
    manifest = json.loads((root/"manifest.json").read_text())
    assert manifest["server"]["type"]=="node"
    server = manifest["server"]["entry_point"]
    bundle=(DIST/"atelier.mcpb").read_bytes()
    registry=json.loads((DIST/"server.json").read_text())
    assert manifest["compatibility"]["runtimes"]["node"]==">=18.0.0"
    assert registry["version"]==manifest["version"]=="6.0.0"
    assert registry["packages"][0]["fileSha256"]==hashlib.sha256(bundle).hexdigest()
    assert len(bundle)<256000
    run(root,server,"--self-test","--stdio-smoke-test")
    root = tmp/"atelier-skill.zip/atelier/scripts"
    for command in ["lint_output","verify_chronicle_chain","media_transfer","tactile_paint","anchor_chronicle"]:
        run(root,command+".js","--self-test")
    for command in ("export_iiif", "pack_atelier_archive"):
        assert run(root, command+".js", "--help")
    assert json.loads(run(root,"query_canon.js","--describe","歲末清晨安靜的窗邊","--format","dtcg"))["$description"]
    raw=run(root,"query_canon.js","--lang","zh","--describe","-",data="水邊的月亮".encode())
    assert raw
    assert json.loads(run(root,"lint_output.js","--response","-","--json",
                          data=b"8k masterpiece",code=1))["ok"] is False
    # Use Unicode paths, real exported bytes, a paper event, text with CRLF and opaque attachments.
    log=tmp/"舊作 1.jsonl"
    log.write_bytes(run(root,"tactile_paint.js","--id","fan-kuan-travelers-1000","--format","chronicle"))
    for flags in (["--signed",""],["--signed","test.png","--replay-data"],["--expected-root",""]):
        run(root,"verify_chronicle_chain.js",log,*flags,code=2)
    verification=run(root,"verify_chronicle_chain.js",log).decode()
    assert "INTERNAL_CHAIN_ONLY" in verification
    assert "--ots FILE.ots" in run(root,"verify_chronicle_chain.js","--help").decode()
    run(root,"verify_chronicle_chain.js",log,"--ots-bin","/missing/ots",code=2)
    # Detached v1, SHA-256 of the raw 32-byte seal, append salt and hash.
    # The following synthetic attestations exercise structure, never real time.
    seal=bytes.fromhex(json.loads(log.read_bytes().splitlines()[-1])["sha256"])
    header=bytes.fromhex("004f70656e54696d657374616d7073000050726f6f6600bf89e2e884e892940108")
    prefix=header+hashlib.sha256(seal).digest()+b"\xf0\x02xy\x08"
    calendar=b"https://calendar.invalid"
    pending=b"\x00"+bytes.fromhex("83dfe30d2ef90c8e")+bytes([len(calendar)+1,len(calendar)])+calendar
    block=bytes.fromhex("000588960d73d7190103a0f736")  # height 900000
    receipt=tmp/"receipt.ots"
    valid=prefix+pending
    receipt.write_bytes(valid)
    pin=hashlib.sha256(valid).hexdigest()
    command=[log,"--ots",receipt,"--ots-bin","/missing/ots"]
    assert b"OTS_PENDING_RECEIPT" in run(root,"verify_chronicle_chain.js",*command,"--expected-ots-sha256",pin)
    # A borrowed pending proof has no independently verifiable signature.
    run(root,"verify_chronicle_chain.js",*command,code=1)
    receipt.write_bytes(valid[:-1]+b"s")
    run(root,"verify_chronicle_chain.js",*command,"--expected-ots-sha256",pin,code=1)
    receipt.write_bytes(valid)
    run(root,"verify_chronicle_chain.js",*command,"--expected-ots-sha256","0"*64,code=1)
    run(root,"verify_chronicle_chain.js",log,"--expected-ots-sha256",pin,code=2)
    for bad in (b"synthetic receipt", b"x"+valid[1:], valid[:-1], valid+b"\x00",
                header+b"x"*32+valid[len(header)+32:],prefix+b"\xff"+pending,
                prefix+b"\xf0\x00"+pending, prefix+b"\x08"*256+pending, prefix+block):
        receipt.write_bytes(bad)
        run(root,"verify_chronicle_chain.js",*command,code=1)
    if os.name != "nt":
        fake=tmp/"fake-ots"
        def stub(reply, code=0, proof=valid):
            fake.write_text(
                f"#!{NODE}\nconst fs=require('node:fs'),path=require('node:path');\n"
                "const file=process.argv[3],root=path.join(path.dirname(file),'chronicle-root.sha256');\n"
                f"if(fs.readFileSync(root).toString('hex')!=='{seal.hex()}')process.exit(4);\n"
                "if(process.argv[2]==='stamp')"
                f"fs.writeFileSync(root+'.ots', Buffer.from('{proof.hex()}','hex'));\n"
                "else if(process.argv[2]!=='verify'||!fs.statSync(file).isFile())process.exit(3);\n"
                f"console.error({json.dumps(reply)}); process.exit({code});\n"
            )
            fake.chmod(0o700)
        stamp=tmp/"anchor.ots"
        anchor=["--root",seal.hex(),"--anchor-ots","--out",stamp,"--ots-bin",fake]
        stub("unexpected",proof=b"not a proof")
        run(root,"anchor_chronicle.js",*anchor,code=2)
        assert not stamp.exists()
        stub("")
        assert pin.encode() in run(root,"anchor_chronicle.js",*anchor)
        assert stamp.read_bytes()==valid and Path(str(stamp)+".sha256").read_text().strip()==pin
        run(root,"anchor_chronicle.js",*anchor,code=2)
        assert b"OTS_PENDING_RECEIPT" in run(root,"verify_chronicle_chain.js",log,"--ots",stamp)
        stamp.write_bytes(valid[:-1]+b"s")  # still legal URI, broken companion pin
        run(root,"verify_chronicle_chain.js",log,"--ots",stamp,code=1)
        success="Success! Bitcoin block 900000 attests existence as of 2025-06-05 UTC"
        receipt.write_bytes(prefix+b"\xff"+pending+block)
        for output, rc, code in [(success,0,0),(success,1,1),(success.replace("900000","900001"),0,1),
                                 ("Bitcoin block 900000 not found",0,1),("unknown",0,1)]:
            stub(output,rc)
            out=run(root,"verify_chronicle_chain.js",log,"--ots",receipt,"--ots-bin",fake,code=code)
            assert (b"OTS_CONFIRMED_AT_BLOCK" in out)==(code==0)
    receipt.write_bytes(valid)
    note=tmp/"附 註.txt"
    note.write_bytes("還沒畫完。\r\n".encode())
    png=root.parent/"assets/seal.png"
    book=tmp/"private.atelier"
    cli="pack_atelier_archive.js"
    args=["--session","2026-01-01T12:00:00Z","2026-01-01T12:01:00Z",log,
          "--attach","1",note,"--attach","1",png]
    run(root,cli,"pack",book,*args)
    extracted=tmp/"verified"
    run(root,cli,"verify",book,"--sha256",hashlib.sha256(book.read_bytes()).hexdigest(),"--extract",extracted)
    assert (extracted/"data/001/note.txt").read_bytes()==note.read_bytes()
    assert (extracted/"data/001/still.png").read_bytes()==png.read_bytes()
    assert (extracted/"data/001/chronicle.jsonl").read_bytes()==log.read_bytes()
    again=tmp/"copy.atelier"
    run(root,cli,"pack",again,*args)
    assert again.read_bytes()==book.read_bytes()
    oracle=tmp/"reference.atelier"
    subprocess.run([sys.executable, "-B", DIST.parents[1]/"scripts/pack_atelier_archive.py",
                    "pack", oracle, *args], check=True, stdout=subprocess.DEVNULL)
    assert oracle.read_bytes()==book.read_bytes(), "v4 and v5 ZIP bytes differ"
    if os.name != "nt":
        run(root,cli,"pack",tmp/"replaced.atelier",*args,"--attach","1",stamp,code=2)
        assert not (tmp/"replaced.atelier").exists()
    stamped=tmp/"session.atelier"
    run(root,cli,"pack",stamped,*args,"--attach","1",receipt)
    run(root,cli,"verify",stamped)
    with zipfile.ZipFile(stamped) as z:
        member="data/001/chronicle.ots"
        assert z.read(member)==valid
        assert (pin+"  "+member+"\n").encode() in z.read("manifest-sha256.txt")
        graph=json.loads(z.read("ro-crate-metadata.json"))["@graph"]
        assert {"@id":member} in next(e["result"] for e in graph if e["@type"]=="CreateAction")
    receipt.write_bytes(header+b"x"*32+pending)
    run(root,cli,"pack",tmp/"bad.atelier",*args,"--attach","1",receipt,code=2)
    assert not (tmp/"bad.atelier").exists()
    trial=bytearray(again.read_bytes())
    trial[-6]^=1
    again.write_bytes(trial)
    run(root,cli,"verify",again,"--extract",tmp/"bad",code=2)
    assert not (tmp/"bad").exists()
    print("PASS Node-compatible Skill, MCPB, CLI and sealed notebook with empty PATH",len(bundle),"MCPB bytes")
    return book.read_bytes(), args


if __name__=="__main__":
    with tempfile.TemporaryDirectory() as d:
        verify(Path(d))
