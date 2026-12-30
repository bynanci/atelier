"""Compare fresh stdin queries and one long-lived MCP to the independent v4 reader."""
import json
from pathlib import Path
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[2]
SCRIPTS = Path("skills/atelier/scripts")
KIT = ROOT / "dist/v5"
sys.path.insert(0, str(ROOT / SCRIPTS))
import query_canon as oracle


def main():
    works = oracle.load_canon()
    prompts = [json.loads(line)["prompt"] for line in
               (ROOT / "evals/spoken-prompts.jsonl").read_text(encoding="utf-8").splitlines()]
    prompts.extend([
        "月亮是紅的……也許是藍的。", "月亮是紅的。不對，改成藍色。",
        "我想回家，又不想回家。", "不要畫月亮。", "not lonely",
        "One heavy stroke, then lift. My suitcase feels heavy.",
        "媽媽的聲音是一顆紅色方塊。", "💭" * 4096,
    ])
    frames, expected = [], []
    for i, words in enumerate(prompts, 1):
        choice = oracle.find_resonance(works, words)
        reference = json.dumps([choice] if choice else [], indent=2, ensure_ascii=False) + "\n"
        out = subprocess.check_output(
            ["node", KIT/SCRIPTS/"query_canon.mjs", "--describe", "-", "--format", "json"],
            input=words.encode(), timeout=30)
        assert out == reference.encode(), f"CLI mismatch in description {i}"
        frames.append(json.dumps({
            "jsonrpc": "2.0", "method": "tools/call", "id": i,
            "params": {"name": "atelier_query_canon", "arguments": {"description": words, "lang": "both"}},
        }, ensure_ascii=False))
        expected.append(oracle.format_resonance(choice, "both"))
    data = "\n".join(frames + frames[::-1]) + "\n"
    output = subprocess.check_output(["node", KIT/"mcp/atelier_mcp.mjs"], input=data.encode(), timeout=60)
    replies = [json.loads(line) for line in output.splitlines()]
    assert len(replies) == 2 * len(prompts)
    for reply, reference in zip(replies, expected + expected[::-1]):
        assert reply["result"]["content"][0]["text"] == reference, f"MCP mismatch in description {reply['id']}"
    print(f"PASS v4 parity for {len(prompts)} fresh CLI results and {len(replies)} successive MCP calls")


if __name__ == "__main__":
    main()
