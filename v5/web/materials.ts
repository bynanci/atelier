// Pretreated sizing, tool pressure and grain for the nine physical supports.
interface Physical {
 tooth_pattern:string, edge_softness_ratio:number, impasto_height:number, drying_rate?:number,
 seepage_rate?:number, absorbency:number, capillary_bleed:number, pigment_granulation:number,
 feibai_threshold:number,tooth_scale:number,fiber_anisotropy:number,bare_ground_target:number,
 binder_specular:number,charcoal_bloom?:number,edge_roughness?:number,entry_taper?:number,
 exit_taper?:number,corner_overshoot?:number,layer_glaze?:number
}
type Surface = {zh:string[],en:string[]}
interface Artwork {id:string,emotion_group:string,physical_medium?:{medium_preset?:string}}
interface MaterialData {cues:Record<string,string>,physical:Record<string,Physical>,works:Record<string,Surface>,presets:Record<string,Surface>}
declare const AtelierMaterialData:MaterialData
const data = AtelierMaterialData
const cues = new Map(
  Object.entries(data.cues).flatMap(([name, words]) => words.split("|").map((w) => [w, name])),
);
const matcher = new RegExp(
  [...cues.keys()]
    .sort((a, b) => b.length - a.length)
    .map((w) => (/^[a-z]/.test(w) ? "(?<![a-z])" + w + "(?![a-z])" : w))
    .join("|"),
  "g",
);
const denied =
  /(?:不要|不用|別|不想|不是|拒絕|沒有|避免)(?:再)?(?:用|使用|畫|做成|以)?\s*$|\b(?:no|not|without|avoid|never|don't|do not)(?: want| use| using| in| a| an| any| the)*\s+$/;
const conjunction = /^\s*(?:或是|或者|和|跟|與|或|及|、|(?:or|and|nor)(?: an?)?)\s*$/;
// The order here is shared with the support patterns in paint.js and paper.js.
const patterns = [
  "",
  "mulberry_fiber",
  "silk_weave",
  "silver_leaf_grid",
  "woodgrain_kozo",
  "lime_plaster",
  "linen_weave",
  "chalk_linen",
  "laid_paper",
  "plaster_relief",
];
const grounds = [
  "#f1e9d7",
  "#efe6d2",
  "#f4ebd9",
  "#cccac3",
  "#f2e6cb",
  "#e7d9c3",
  "#dac6ac",
  "#e2dcd1",
  "#ede6d9",
  "#e6ddc9",
];

function profile(preset:string|undefined, workId:string|null = null) {
  if(!preset)return null
  const p = data.physical[preset];
  if (!p) return null;
  const pattern = patterns.indexOf(p.tooth_pattern);
  // These are artistic adjustments for distinct handling within the same preset.
  // The two silk-family works deliberately head in opposite directions.
  const grainScale =
    ({
      "ma-yuan-angler-1195": 0.48,
      "hishida-shunso-fallen-leaves-1909": 0.32,
      "fan-kuan-travelers-1000": 1.52,
      "georges-de-la-tour-penitent-magdalen-1640": 0.54,
      "whistler-nocturne-battersea-1872": 0.53,
    } as Record<string,number>)[workId??""] ?? 1;
  const surface = data.works[workId??""] || data.presets[preset];
  const softness = p.edge_softness_ratio;
  const relief = p.impasto_height * grainScale;
  const drying = p.drying_rate ?? 0.5;
  const seepage = p.seepage_rate ?? p.absorbency;
  const bleed = p.capillary_bleed * (0.45 + seepage * 0.65) * (1.18 - 0.35 * drying);
  return {
    preset,
    workId,
    surface,
    ground: grounds[pattern],
    pattern,
    // Each vec4 has identical ordering in Canvas, WGSL and GLSL.
    flow: [bleed, (0.25 + p.pigment_granulation) * grainScale, p.feibai_threshold * grainScale, softness],
    support: [p.tooth_scale, p.fiber_anisotropy, relief, pattern],
    pressure: 0.72 + 0.52 * p.feibai_threshold + relief * 0.33,
    tooth: grainScale * (0.25 + p.feibai_threshold),
    wash: (1 - p.bare_ground_target) * 1.35 * grainScale,
    glint: p.binder_specular * grainScale,
    drying,
    seepage,
    smudge: (p.charcoal_bloom ?? 0.25) * grainScale,
    roughness: (p.edge_roughness ?? 0.55) * grainScale,
    taper: [p.entry_taper ?? 0.14, p.exit_taper ?? 0.16],
    overshoot: p.corner_overshoot ?? 0.02,
    glaze: p.layer_glaze ?? 0.5,
  };
}
function* mentions(text:string) {
  let end = 0;
  let excluded = false;
  for (const match of text.matchAll(matcher)) {
    const between = text.slice(end, match.index);
    const denial = between.slice(-40).match(denied);
    const joined = end > 0 && conjunction.test(between);
    excluded = !!denial || (excluded && joined);
    const start = joined ? end : match.index - (denial?.[0].length ?? 0);
    end = match.index + match[0].length;
    yield { name: cues.get(match[0])!, start, end, excluded };
  }
}
function read(text:string, work?:Artwork|null) {
  let mentioned = false;
  let choices:string[] = [];
  for (const { name, excluded } of mentions(text)) {
    mentioned = true;
    if (excluded) choices = choices.filter((c) => c !== name);
    else choices.push(name);
  }
  if (!mentioned) return work ? profile(work.physical_medium?.medium_preset, work.id) : null;
  return profile(choices.at(-1));
}
// A separate medium instruction must not add a square, tree, silver pigment
// or gesture of its own. Retain the unmodified original and the replay text.
function subject(text:string) {
  // Remove "no" only when it negates the medium itself. In "no moon in
  // a woodcut" and "use a woodcut without a moon" it belongs to the scene.
  let clean = "",
    cursor = 0;
  for (const { start, end } of mentions(text)) {
    clean += text.slice(cursor, start);
    cursor = end;
  }
  if (!cursor) return text;
  return (clean + text.slice(cursor))
    .replace(
      /^(?:(?:請|幫我|想|改|來|就|要|換成|用|畫|成|的|吧|做成)|\s|\b(?:please|use|in|with|paint|draw|as|the|a|an|on|using|instead|it)\b)+/,
      "",
    )
    .trim();
}
function note(material:{surface:Surface}, lang:"zh"|"en") {
  const layers = material.surface[lang];
  return lang === "zh" ? layers.join("。") + "。" : layers.join(". ") + ".";
}
export default {read, profile, subject, note}
