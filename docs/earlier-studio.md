# 早期工作室研究與選配工具 · Earlier studio notes

[回到目前畫室](../README.md) · [靜室目前的分享與翻頁範圍](../mcp/README.md#quiet-studio--optional-mcp-apps)

## v2.1 · 讓畫面忠於說話的人

> 用木版畫。媽媽的聲音是一顆鮮紅色方塊。雨往上走。

媒材可以寫在原話裡，也可以不寫。展開「落在紙上」下方的「這一筆的質地」，可以讀到這一稿借用了什麼紙、什麼顏料，筆怎麼走，邊緣在哪裡停下來。畫室會保留你指定的色彩和形狀。你的手繪筆跡留在另一層，換用料不會重新處理那一層。

The Skill, MCP prompts and offline studio share [bilingual material directions](../skills/atelier/references/material-directions.json). A requested medium overrides a suggested work. Where a reference helps, borrow its handling without importing its subject. For a compact study, run `python3 skills/atelier/scripts/tactile_paint.py --id ma-yuan-angler-1195 --format brief --lang en`. The nine surface treatments work with Canvas2D, WebGL 2 and WebGPU.

[本次研究與重跑方式](../evals/visual/README.md) · [12 組新圖的量測表](../evals/visual/REPORT.md) · [數值與來源紀錄](../evals/visual/results.json)。五項指標經 Holm 校正後均未達統計顯著。跨家族盲評與逐張標記仍待進行。畫室不會把數字當成你表達得好不好的判準。

## v2.0 · 自行選用的工作方式

**靜室** 在宣告支援 MCP Apps 的主機中，查閱典藏或輸出色票時可以直接看見配色。點選一個顏色，只把色碼寫進手記。按「分享手記給模型」才會傳出這段文字。工具收到的原話與觀者讀法分欄放置。主機對原始對話有自己的資料政策。

**[Quiet Studio](../mcp/README.md#quiet-studio--optional-mcp-apps)** uses the 2026-01-26 MCP Apps protocol with no SDK or external assets. The server only offers these resources to clients advertising `io.modelcontextprotocol/ui` with `text/html;profile=mcp-app`. Other hosts continue to receive lean text/JSON. The MCPB includes English (US) and Traditional Chinese metadata.

- **[本機語音工具](../optional/voice-companion/README.md)** 可用已下載的 Breeze-ASR-25 轉錄台灣華語，或用 Breeze-ASR-26 處理台語。台語輸出採華語漢字，請先核對原意。A local WAV becomes an editable transcript. Only a separate `describe` command feeds the edited words to the canon through stdin.
- **[未完成的 AI 草稿](../optional/c2pa-provenance/README.md)** 只適用於由人提供提示的 AI 氣氛草稿。簽署前清除 EXIF 與 GPS，以新檔保存。The local signer uses C2PA 2.5 disclosure fields and labels the result **Atelier Provisional Mirror · Unfinished provisional AI draft**. Its certificate can identify the signer. Ordinary studio exports remain unsigned.

Both companions use separate opt-in environments. Models, credentials, audio and personal drafts stay out of the toolkit. The Skill and MCP server keep their Python standard-library runtime.
