# 逐筆回看 · The stroke chronicle

Open `gallery/index.html` or a newly built `atelier.html`. After drawing, select **Replay strokes → My marks**. The current draft stays still beneath the pen. The visible path, including a single dot and any backtracking, uses the same pen as the original canvas. Undo and redo operate on the drawing before opening a replay. Closing the dialog leaves the original unchanged.

**Beside the artist** opens a separate, public material study for the linked work. In the collection, open a work's tactile study and draw directly there to see your own sixth layer over that study. An attached PNG stays at native resolution on the original canvas and never enters the log. A studio log contains only the pen layer, so reopening one gives you plain paper. A collection log carries its public study plus any marks made on that study. Opening a log never replaces a drawing.

These are **simulated studies** of bristles from `study_packet`. The clock is a teaching aid. No master is represented as having made those strokes in that order. The faint return is an invented search line. A documented revision would require technical evidence specific to that work. No such inference is made from a reproduction, infrared opacity, or the speaker's words.

| Stop | Western exercise | East Asian exercise |
| --- | --- | --- |
| 1 | Ground | Size the support |
| 2 | Search on a thin ground | Outline 勾勒 |
| 3 | Block in tonal masses | Build texture 皴擦 |
| 4 | Glaze and scumble | Lay a wash 渲染 |
| 5 | Accents and edge | Return and place accents 點苔 |
| 6 | Independent hand layer | Independent hand layer |

The wash enters beneath existing marks. The last tenth stays clear of generated pigment. The fifth stop matches the legacy fourth step. Without a hand stroke the sixth stop stays open. A layer button jumps to the end of that layer. On the time slider use arrows for adjacent strokes, Home / End for the limits and Page Up / Down for larger steps. Speed and pause scale affect playback only.

## Export and verify locally

```sh
python3 skills/atelier/scripts/tactile_paint.py --id fan-kuan-travelers-1000 \
  --edition 0 --format chronicle > study.jsonl
python3 -IS tests/test_chronicle.py
node --test tests/chronicle.test.cjs
python3 scripts/build_studio.py
python3 tests/browser_chronicle.py
```

The browser test uses Playwright and Chrome, separately from the Python runtime. File exports require Web Crypto. Use the local HTML file, localhost or a secure context. `atelier.html?collection` reopens the same local file so Web Crypto remains available. No online service or account is involved.

## atelier.chronicle/v1

[The record schema](../schemas/chronicle.schema.json) is supplemented by the two enforcing codecs in `gallery/chronicle.js` and `skills/atelier/scripts/chronicle.py`. A log contains one header, one or more ordered strokes and one seal. Keys are sorted by ASCII bytes at every level. JSON is compact ASCII with LF after every record including the seal. All numbers in JSON are integers. Unknown fields and alternate encodings are rejected.

* Maximum 12 MiB, 10,000 strokes, 250,000 points, 4096 pixels per side and 2,147,483,647 ms. Times are relative. A stroke starts at `t_ms`, exactly the preceding end plus `pause_before_ms`. Samples start at offset zero and are nondecreasing. Coordinates can leave the paper during pointer capture.
* Each study contains the ground sweep, three tentative strands, nine structural strands, a wash sweep and five short returns. Each is `simulated_study`. The study header includes the seed, paper parameters, grain in thousandths and a 32 × 32 coverage field. Its strokes carry the radius in hundredths of a pixel and the two pigment endpoints. `ratio` is the Kubelka–Munk load of the second pigment in thousandths. Timing slows at reversals and changes in coverage.
* Only `human_marks` may follow a study. Only that stage is legal in the separate `studio` track. The clock discards the absolute start, preserves relative gaps between retained strokes and ignores undone marks. No device ID, wall timestamp, speech, transcription, uploaded pixels or draft text enters the records. Handwriting and cadence can still identify people. Share deliberately.
* Each stroke's `points` is standard padded Base64. Each row has x, y, elapsed milliseconds, pressure (0–1024 for hands, 0–255 contact coverage for studies), tilt X and tilt Y in signed degrees. Derive tilt from altitude and azimuth when needed. Keep all coalesced samples, even repeated positions.
* Reset six positions and six velocities to zero per stroke. Coordinates on the 1/256 px grid use scaled integers. Write one mask byte per row. Bits 0–5 signal nonzero changes of velocity in channel order. Store each change as zig-zag unsigned LEB128, using `2n` for nonnegative n and `−2n−1` otherwise. Bits 6 and 7 select absolute little-endian IEEE 754 binary64 escapes for off-grid x and y in place of their normal channels. Each escape resets that predictor. Re-encoding must yield identical bytes. This preserves exact coordinates without smoothing or snapping.
* Initialize H with 32 zero bytes. For the header then each stroke, replace H with SHA-256 of the previous binary H followed by that record including LF. The seal records the stroke count and the final lowercase hexadecimal H. Compare with a separately retained root for stronger change detection. Anyone able to rewrite a log can also recompute its seal. The log alone neither authenticates its author nor proves physical pointer input.

The size regression uses 50 moving, pressure-varying strokes with 200 samples each. It measures the entire JSONL including Base64 and seal. Arbitrary high-entropy float coordinates or thousands of one-point strokes can take more space. Exact fidelity takes priority.
