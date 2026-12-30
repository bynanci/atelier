"""Run the unchanged Studio acceptance programs against v5's distribution."""
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
KIT = ROOT / "dist/v5"
SUITES = ["studio","chronicle","gesture","paper","recorder","voice","materials","brush","spacetime","surface","lessons","archive","meaning","meaning_paint","paper_reserve","styles_multimodal","scale","mcp"]


def main():
    with tempfile.TemporaryDirectory() as tmp:
        directory = Path(tmp)
        shutil.copytree(ROOT/"tests", directory/"tests")
        shutil.copytree(KIT/"gallery", directory/"gallery")
        if not sys.argv[1:] or "mcp" in sys.argv[1:]:
            shutil.copytree(KIT/"mcp",directory/"mcp")
            shutil.copyfile(ROOT/"v5/tests/host.py",directory/"mcp/atelier_mcp.py")
        (directory/"dist").mkdir()
        shutil.copyfile(KIT/"atelier.html",directory/"dist/atelier.html")
        # These fixtures and helpers belong to the independent v4 tests.
        for folder in ("evals","scripts","skills","docs","examples","schemas","lessons"):
            (directory/folder).symlink_to(ROOT/folder, target_is_directory=True)
        for name in sys.argv[1:] or SUITES:
            if name not in SUITES:
                raise ValueError(name)
            flags = []
            if name in ("chronicle","gesture"):
                flags = ["--engine", os.environ.get("ATELIER_BROWSER", "chromium")]
            subprocess.run([sys.executable,"-B",directory/"tests"/f"browser_{name}.py", *flags],check=True,cwd=directory)


if __name__=="__main__":
    main()
