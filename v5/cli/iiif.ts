/** Offline IIIF Presentation 3 export. Only supplied, co-registered source layers are copied. */
import {
  closeSync, constants, fstatSync, lstatSync, mkdtempSync, openSync, readFileSync, renameSync,
  rmSync, writeFileSync,
} from "node:fs";
import { randomBytes } from "node:crypto";
import { dirname, join } from "node:path";
import chronicle from "../core/chronicle.js";

const layers = [
  ["visible", "可見光", "Visible"],
  ["irr", "紅外線反射影像", "Infrared reflectography"],
  ["ma-xrf", "巨觀 X 射線螢光影像", "Macro X-ray fluorescence"],
] as const;
const maxBytes = 128 * 1024 * 1024;
const help = `Create a new local IIIF Presentation 3.0 folder. No upload.

  export_iiif.mjs DIRECTORY --base URL [options]
  --base URL                         HTTPS identifier prefix, or loopback HTTP
  --title TEXT                       Plain title (default Atelier)
  --visible PATH                     Visible PNG or JPEG
  --irr PATH                         Aligned infrared reflectography image
  --ma-xrf PATH                      Aligned macro X-ray fluorescence image
  --include-hand PATH                Explicitly export hand coordinates from this v1 log
  --video PATH WIDTH HEIGHT SECONDS  Local MP4 or WebM
  --segment START END LABEL          Time annotation (repeatable)`;

function check(condition: unknown, name: string): asserts condition {
  if (!condition) throw new Error("Invalid IIIF " + name);
}

function parseOptions(args: string[]) {
  let directory: string | undefined;
  const paths = new Map<string, string>();
  const segments: [string, string, string][] = [];
  let video: [string, string, string, string] | undefined;
  for (let i = 0; i < args.length; ++i) {
    const arg = args[i];
    if (!arg.startsWith("-")) {
      check(directory === undefined, "output directory");
      directory = arg;
      continue;
    }
    const [flag, inline] = arg.split(/=(.*)/s, 2);
    const take = () => {
      const value = args[++i];
      check(value !== undefined && !value.startsWith("--"), flag);
      return value;
    };
    switch (flag) {
      case "--video":
        check(inline === undefined, flag);
        video = [take(), take(), take(), take()];
        break;
      case "--segment":
        check(inline === undefined, flag);
        segments.push([take(), take(), take()]);
        break;
      case "--base": case "--title": case "--include-hand":
      case "--visible": case "--irr": case "--ma-xrf":
        paths.set(flag.slice(2), inline ?? take());
        break;
      default:
        throw new Error(`Unknown argument ${flag}`);
    }
  }
  check(directory, "output directory");
  const base = paths.get("base") ?? "";
  // Check the original path before URL normalization can collapse dot segments.
  const match = /^(https?):\/\/([A-Za-z0-9.-]+)(?::([0-9]+))?((?:\/[A-Za-z0-9_.~-]+)*\/?)$/.exec(base);
  check(base.length <= 1024 && match &&
    (match[1] === "https" || ["localhost", "127.0.0.1"].includes(match[2].toLowerCase())) &&
    (!match[3] || (Number(match[3]) > 0 && Number(match[3]) <= 65535)) &&
    !match[4].split("/").some(part => part === "." || part === ".."), "base URL");
  return { directory, paths, segments, video, base: base.replace(/\/$/, "") };
}

function read(path: string, limit = maxBytes) {
  const fd = openSync(path, constants.O_RDONLY | constants.O_NONBLOCK);
  try {
    const stat = fstatSync(fd);
    check(stat.isFile() && stat.size > 0 && stat.size <= limit, "local media, up to 128 MiB per file");
    const data = readFileSync(fd);
    check(data.length === stat.size, "media changed while reading");
    return data;
  } finally {
    closeSync(fd);
  }
}

