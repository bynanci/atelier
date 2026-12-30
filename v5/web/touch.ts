// Human marks bypass this simulated seven-hair footprint.
import brush from './brush.js'
import type {Gesture} from './gesture.js'
declare const AtelierMaterialData:{touches:Record<string,number[][][]>}
const {touches}=AtelierMaterialData
type Point = {x:number,y:number,back:number,curl:number,distance:number,pressure:number,time:number}
type Options = {material?:{preset:string}|null,edition:number,colour:string,rand:(a:number,b:number)=>number,
  pressure:number,record?:{capture?:unknown[]|null,index:number,limit:number}|null}
type Touch = {groupSize?:number,strokes:number,gestures:Gesture[],dry?:boolean,layoutSlots?:number,x?:number|null,y?:number|null}
type Contact = {template:number[][],g?:Gesture,length:number,thickness:number,dry?:boolean,timing?:boolean}
const width = 640, height = 128, insetX = 16, insetY = 112;
const W = width + 2 * insetX, H = height + insetY + 40;
const unit = (x:number) => Math.max(0, Math.min(1, x));
const bell = (x:number) => Math.exp(-x * x);
function contact(g:Gesture, u:number):number {
  if (g.weight === "light-heavy" || g.weight === "heavy-light") {
    // Load/unload the same hairs over the body of one mark. Keep both
    // endpoints on the original landing and lift envelopes.
    const t = unit((u - 0.16) / 0.6), ease = t * t * (3 - 2 * t);
    const pressure = g.weight === "light-heavy" ? ease : 1 - ease;
    return contact({ weight: "light" }, u) * (1 - pressure) + contact({ weight: "heavy" }, u) * pressure;
  }
  const landing = g.weight === "heavy" ? 0.88 : g.weight === "light" ? 0.23 : 0.53;
  const open = 1 - (1 - landing) * bell((u - 0.05) / 0.12);
  const release = 1 - 0.82 * unit((u - 0.74) / 0.24) ** 2;
  const body = 0.88 + 0.21 * bell((u - 0.35) / 0.12) - 0.13 * bell((u - 0.58) / 0.065);
  return open * release * body * (g.weight === "light" ? 0.57 : g.weight === "heavy" ? 1.39 : 1);
}
function path(template:number[][],g:Gesture,length:number,thickness:number) {
  const n = template[0].length / 3;
  // On dry supports several leading and trailing samples never mark
  // the paper. Bend the loaded part of the path, keeping every dry gap.
  let first = n, last = 0;
  const threshold = g.dry ? 110 : 1;
  for (const line of template) {
    for (let j = 1; j < n; j++) {
      if (line[3*j-1] < threshold || line[3*j+2] < threshold) continue;
      first = Math.min(first, j-1);
      last = Math.max(last, j);
    }
  }
  const centre:Point[] = [];
  for (let j = 0; j < n; j++) {
    const at = (k:number) => template.reduce((a, line) => a + line[3 * j + k], 0) / template.length;
    const u = j / (n - 1);
    const travel = unit((j - first) / Math.max(1, last - first));
    const turn = unit((travel - 0.70) / 0.30);
    const back = (g.reverse ? 140 * unit(1 - travel / 0.21) ** 2 : 0)
      - (g.end === "hook" ? 192 * turn ** 2.4 : g.end === "flick" ? 54 * turn ** 2 : 0);
    const curl = g.end === "hook" ? -52 * Math.sin(Math.PI * turn) ** 2 - 26 * turn ** 2
      : g.end === "flick" ? -108 * turn ** 1.8 : 0;
    const x = at(0) + back + insetX, y = at(1) + curl + insetY;
    const prev = centre.at(-1);
    const distance = prev ? prev.distance + Math.hypot((x - prev.x) * length / width, (y - prev.y) * thickness / height) : 0;
    centre.push({ x, y, back, curl, distance, pressure: contact(g, u), time:0 });
  }
  const lines = template.map(line => centre.flatMap(({ back, y, curl, pressure }, j) => {
    const a = line[3 * j + 2];
    const ink = !a || (g.dry && a < 110) ? 0 : Math.min(255, Math.max(1, Math.round(a * pressure)));
    return [Math.round(line[3 * j] + back + insetX),
      Math.round(y + (line[3 * j + 1] + curl + insetY - y) * (0.34 + 0.66 * pressure)), ink];
  }));
  return { centre, lines };
}

