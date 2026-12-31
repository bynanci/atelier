# 逐筆回看 · The stroke chronicle

Open `gallery/index.html` or a newly built `atelier.html`. After drawing, select **Study & hand → My marks**. The current draft stays still beneath the pen. The visible path, including a single dot and any backtracking, uses the same pen as the original canvas. Undo and redo operate on the drawing before opening a replay. Closing the dialog leaves the original unchanged.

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

The wash enters beneath existing marks. The last tenth stays clear of generated pigment. The fifth stop matches the legacy fourth step. Without a hand stroke the sixth stop stays open. A layer button jumps to the end of that layer. On the time slider use arrows for adjacent passes or records, Home / End for the limits and Page Up / Down for larger steps. Speed and pause scale affect playback and movie timing. Neither changes the file.

### Watch the tip move

[Download the offline demo](https://github.com/bynanci/atelier/raw/6964b18fe8ce4eef6941cbe9fdd7e0baf14cc3b7cdc4e25c96eee7bbd3bcb03b/docs/brush-audit/atelier-brush-demo-v3.0.0.zip), unzip it and open `demo.html`. Compare the pressure curve, bristle contact and the last 120 ms of colour change on any of the 48 studies. Try the Fan Kuan turn at 4.656 s and the dry return in Xu Wei. The [v3.0.0 audit and movie samples](https://github.com/bynanci/atelier/tree/6964b18fe8ce4eef6941cbe9fdd7e0baf14cc3b7cdc4e25c96eee7bbd3bcb03b/docs/brush-audit) include reproduction steps. The studio's **See it unfold** follows the speaker's phrases in separate pictures. **Beside the artist** always follows the selected study.

**Brush motion** is the default study view. Try Fan Kuan at half speed. Three fine hairs test the outline. Nine strands land together, open as the brush loads, slow into the turn and separate on release. The wash wicks out from the path. Five hairs return for the accent. The changing edge of the ink locates the tip without a cursor. Pauses hold the preceding image. Reducing their duration leaves the turns and pressure changes inside a pass intact.

**Individual records** lets you inspect the same 19 records one by one. Switching clocks retains the position within the pass, including the relative position in the wait before the next pass. A hand stroke keeps its recorded timing in both views. The moving hand edge is just the portion of the straight segment reached between two consecutive samples. The player never fits a curve or applies simulated pigment to your pen layer.

The five-pass clock is a display copy. The gallery carries travel time, pressure, taper and dwell from the local brush simulation. An imported study only uses that clock when its edition, seed and bristle paths match. For other editions the player estimates travel and dwell from the supplied geometry. Each pixel keeps the strongest contact reached so far, even at a crossing. Fresh liquid settles into the original grain and dry skips stay open. Scrubbing discards future deposits. No derived timing or pixels enter the v1 log, its SHA-256 seal or the optional signature.

### Keep the three kinds of time separate

**Follow the brush** replays one to three named gestures on the current text-only draft. **By passage** adds subjects in phrase order. **Study & hand** offers a public material study and a pen log. The extra turn and phrase clocks change simulated timing only. A human trace keeps its original samples. In the study, optional damp paper, blotting and synthesized friction are local to the view. The final dry plate remains available with sound and simulation off.

See [the measurements](quiet-studio/README.md), [multi-session notebooks and IIIF](archives.md) and [print size](scale.md). A standalone v1 chain never needs a new surface file. Import a matching sidecar explicitly or put both in one `.atelier` notebook.

## Export and verify locally

```sh
python3 skills/atelier/scripts/tactile_paint.py --id fan-kuan-travelers-1000 \
  --edition 0 --format chronicle > study.jsonl
python3 -IS tests/test_chronicle.py
node --test tests/chronicle.test.cjs
python3 scripts/build_studio.py
python3 tests/browser_chronicle.py
```

Use the Skill archive or toolkit for the local export commands. The read-only MCP bundle omits the file exporters. The browser test uses Playwright and Chrome, separately from the Python runtime. File exports require Web Crypto. Use the local HTML file, localhost or a secure context. `atelier.html?collection` reopens the same local file so Web Crypto remains available. No online service or account is involved.

## atelier.chronicle/v1

[The record schema](../schemas/chronicle.schema.json) is supplemented by the two enforcing codecs in `gallery/chronicle.js` and `skills/atelier/scripts/chronicle.py`. A log contains one header, one or more ordered strokes and one seal. Keys are sorted by ASCII bytes at every level. JSON is compact ASCII with LF after every record including the seal. All numbers in JSON are integers. Unknown fields and alternate encodings are rejected.

* Maximum 12 MiB, 10,000 strokes, 250,000 points, 4096 pixels per side and 2,147,483,647 ms. Times are relative. A stroke starts at `t_ms`, exactly the preceding end plus `pause_before_ms`. Samples start at offset zero and are nondecreasing. Coordinates can leave the paper during pointer capture.
* Each study contains the ground sweep, three tentative strands, nine structural strands, a wash sweep and five short returns. Each is `simulated_study`. The study header includes the seed, paper parameters, grain in thousandths and a 32 × 32 coverage field. Its strokes carry the radius in hundredths of a pixel and the two pigment endpoints. `ratio` is the Kubelka–Munk load of the second pigment in thousandths. Timing slows at reversals and changes in coverage.
* Only `human_marks` may follow a study. Only that stage is legal in the separate `studio` track. The clock discards the absolute start, preserves relative gaps between retained strokes and ignores undone marks. No device ID, wall timestamp, speech, transcription, uploaded pixels or draft text enters the records. Handwriting and cadence can still identify people. Share deliberately.
* Each stroke's `points` is standard padded Base64. Each row has x, y, elapsed milliseconds, pressure (0–1024 for hands, 0–255 contact coverage for studies), tilt X and tilt Y in signed degrees. Derive tilt from altitude and azimuth when needed. Keep all coalesced samples, even repeated positions.
* Reset six positions and six velocities to zero per stroke. Coordinates on the 1/256 px grid use scaled integers. Write one mask byte per row. Bits 0–5 signal nonzero changes of velocity in channel order. Store each change as zig-zag unsigned LEB128, using `2n` for nonnegative n and `−2n−1` otherwise. Bits 6 and 7 select absolute little-endian IEEE 754 binary64 escapes for off-grid x and y in place of their normal channels. Each escape resets that predictor. Re-encoding must yield identical bytes. This preserves exact coordinates without smoothing or snapping.
* A regular CSS grid can map to irregular binary64 canvas coordinates. The adaptive form begins with `0xc3`, a mask that cannot start a plain sample, then a one-byte axis mask (1 for x, 2 for y, 3 for both). For each selected axis, x before y, store the anchor and step as two little-endian binary64 numbers. The anchor is the first coordinate closest to zero. Estimate a common step from coordinate differences and refine it over the full span. A stationary axis uses a zero step. No viewport data is needed.
* In adaptive axes, the normal delta channel carries `v = 8q + r`. Decode `q = floor((v + 4) / 8)` with `|q| ≤ 2²⁴`. Compute `anchor + q × step` with separate binary64 multiplication and addition. Add `r` (−4 through 3) to that result's unsigned 64-bit representation to recover the exact original coordinate. Use the original absolute escape if the correction does not fit. Only use the adaptive form if its full binary payload is strictly smaller. Both codecs reproduce and check the canonical representation.
* Initialize H with 32 zero bytes. For the header then each stroke, replace H with SHA-256 of the previous binary H followed by that record including LF. The seal records the stroke count and the final lowercase hexadecimal H. Compare with a separately retained root for stronger change detection. Anyone able to rewrite a log can also recompute its seal. The log alone neither authenticates its author nor proves physical pointer input.

The size regressions use 50 moving, pressure-varying strokes with 200 samples each. The fixed-grid fixture takes 52,562 bytes. Transforming integer CSS coordinates from 521 × 562.68 to 1500 × 1620 through the Studio pen takes 62,004 bytes. The 1/16 and 1/256 CSS pixel variants also stay under 80,000 bytes, including Base64 and seal. Arbitrary high-entropy float coordinates or thousands of one-point strokes can take more space. Exact fidelity takes priority.

## Local time-lapse and provenance

In **Replay strokes → Export a local time-lapse**, choose a canvas or add commentary in the current language with a palette bar. Check the mode, frame count and duration before exporting.

* MP4 and WebM start at **As played**, 30 fps. Choose 60 fps for finer sampling. The current replay mode, speed and pauses determine the clock. The v6 Studio samples motion at the chosen rate and holds the previous pose across a pause. It preserves initial blank paper and includes the final pose. A single video packet can last seconds. A 30 fps export of the Fan Kuan exercise at 1× used 233 packets in the [v6 study](quiet-studio/v6/README.md).
* PNG ZIP starts at **Every stroke**, 12 fps. Positive steps always count the original records. Choose 1, 2, 5 or 10. Stepping holds the preceding image during Ma gaps, including pauses inside a group. At zero pause scale, one frame per record yields 19 PNGs for a study with no pen strokes. The CLI frame exporter also follows the original records. Changing format keeps the movie and PNG timing selections separate.

Both plans include the last stroke. Exports use the original canvas at 1:1. An odd video dimension is padded. Sound is off by default. A continuous simulated study can include generated brush friction when a local audio encoder is available. No microphone, recorded speech or original audio is used. Hand-only records, stepped plans and PNG sequences stay silent. A movie of “My marks” **includes** the visible draft, even though a JSONL never contains it. A collection PNG attachment is excluded from both. Use the original PNG export to keep it.

The browser creates the encoder on request. In v6 MP4 tries AV1, AVC, then VP9. WebM tries VP9 then AV1. An actual encode and mux test follows capability checks. Time is planned in microseconds. For [Mediabunny](../gallery/vendor/README.md) the final packet times must be strictly increasing and stay within one container tick of that plan. If two poses cannot fit, the local download falls back to PNG. A selected file stream is aborted on failure and can be retried as ZIP. Every frame closes immediately after `encode`. The encoder queue is limited to four pending inputs and packet writes are serialized. After 16 outstanding submissions, the encoder and file writer drain before any more input, even for codecs deferring output until a flush. Native codec output varies by implementation. The reproducibility checks cover the frame plan, reference pixels and lossless frame hashes. H.264 in particular may miss a faint moving tip. Retain the original chronicle and PNGs for inspection. When WebCodecs is missing, choose **PNG · ZIP**. The fallback works without any muxer.

Exports stop at 18,000 frames or 128 MiB in memory. When supported, **Stream to a local file** uses the browser's file picker and commits only after finalization. The streaming ZIP ceiling is just under 4 GiB. Cancel discards the local stream. Use larger stroke groups or reduce the pause scale for long sessions.

```sh
python3 -IS scripts/verify_chronicle_chain.py study.jsonl
python3 -IS scripts/verify_chronicle_chain.py study.jsonl --expected-root "$SAVED_ROOT"
python3 -IS skills/atelier/scripts/tactile_paint.py --chronicle study.jsonl --export-frames frames
python3 -IS skills/atelier/scripts/tactile_paint.py --id vermeer-milkmaid-1658 --edition 1 \
  --export-frames other-frames --every 5
```

Each output directory must be new. `frames.json` records the log root, numbered PNG filenames, final included stroke, end times and SHA-256 hashes. Use `--every N` to reduce the number of images. The local renderer caps the job at 500 million output pixels and two million pixels of hand travel. It uses the saved paper, wash, masks and exact stroke coordinates. Antialiasing and colour rounding differ between Python and browser rasterizers. A hash comparison must use the same renderer.

The [optional C2PA signer](../optional/c2pa-provenance/README.md) signs a fresh final PNG rendered from the verified JSONL. The binding applies to **that image and its log**. The video and ZIP remain unsigned. The profile records the source groups, a rolling digest and counts. The signer receives no input image for this mode. A signature authenticates the signer's statement subject to certificate trust. It cannot establish physical input or authorship.

## Three views of one log

Choose a view at the top of **Replay strokes**. Switching views keeps the playhead, original samples and underlying canvas. Saving a log or exporting frames never captures the 3D scene, a selected slice or a reduced display mesh.

* **2D canvas** shows proportions and colour at the selected time.
* **2.5D layers** separates the study into its individual materials, with a sixth sheet for any pen strokes. A studio log shows the base and up to five chronological groups of pen strokes. Use **Side by side** to inspect a sheet without overlap. Selecting a layer on the timeline highlights its sheet.
* **3D time** places later strokes higher. Width follows pressure. Colour distinguishes layers until you select **Pigment**. Hover or tap to project a stroke onto the final drawing on the floor. Drag to orbit, or focus the view and use the arrow keys. **Home** and **Reset view** restore the camera. On the timeline, **Home** and **End** seek to the start and end instead. The selected stroke also gets a projection when using the keyboard.
* **Ma spacing** changes only the height allotted to gaps. **Time window** narrows the band around the horizontal playhead plane. Greyed strokes outside the band provide context. Use **Pauses** in the playback controls to change how long those gaps last in the player and time-lapse.

No view moves automatically. The viewer honors reduced motion. The HTML controls, pen data and CSS sheets remain available when WebGL 2 cannot start or its context is lost. The display budget is 120,000 vertices on desktop and 24,000 for narrow, touch-first or low-memory devices. Above budget, the renderer reserves endpoints, bends, long dwells and significant pressure changes, then thins the remaining display samples. If the reserved points alone exceed the budget it opens the layer view. This never changes the source of a 2D replay, a signed frame or a JSONL.

### Verify a device locally

```sh
python3 scripts/build_studio.py --include-benchmark
python3 tests/browser_spacetime.py --benchmark
# On a machine with a real display and its integrated GPU selected
python3 tests/browser_spacetime.py --require-hardware
```

The separate `dist/spacetime-check.html` runs without Python, a server or a network. Open the file and start a test explicitly. No GPU probe runs in the studio. The test uses 50 synthetic strokes, 5,000 ribbon segments and 20,000 vertices. It discards 25 warm-up frames and measures 180 animation-frame intervals plus the final GPU drain. The JSON report includes renderer, dimensions, average FPS, p95 frame interval and GL error. Keep the page visible. Test results stay on the device.

Use the full 768 × 400 view with the integrated GPU selected and a display set to at least 60 Hz. The hardware check rejects known software and unknown renderers and requires at least 55 FPS. Confirm the actual adapter independently because browser names do not reliably distinguish integrated and discrete hardware. The 375 × 284 view uses a 25% slice, drawing both context and selected ribbons. Run it on the target phone and also exercise an over-budget log in the studio to confirm the layers remain usable. A narrow desktop viewport tests layout only.

CI uses SwiftShader for functional coverage and reports timings separately. During development one standalone run of Chrome Headless Shell 151 on Linux with SwiftShader measured 33.43 FPS on the full view and 17.36 FPS on the compact slice. Other full-view runs ranged from 18.87 to 21.22 FPS under different loads. Physical desktop and handset measurements remain open.

On 2026-12-29 the v4 candidate ran the 180-frame check in Chromium 151 on Linux with ANGLE / Vulkan SwiftShader, at 768 × 400 with 20,000 vertices split across 20 batches. It took 7,971 ms, or 22.58 FPS, with a 98.7 ms p95 and GL error 0. This software run provides a reproducible workload. It does not qualify for the integrated GPU target. For a device report record the device, independently confirmed GPU, OS, browser, screen refresh, viewport and the exported JSON. Do not attach personal logs.