// Inspect dimensions only. No decoding, color conversion, orientation change or resampling.
function imageInfo(data: Buffer) {
  if (data.length >= 33 && data.subarray(0, 16).equals(Buffer.from("89504e470d0a1a0a0000000d49484452", "hex"))) {
    const width = data.readUInt32BE(16), height = data.readUInt32BE(20);
    check(width && width <= 65535 && height && height <= 65535 && data.subarray(-12).includes("IEND"), "PNG");
    return { ext: "png", format: "image/png", width, height };
  }
  if (data.subarray(0, 3).equals(Buffer.from([255, 216, 255]))) {
    let i = 2;
    while (i + 8 < data.length && data[i] === 255) {
      while (data[i] === 255) ++i;
      check(i + 8 <= data.length, "JPEG marker");
      const tag = data[i], size = data.readUInt16BE(i + 1);
      check(size >= 2 && i + size + 1 <= data.length, "JPEG segment");
      if ([192, 193, 194].includes(tag) && size >= 8) {
        const height = data.readUInt16BE(i + 4), width = data.readUInt16BE(i + 6);
        check(width && height, "JPEG dimensions");
        return { ext: "jpg", format: "image/jpeg", width, height };
      }
      if (tag === 0xda || tag === 0xd9) break;
      i += size + 1;
    }
  }
  throw new Error("Use oriented, co-registered PNG or JPEG files");
}

const decimal = (value: number) => Number.isInteger(value) ? value.toFixed(1) : String(value);
const decimalMarker = `__ATELIER_IIIF_DECIMAL_${randomBytes(16).toString("hex")}_`;
class DecimalFallback {
  constructor(private readonly value: number) {}
  toJSON() { return `${decimalMarker}${decimal(this.value)}__`; }
}

async function marksSVG(path: string, w: number, h: number) {
  const data = read(path, chronicle.MAX_BYTES);
  const { header, strokes } = await chronicle.deserialize(data.toString("latin1"));
  check(header.width === w && header.height === h, "hand layer dimensions");
  const parts = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">`,
    '<g id="your-marks" fill="none" stroke-linecap="round" stroke-linejoin="round">',
  ];
  for (const stroke of strokes) {
    if (stroke.origin !== "human_marks") continue;
    const radius = stroke.radius_100 / 100, ink = stroke.pigment.a;
    const points = stroke.samples.map(([x, y]) => `${x},${y}`);
    const [x, y] = stroke.samples[0];
    if (header.track === "studio" || points.every(point => point === points[0])) {
      parts.push(`<circle cx="${x}" cy="${y}" r="${decimal(radius)}" fill="${ink}"/>`);
    }
    if (points.length > 1) {
      parts.push(`<polyline points="${points.join(" ")}" stroke="${ink}" stroke-width="${decimal(2 * radius)}"/>`);
    }
  }
  check(parts.length > 2, "no recorded human marks");
  return Buffer.from(parts.join("\n") + "\n</g>\n</svg>\n", "ascii");
}

const label = (zh: string, en: string) => ({ "zh-Hant": [zh], en: [en] });
function plainText(value: string) {
  check(value.trim() && [...value.trim()].length <= 250 && !/[<>\x00-\x1f]/.test(value), "plain text");
  return value.trim();
}
function seconds(value: string) {
  const n = Number(value);
  check(/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(value.trim()) && Number.isFinite(n) &&
    n >= 0 && n <= 86400 && Number(n.toFixed(6)) === n, "seconds");
  return n;
}