function score({ template, g = {}, length, thickness, dry = false, timing = true }:Contact) {
  const { centre, lines } = path(template, g, length, thickness);
  const radius = (dry || g.dry ? 4.5 : 8) * (g.weight === "light" ? 0.75 : g.weight === "heavy" ? 1.2 : 1);
  const cutoff = centre.at(-1)!.distance * (g.end === "half" ? 0.5 : g.end === "open" ? 0.7 : 1);
  const mask = new Uint8Array(W * H);
  const when = timing ? new Float32Array(W * H).fill(Infinity) : null;
  let first = Infinity, last = 0;
  let time = 0;
  // Slow into the loaded shoulder and lift. Allocate time by arc length,
  // so an unevenly sampled template cannot masquerade as a hesitation.
  for (let i = 0; i < centre.length; i++) {
    const c = centre[i];
    const u = c.distance / centre.at(-1)!.distance;
    const step = i ? c.distance - centre[i - 1].distance : 0;
    const drag = 1 + 1.7 * bell((u - 0.07) / 0.08) + 0.8 * bell((u - 0.37) / 0.07)
      + 1.6 * bell((u - 0.86) / 0.09) + (g.hold ? 1.7 * bell((u - 0.48) / 0.04) : 0);
    time += step * (1.6 + c.pressure * 0.36) * drag;
    c.time = time;
  }
  const speed = g.pace === "slow" ? 1.67 : g.pace === "fast" ? 0.56 : 1;
  brush.maxInkMask(lines, W, H, radius, (k, value, i, u, edge) => {
    const a = centre[i - 1], b = centre[i];
    if (a.distance + (b.distance - a.distance) * u > cutoff) return;
    mask[k] = Math.max(mask[k], value);
    if (!when) return;
    const t = (a.time + (b.time - a.time) * u) * speed + 21 * unit(edge / radius) ** 2;
    when[k] = Math.min(when[k], t);
    first = Math.min(first, t);
    last = Math.max(last, t);
  });
  if (!when) return { mask };
  if (!Number.isFinite(first)) first = 0;
  // A hold has a real plateau, independent of paint spread. Start at
  // first contact, omit the non-marking approach and dry tail.
  const span = Math.ceil(last - first) + 46;
  for (let k = 0; k < when.length; k++) when[k] -= first;
  const hold = g.hold ? 350 : 0, pivot = Math.round(span * 0.48);
  return { mask, when, duration: span + hold, pivot, hold, g, cutoff, centre };
}

function paint(ctx:CanvasRenderingContext2D, mark:Touch, options:Options) {
  const { material, edition, colour, rand, pressure, record } = options;
  const length = (mark.groupSize??1) > 1 ? 380 : 618;
  const variants = touches[material?.preset ?? "raw_xuan_ink"];
  for (let j = 0; j < mark.strokes; j++) {
    const g = mark.gestures[j];
    const direction = g.direction ?? (g.end === "flick" ? "right" : "down");
    const horizontal = ["left", "right"].includes(direction);
    const d = (j - ((mark.layoutSlots ?? mark.strokes) - 1) / 2) * length * 0.34 + rand(-12, 12);
    const x = (mark.x ?? 500) + (horizontal ? 0 : d), y = (mark.y ?? 526) + (horizontal ? d : 0);
    const angle = ({ down: Math.PI/2, left: Math.PI, right: 0, up: -Math.PI / 2 }[direction] ?? Math.PI / 2)
      + rand(-0.063, 0.063);
    const nib = g.width === "fine" ? 7 : g.width === "broad" || mark.dry ? 41 : 23;
    const thickness = nib * pressure * 2.9 * (g.weight === "light" ? 0.69 : g.weight === "heavy" ? 1.29 : 1);
    const template = variants[(j + edition) % variants.length];
    const pass = score({ template, g, length, thickness, dry: mark.dry, timing: !!record?.capture });
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.scale(length / width, thickness / height);
    ctx.translate(-W / 2, -height / 2 - insetY);
    if (record?.capture) record.capture.push({ ...pass, inverse: ctx.getTransform().inverse() });
    if (!record || record.index++ < record.limit) ctx.drawImage(brush.layer(pass.mask, colour, W, H), 0, 0);
    ctx.restore();
  }
}
const elapsed = (pass:{hold:number,pivot:number},ms:number) => ms - Math.max(0, Math.min(pass.hold, ms - pass.pivot));
export default {W,H,width,height,paint,score,elapsed,contact}
