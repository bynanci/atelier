"""Private offline plates for the visual benchmark. Only explicit inputs are read."""

from __future__ import annotations

import json
from pathlib import Path

import visual_metrics as pixels

TEMPLATE = Path(__file__).resolve().parents[1] / "evals/visual/report.html.in"


def render(report, plates, *, history=None, canvas=None) -> str:
    source = {
        "report": report,
        "plates": plates,
        "history": history,
        "canvas": canvas,
        "metrics": pixels.METRICS,
    }
    encoded = (
        json.dumps(source, ensure_ascii=False, allow_nan=False)
        .replace("<", "\\u003c")
        .replace("&", "\\u0026")
    )
    template = TEMPLATE.read_text(encoding="utf-8")
    if template.count("%%STUDY%%") != 1:
        raise ValueError("Missing visual report data slot")
    return template.replace("%%STUDY%%", encoded)
