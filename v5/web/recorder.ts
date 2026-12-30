import {crc32, fields} from '../core/zip.js'
import type {Header,Stroke,Log} from '../core/chronicle.js'

interface Moment {index:number;stage:number;elapsed:number;visible:number;stroke:Stroke}
interface Clock {
 duration:number
 items:{index:number,wait:number,end:number}[]
 at(time:number,index?:number):Moment
}
interface Plan {count:number;fps:number;at(i:number):Moment}
type Render=(i:number)=>HTMLCanvasElement
type Progress=(n:number,total:number)=>void
interface Job {
  plan:Plan, canvas:HTMLCanvasElement, render:Render, format:string, stream?:FileSystemWritableFileStream|null
  signal:AbortSignal, progress:Progress, bitrateScale?:number
}
type Encoding={
 count:number,fps:number,config:VideoEncoderConfig,render:Render,signal:AbortSignal,
 progress?:Progress,runtime?:Pick<typeof globalThis,'VideoFrame'|'VideoEncoder'>,
 write:(chunk:EncodedVideoChunk,metadata?:EncodedVideoChunkMetadata)=>Promise<void>
}
interface Controls {
 page:HTMLElement, base:HTMLCanvasElement|null, zh:boolean, pause:()=>void,
 settings:(records:boolean)=>{clock:Clock,log:Log & {source?:Log},speed:number}
}
interface Multiplexer {
 StreamTarget:new(stream:WritableStream,options:{chunked:boolean,chunkSize:number})=>{buffer?:ArrayBuffer}
 BufferTarget:new()=>{buffer:ArrayBuffer}
 Output:new(options:{target:object,format:object})=>{
   state:string,start():Promise<void>,addVideoTrack(source:object,settings:{frameRate:number}):void,
   finalize():Promise<void>,cancel():Promise<void>
 }
 Mp4OutputFormat:new(options:{fastStart:false|'in-memory'})=>object
 WebMOutputFormat:new()=>object
 EncodedVideoPacketSource:new(codec:string)=>{add(packet:object,meta?:EncodedVideoChunkMetadata):Promise<void>}
 EncodedPacket:{fromEncodedChunk(chunk:EncodedVideoChunk):object}
}
declare const AtelierReplay:{
 renderer(log:Log,base:HTMLCanvasElement|null):(ctx:CanvasRenderingContext2D,m:Moment)=>void
 captions(header:Header,zh:boolean):string[][]
 workFor(header:Header):{artist:string}|null
 palette(s:Stroke):string
 download(b:Blob,n:string):void
}
const host=globalThis as typeof globalThis & {AtelierMux?:Multiplexer,
 showSaveFilePicker?:(options:{suggestedName:string})=>Promise<FileSystemFileHandle>}