async function build({ paths, segments, video, base }: ReturnType<typeof parseOptions>) {
  const files = new Map<string, Buffer>();
  const items: object[] = [];
  const manifest = {
    "@context": "http://iiif.io/api/presentation/3/context.json",
    id: base + "/manifest.json", type: "Manifest",
    label: { none: [plainText(paths.get("title") ?? "Atelier")] }, items,
  };
  function canvas(key: string, caption: ReturnType<typeof label>, width: number, height: number, body: object) {
    const id = base + "/canvas/" + key;
    const paint = { id: id + "/paint", type: "Annotation", motivation: "painting", body, target: id };
    return {
      id, type: "Canvas", width, height, label: caption,
      items: [{ id: id + "/page", type: "AnnotationPage", items: [paint] }],
    };
  }
  if (["visible", "irr", "ma-xrf", "include-hand"].some(key => paths.has(key))) {
    check(paths.has("visible"), "missing visible layer");
    const choices = [];
    let width = 0, height = 0;
    for (const [key, tw, en] of layers) {
      const path = paths.get(key);
      if (path === undefined) continue;
      const data = read(path);
      const info = imageInfo(data);
      check(!width || (width === info.width && height === info.height), "unaligned layers");
      ({ width, height } = info);
      const name = key + "." + info.ext;
      files.set(name, data);
      choices.push({ id: base + "/" + name, type: "Image", format: info.format, width, height, label: label(tw, en) });
    }
    const hand = paths.get("include-hand");
    if (hand !== undefined) {
      files.set("marks.svg", await marksSVG(hand, width, height));
      choices.push({ id: base + "/marks.svg", type: "Image", format: "image/svg+xml",
        width, height, label: label("手繪層", "Hand marks only") });
    }
    const body = choices.length > 1 ? { type: "Choice", items: choices } : choices[0];
    items.push(canvas("sheet", label("畫面", "Sheet"), width, height, body));
  }
  check(video || !segments.length, "time fragments require a film");
  if (video) {
    const [path, w, h, length] = video;
    const duration = seconds(length), width = Number(w), height = Number(h);
    check(duration && [w, h].every(v => /^\+?\d+$/.test(v.trim()) && Number(v) > 0 && Number(v) <= 16384),
      "video dimensions or duration");
    const data = read(path);
    const ext = data.subarray(0, 4).equals(Buffer.from([26, 69, 223, 163])) ? "webm"
      : data.subarray(4, 8).toString("latin1") === "ftyp" ? "mp4" : null;
    check(ext, "MP4 or WebM");
    files.set("film." + ext, data);
    const film = canvas("film", label("作畫歷程", "Process"), width, height, {
      id: base + "/film." + ext, type: "Video", format: "video/" + ext, duration, width, height,
    });
    if (!segments.length) segments.push(["0", length, "Atelier"]);
    const notes = segments.map(([start, end, caption], i) => {
      const lo = seconds(start), hi = seconds(end);
      check(lo < hi && hi <= duration, "time range");
      return {
        id: `${base}/annotation/segment-${i + 1}`, type: "Annotation", motivation: "commenting",
        body: { type: "TextualBody", format: "text/plain", value: plainText(caption) },
        target: `${film.id}#t=${lo},${hi}`,
      };
    });
    items.push({ ...film, duration, annotations: [{ id: film.id + "/notes", type: "AnnotationPage", items: notes }] });
  }
  check(items.length, "no supplied image or film");
  const rawJSON = (JSON as JSON & { rawJSON?: (token: string) => unknown }).rawJSON;
  const json = JSON.stringify(manifest, (key, value) => {
    if (key !== "duration" || !Number.isInteger(value)) return value;
    return rawJSON ? rawJSON(decimal(value)) : new DecimalFallback(value);
  }, 2);
  const output = rawJSON
    ? json
    : json.replace(new RegExp('"' + decimalMarker + '(-?\\d+\\.\\d)__"', "g"), "$1");
  files.set("manifest.json", Buffer.from(output + "\n"));
  return files;
}

export async function main(args: string[]): Promise<number> {
  if (args.includes("-h") || args.includes("--help")) {
    console.log(help);
    return 0;
  }
  const options = parseOptions(args);
  const { directory } = options;
  const checkDestination = () => check(!lstatSync(directory, { throwIfNoEntry: false }), "destination already exists");
  checkDestination();
  const files = await build(options);
  const temp = mkdtempSync(join(dirname(directory), ".atelier-iiif-"));
  try {
    for (const [name, data] of files) writeFileSync(join(temp, name), data, { flag: "wx" });
    checkDestination();
    renameSync(temp, directory);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
  console.log(`OK  ${files.size} local files. Media and metadata copied as supplied. No upload.`);
  return 0;
}
