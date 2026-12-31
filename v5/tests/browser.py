"""Run the unchanged Studio acceptance programs against v5's distribution."""
import os
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
KIT = ROOT / "dist/v5"
SUITES = ["studio","chronicle","gesture","paper","recorder","voice","materials","brush","spacetime","surface","lessons","archive","meaning","meaning_paint","paper_reserve","styles_multimodal","scale","mcp"]


def replay_surfaces(engine):
    from artwork import check_original_surface, check_dense_replay, sync_playwright

    with sync_playwright() as pw:
        browser = getattr(pw, engine).launch()
        page = browser.new_page()
        requests = []
        page.route(re.compile("^https?://"), lambda route: (requests.append(route.request.url), route.abort()))
        page.goto((KIT / "atelier.html").as_uri())
        check_original_surface(page)
        check_dense_replay(page)
        assert not requests, requests
        print("PASS", engine, "original pen, dense seeks and imported layer isolation")
        browser.close()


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
        # The wet-field regression targets the built v5 bundle, not the v4
        # fixture above. Keep its relative gallery assets in the same place.
        surface = directory/"dist/v5"
        surface.mkdir(parents=True)
        shutil.copyfile(KIT/"atelier.html", surface/"atelier.html")
        shutil.copytree(KIT/"gallery", surface/"gallery")
        # These fixtures and helpers belong to the independent v4 tests.
        for folder in ("evals","scripts","skills","docs","examples","schemas","lessons"):
            (directory/folder).symlink_to(ROOT/folder, target_is_directory=True)
        for name in sys.argv[1:] or SUITES:
            if name not in SUITES:
                raise ValueError(name)
            flags = []
            if name in ("chronicle","gesture"):
                flags = ["--engine", os.environ.get("ATELIER_BROWSER", "chromium")]
            if name == "chronicle" and flags[1] != "chromium":
                replay_surfaces(flags[1])
            subprocess.run([sys.executable,"-B",directory/"tests"/f"browser_{name}.py", *flags],check=True,cwd=directory)


if __name__=="__main__":
    main()