export function recorder(bundledMux:(()=>Multiplexer)|null) {
  const CAP = 128 * 1024 * 1024,
    MAX_FRAMES = 18000;
  const HIGH_WATER = 4,
    MAX_OUTSTANDING = 16;
  function checkAbort(signal:AbortSignal) {
    if (signal?.aborted) throw new DOMException("Cancelled", "AbortError");
  }
  const stamp = (i:number, fps:number) => Math.round((1e6 * i) / fps);

  // every=0 samples the clock, including partial pen paths. Positive N keeps
  // one frame per N strokes. Ma holds the prior frame, never a future mark.
  function schedule(clock:Clock, { every = 0, fps = every ? 12 : 30, speed = 1 }: {every?:number,fps?:number,speed?:number} = {}) {
    if (
      !Number.isInteger(fps) ||
      fps < 1 ||
      fps > 60 ||
      !Number.isInteger(every) ||
      every < 0 ||
      every > 10000 ||
      !Number.isFinite(speed) ||
      speed < 0.25 ||
      speed > 8 ||
      !clock.items.length
    )
      throw Error("Invalid timing");
    const frames:{time:number,index?:number}[] = [];
    if (!every) {
      const count = Math.ceil((clock.duration * fps) / (1000 * speed));
      if (count >= MAX_FRAMES) throw RangeError("Frame budget");
      for (let i = 0; i < count; i++) frames.push({ time: (i * 1000 * speed) / fps });
      frames.push({ time: clock.duration });
    } else {
      let wait = 0,
        held = 0;
      for (const e of clock.items) {
        wait += e.wait;
        const through = Math.round((wait * fps) / (1000 * speed));
        if (frames.length + through - held >= MAX_FRAMES) throw RangeError("Frame budget");
        if (held < through) {
          // Even inside the first group the preceding pen has landed. Hold
          // that exact state instead of skipping the gap or exposing a later pen.
          const previous = clock.items[e.index - 1];
          const hold = previous ? { time: previous.end, index: previous.index } : { time: 0, index: 0 };
          while (held < through) {
            frames.push(hold);
            held++;
          }
        }
        if ((e.index + 1) % every === 0 || e.index === clock.items.length - 1)
          frames.push({ time: e.end, index: e.index });
      }
    }
    if (frames.length > MAX_FRAMES) throw RangeError("Frame budget");
    return {
      fps,
      count: frames.length,
      at(i:number) {
        const f = frames[i];
        return clock.at(f.time, f.index);
      },
    };
  }

  // WebCodecs callbacks cannot return promises. Serialize muxer writes, cap
  // both queues, and wake on dequeue, asynchronous sink errors or cancellation.
  async function encodeFrames({
    count,
    fps,
    config,
    render,
    write,
    signal,
    progress = () => {},
    runtime = globalThis,
  }:Encoding) {
    let fatal:unknown = null,
      wake:(()=>void)|null = null,
      pending = 0,
      written = 0,
      writes = Promise.resolve();
    function notify() {
      wake?.();
      wake = null;
    }
    function fail(error:unknown) {
      fatal ??= error;
      notify();
    }
    const encoder = new runtime.VideoEncoder({
      error: fail,
      output(chunk, metadata) {
        if (fatal || signal?.aborted) return;
        pending++;
        writes = writes
          .then(async () => {
            if (!fatal && !signal?.aborted) {
              await write(chunk, metadata);
              written++;
            }
          })
          .catch(fail)
          .finally(() => {
            pending--;
            notify();
          });
      },
    });
    const cancel = () => {
      notify();
      if (encoder.state !== "closed") encoder.close();
    };
    function check() {
      checkAbort(signal);
      if (fatal) throw fatal;
    }
    async function drain(expected:number) {
      await encoder.flush();
      await writes;
      check();
      if (written !== expected) throw Error("Encoder dropped frames");
    }
    encoder.addEventListener("dequeue", notify);
    signal?.addEventListener("abort", cancel, { once: true });
    try {
      check();
      encoder.configure(config);
      for (let i = 0; i < count; i++) {
        check();
        // A codec may dequeue inputs before it emits a single packet. Bound
        // lookahead and queued sink work together, including during flush.
        if (i - written >= MAX_OUTSTANDING) await drain(i);
        while (encoder.encodeQueueSize >= HIGH_WATER || pending >= HIGH_WATER) {
          await new Promise<void>((resolve) => {
            wake = resolve;
          });
          check();
        }
        const frame = new runtime.VideoFrame(render(i), {
          timestamp: stamp(i, fps),
          duration: stamp(i + 1, fps) - stamp(i, fps),
        });
        try {
          encoder.encode(frame, { keyFrame: i % (2 * fps) === 0 });
        } finally {
          frame.close();
        }
        if (i % 8 === 0) progress(i + 1, count);
      }
      await drain(count);
      progress(count, count);
    } finally {
      signal?.removeEventListener("abort", cancel);
      encoder.removeEventListener("dequeue", notify);
      if (encoder.state !== "closed") encoder.close();
      await writes;
    }
  }
  let load:Promise<Multiplexer>|null = null;
  async function muxer() {
    if (load) return load;
    if (bundledMux) return (load = Promise.resolve(bundledMux()));
    if (host.AtelierMux) return host.AtelierMux;
    load = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = "./vendor/mediabunny.min.js";
      script.onload = () => host.AtelierMux ? resolve(host.AtelierMux) : reject(Error("Muxer unavailable"));
      script.onerror = () => {
        load = null;
        reject(Error("Local muxer missing"));
      };
      document.head.append(script);
    });
    return load;
  }

  async function profile(format:string, width:number, height:number, fps:number) {
    if (!globalThis.VideoEncoder || !globalThis.VideoFrame) return null;
    // MP4 prefers H.264. Browsers without an AVC encoder can mux VP9 in MP4.
    const pixels = width * height;
    // At 60 fps even a 720p pen canvas can exceed Level 3.1's throughput.
    const blocks = Math.ceil(width / 16) * Math.ceil(height / 16);
    const level = ([
      [3600, 108000, "1f"],
      [5120, 216000, "20"],
      [8192, 245760, "29"],
      [8704, 522240, "2a"],
      [36864, 983040, "33"],
      [36864, 2073600, "34"],
    ] as const).find(([max, perSecond]) => blocks <= max && blocks * fps <= perSecond);
    const avc = "avc1.4200" + (level?.[2] ?? "34");
    const codecs =
      format === "mp4"
        ? [
            ["avc", avc],
            ["vp9", "vp09.00.10.08"],
          ]
        : [
            ["vp9", "vp09.00.10.08"],
            ["vp8", "vp8"],
          ];
    for (const [codec, id] of codecs) {
      const config:VideoEncoderConfig & {bitrate:number} = {
        codec: id,
        width,
        height,
        framerate: fps,
        latencyMode: "quality",
        bitrate: Math.round(Math.min(16000000, Math.max(600000, pixels * fps * 0.24))),
      };
      if (codec === "avc") config.avc = { format: "avc" };
      try {
        if ((await VideoEncoder.isConfigSupported(config)).supported) return { codec, config };
      } catch {
        /* Probe the next installed codec. */
      }
    }
    return null;
  }

  async function video({ plan, canvas, render, format, stream, signal, progress, bitrateScale = 1 }:Job) {
    const selected = await profile(format, canvas.width, canvas.height, plan.fps);
    if (!selected) throw Error("No local encoder");
    // Optional local encoding control for the matched-frame brush study.
    if (![1, 2].includes(bitrateScale)) throw RangeError("Unsupported bitrate scale");
    selected.config.bitrate = Math.min(16000000, selected.config.bitrate * bitrateScale);
    const M = await muxer();
    checkAbort(signal);
    // StreamTarget closes its own writer on cancel. A separate proxy keeps
    // the user's file transactional until every frame and index is complete.
    const target = stream
      ? new M.StreamTarget(new WritableStream({ write: (chunk) => stream.write(chunk) }), {
          chunked: true,
          chunkSize: 1 << 20,
        })
      : new M.BufferTarget();
    const output = new M.Output({
      target,
      format:
        format === "mp4"
          ? new M.Mp4OutputFormat({ fastStart: stream ? false : "in-memory" })
          : new M.WebMOutputFormat(),
    });
    const source = new M.EncodedVideoPacketSource(selected.codec);
    output.addVideoTrack(source, { frameRate: plan.fps });
    let size = 0;
    try {
      await output.start();
      await encodeFrames({
        count: plan.count,
        fps: plan.fps,
        config: selected.config,
        render,
        signal,
        progress,
        write(chunk, meta) {
          size += chunk.byteLength;
          if (!stream && size > CAP) throw RangeError("Export size");
          return source.add(M.EncodedPacket.fromEncodedChunk(chunk), meta);
        },
      });
      checkAbort(signal);
      await output.finalize();
      checkAbort(signal);
      return {
        codec: selected.codec,
        blob: stream ? null : new Blob([target.buffer!], { type: "video/" + format }),
      };
    } catch (e) {
      if (output.state !== "finalized" && output.state !== "canceled") await output.cancel().catch(() => {});
      throw e;
    }
  }

  async function pngZip({ plan, render, stream, signal, progress }:Job) {
    const central:Blob[] = [],
      parts:Blob[] = [];
    let offset = 0;
    async function push(data:Blob) {
      checkAbort(signal);
      offset += data.size;
      if (offset > (stream ? 0xffff0000 : CAP)) throw RangeError("ZIP size");
      if (stream) await stream.write(data);
      else parts.push(data);
    }
    for (let i = 0; i < plan.count; i++) {
      checkAbort(signal);
      const png = await new Promise<Blob|null>((resolve) => render(i).toBlob(resolve, "image/png"));
      if (!png) throw Error("PNG unavailable");
      const name = new TextEncoder().encode("frame-" + String(i + 1).padStart(6, "0") + ".png");
      const crc = crc32(new Uint8Array(await png.arrayBuffer()));
      const common = [20, 0, 0, 0, 33, [crc], [png.size], [png.size], name.length, 0];
      central.push(new Blob([fields([0x02014b50], 20, ...common, 0, 0, 0, [0], [offset]), name]));
      await push(new Blob([fields([0x04034b50], ...common), name, png]));
      progress(i + 1, plan.count);
    }
    const start = offset;
    await push(new Blob(central));
    await push(new Blob([fields([0x06054b50], 0, 0, plan.count, plan.count, [offset - start], [start], 0)]));
    return { blob: stream ? null : new Blob(parts, { type: "application/zip" }), codec: "PNG" };
  }

  function movieFrames(log:Log, base:HTMLCanvasElement|null, plan:Plan, zh:boolean, annotated:boolean, even = true) {
    const { width, height, paper } = log.header;
    const canvas = document.createElement("canvas");
    const w = annotated ? Math.max(640, width) : width;
    const scale = Math.max(1, w / 840),
      strip = annotated ? Math.ceil(116 * scale) : 0;
    canvas.width = w + (even ? w % 2 : 0);
    canvas.height = height + strip + (even ? (height + strip) % 2 : 0);
    const ctx = canvas.getContext("2d", { alpha: false })!;
    const ink = document.createElement("canvas");
    ink.width = width;
    ink.height = height;
    const layer = ink.getContext("2d")!;
    const paint = AtelierReplay.renderer(log, base);
    const notes = AtelierReplay.captions(log.header, zh);
    const work = AtelierReplay.workFor(log.header);
    let previous:Moment|null = null;
    function render(i:number) {
      const m = plan.at(i);
      // A held pose has no changing timestamp on the strip. Keep encoding
      // its frames, but don't paint the identical pixels for every tick.
      if (previous?.index === m.index && previous.elapsed === m.elapsed && previous.visible === m.visible)
        return canvas;
      previous = m;
      paint(layer, m);
      ctx.fillStyle = paper;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(ink, Math.floor((w - width) / 2), 0);
      if (annotated) {
        const s = m.stroke,
          { a, b, ratio } = s.pigment;
        const [name, lesson] = notes[m.stage];
        let origin = zh ? "推演習作" : "Simulated study";
        if (log.header.track === "studio") origin = zh ? "手繪紀錄" : "Recorded marks";
        else if (m.stage === 5) origin += zh ? " + 手繪" : " + pen";
        else if (work) origin += " · " + work.artist;
        ctx.save();
        ctx.translate(0, height);
        ctx.scale(scale, scale);
        const right = w / scale - 20;
        ctx.fillStyle = "#FAF8F2";
        ctx.fillRect(0, 0, w / scale, strip / scale + 1);
        ctx.fillStyle = "#983C2A";
        ctx.font = "600 16px system-ui, sans-serif";
        ctx.fillText(`${origin}  ·  ${name}  ·  ${m.index + 1} / ${log.strokes.length}`, 20, 30, right - 200);
        ctx.fillStyle = "#183739";
        ctx.font = "15px system-ui, sans-serif";
        let line = "",
          y = 56;
        for (const part of zh ? Array.from(lesson) : lesson.split(" ").map((word) => word + " ")) {
          if (ctx.measureText(line + part).width > right - 20) {
            ctx.fillText(line, 20, y);
            line = "";
            y += 21;
          }
          line += part;
        }
        ctx.fillText(line, 20, y, right - 20);
        ctx.font = "13px monospace";
        ctx.textAlign = "right";
        const mix = AtelierReplay.palette(s);
        ctx.fillText(a === b ? mix : `${(1000 - ratio) / 10}:${ratio / 10} ${mix}`, right - 94, 29);
        const chips = a === b ? [mix] : [a, b, mix];
        chips.forEach((color, k) => {
          ctx.fillStyle = color;
          ctx.fillRect(right - 82 + k * 28, 14, chips.length === 1 ? 82 : 26, 19);
        });
        ctx.restore();
      }
      return canvas;
    }
    return { render, canvas };
  }

  function mount({ page, base, zh, pause, settings }:Controls) {
    const t = (a:string, b:string) => (zh ? a : b);
    const details = document.createElement("details");
    details.className = "ar-export";
    page.append(details);
    function add<T extends keyof HTMLElementTagNameMap>(tag:T,parent:HTMLElement,text="") {
      const e = document.createElement(tag);
      e.textContent = text;
      parent.append(e);
      return e;
    }
    add("summary", details, t("匯出離線縮時", "Export a local time-lapse"));
    const controls = add("div", details);
    const select = (title:string,values:[number|string,number|string][]) => {
      const label = add("label", controls, title);
      const picker = add("select", label);
      for (const [v, text] of values) add("option", picker, String(text)).value = String(v);
      return picker;
    };
    const format = select(t("格式", "Format"), [
      ["mp4", "MP4"],
      ["webm", "WebM"],
      ["zip", "PNG · ZIP"],
    ]);
    const style = select(t("內容", "Include"), [
      [0, t("純畫布", "Canvas")],
      [1, t("註解與調色盤", "Notes and palette")],
    ]);
    const every = select(t("取樣", "Timing"), [
      [0, t("照回放時間", "As played")],
      [1, t("每一筆", "Every stroke")],
      [2, t("每兩筆", "Every 2 strokes")],
      [5, t("每五筆", "Every 5 strokes")],
      [10, t("每十筆", "Every 10 strokes")],
    ]);
    const fps = select(
      t("每秒幀數", "FPS"),
      [8, 12, 24, 30, 60].map((n) => [n, n]),
    );
    // PNG sequences retain the original economical record-by-record plan.
    // Keep the two choices separate when switching between formats.
    const timings = { movie: ["0", "30"], zip: ["1", "12"] };
    let timing:keyof typeof timings = "movie";
    function switchFormat() {
      const next = format.value === "zip" ? "zip" : "movie";
      if (next !== timing) timings[timing] = [every.value, fps.value];
      else return;
      timing = next;
      [every.value, fps.value] = timings[timing];
    }
    [every.value, fps.value] = timings.movie;
    format.onchange = switchFormat;
    const native = !!(globalThis.VideoEncoder && globalThis.VideoFrame);
    if (!native) {
      format.value = "zip";
      switchFormat();
      format.options[0].disabled = format.options[1].disabled = true;
      add(
        "small",
        details,
        t(
          "此瀏覽器沒有本機影片編碼器，可下載無損 PNG 序列。",
          "No local video encoder. Save a ZIP of lossless PNGs here.",
        ),
      );
    }
    add(
      "small",
      details,
      (base ? t("影片與影格含目前畫稿和手繪。", "Frames include this draft and your pen layer. ") : "") +
        t(
          "照回放時間可看見行筆。逐筆取樣會保留原始紀錄的收筆和停頓。全程在本機，無聲音。",
          "As played follows the moving stroke. Stepping keeps original record ends and pauses. Silent, on device.",
        ),
    );
    const actions = add("div", details);
    const estimate = add("small", actions);
    estimate.setAttribute("aria-live", "polite");
    const streamLabel = add("label", actions);
    const stream = add("input", streamLabel);
    stream.type = "checkbox";
    streamLabel.append(t("直接寫入本機檔案", "Stream to a local file"));
    streamLabel.hidden = !host.showSaveFilePicker;
    const go = add("button", actions, t("開始匯出", "Export"));
    const cancel = add("button", actions, t("取消", "Cancel"));
    cancel.hidden = true;
    cancel.type = go.type = "button";
    const status = add("span", actions);
    status.setAttribute("role", "status");
    let job:AbortController|null = null;
    function snapshot() {
      const step = Number(every.value);
      const { clock, log, speed } = settings(step !== 0);
      return { log, plan: schedule(clock, { fps: Number(fps.value), every: step, speed }) };
    }
    function preview() {
      if (!details.open || job) return;
      try {
        const { log, plan } = snapshot();
        const mode =
          log.header.track === "studio"
            ? t("手繪紀錄", "Hand layer")
            : log.source
              ? t("自然運筆", "Brush motion")
              : t("逐筆紀錄", "Individual records");
        estimate.textContent = [
          mode,
          plan.count + " " + t("幀", "frames"),
          (plan.count / plan.fps).toFixed(2) + " s",
        ].join(" · ");
      } catch {
        estimate.textContent = t(
          "超過 18,000 幀，請提高速度或減少取樣。",
          "Over 18,000 frames. Raise the speed or sample less often.",
        );
      }
    }
    details.ontoggle = preview;
    page.addEventListener("change", preview);
    cancel.onclick = () => job?.abort();
    function busy(active:boolean) {
      for (const el of [format, style, every, fps, stream, go]) el.disabled = active;
      cancel.hidden = !active;
    }
    go.onclick = async () => {
      if (job) return;
      pause();
      job = new AbortController();
      const { signal } = job;
      const ext = format.value;
      const name = "atelier-replay." + ext;
      let file = null;
      busy(true);
      status.textContent = t("準備影格…", "Preparing frames…");
      try {
        const { log, plan } = snapshot();
        if (!streamLabel.hidden && stream.checked) {
          const handle = await host.showSaveFilePicker!({ suggestedName: name });
          checkAbort(signal);
          file = await handle.createWritable();
        }
        checkAbort(signal);
        const jobData = {
          plan,
          format: ext,
          stream: file,
          signal,
          ...movieFrames(log, base, plan, zh, style.value === "1", ext !== "zip"),
          progress: (n:number, total:number) => {
            if (n === 1 || n === total || n % 8 === 0) status.textContent = `${n} / ${total}`;
          },
        };
        const { blob, codec } = ext === "zip" ? await pngZip(jobData) : await video(jobData);
        checkAbort(signal);
        if (file) await file.close();
        else AtelierReplay.download(blob!, name);
        status.textContent = t("已匯出", "Exported") + ` · ${codec} · ${plan.count} ${t("幀", "frames")}`;
      } catch (e) {
        if (file) await file.abort().catch(() => {});
        if (signal.aborted || (e instanceof Error && e.name === "AbortError")) status.textContent = t("已取消", "Cancelled");
        else if (e instanceof RangeError)
          status.textContent = t(
            "超過本機上限。可調大步進、縮短停頓或使用 CLI。",
            "Limit reached. Use larger steps, shorter pauses or the CLI.",
          );
        else if (ext !== "zip") {
          format.value = "zip";
          switchFormat();
          status.textContent = t(
            "此格式無法匯出。可改選 WebM，或再按匯出下載 PNG 序列。",
            "Format unavailable. Try WebM or export again for a PNG sequence.",
          );
        } else
          status.textContent = t(
            "匯出未完成。可儲存筆跡，改用 CLI 輸出影格。",
            "Could not export. Save the log and use the CLI.",
          );
      } finally {
        busy(false);
        job = null;
        preview();
      }
    };
    return () => {
      page.removeEventListener("change", preview);
      job?.abort();
    };
  }
  return { mount, movieFrames, schedule, encodeFrames, profile, video, pngZip, crc32, fields };
}
