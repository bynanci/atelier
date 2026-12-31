// Developer-only colour comparison. No third-party code enters a shipped bundle.
// Sharma, Wu & Dalal (2005), doi:10.1002/col.20070, eqs. 1–22, kL=kC=kH=1.
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { resolve } from 'node:path'

const rad = Math.PI / 180
const ratio = c => Math.sqrt(c ** 7 / (c ** 7 + 25 ** 7))
export function ciede2000([l1,a1,b1], [l2,a2,b2]) {
  const c = (Math.hypot(a1,b1) + Math.hypot(a2,b2)) / 2
  const adjust = 1 + 0.5 * (1 - ratio(c))
  const x1 = a1*adjust, x2 = a2*adjust
  const c1 = Math.hypot(x1,b1), c2 = Math.hypot(x2,b2)
  const angle = (x,y) => (Math.atan2(y,x) / rad + 360) % 360
  const h1 = angle(x1,b1), h2 = angle(x2,b2)
  const achromatic = !c1 || !c2
  const dh = h2 - h1
  const crosses = Math.abs(dh) > 180 + 1e-12
  const deltaH = achromatic ? 0 : crosses ? dh - 360 * Math.sign(dh) : dh
  const h = achromatic ? h1 + h2 : (h1 + h2 + (crosses ? h1 + h2 < 360 ? 360 : -360 : 0)) / 2
  const meanL = (l1+l2)/2, meanC = (c1+c2)/2
  const cos = theta => Math.cos(theta * rad)
  const t = 1 - 0.17*cos(h-30) + 0.24*cos(2*h) + 0.32*cos(3*h+6) - 0.20*cos(4*h-63)
  const rotation = 30 * Math.exp(-(((h-275)/25) ** 2))
  const rt = -2 * ratio(meanC) * Math.sin(2*rotation*rad)
  const d = (meanL - 50) ** 2
  const L = (l2-l1) / (1 + 0.015*d/Math.sqrt(20+d))
  const C = (c2-c1) / (1 + 0.045*meanC)
  const H = 2 * Math.sqrt(c1*c2) * Math.sin(deltaH/2*rad) / (1 + 0.015*meanC*t)
  return Math.sqrt(L*L + C*C + H*H + rt*C*H)
}

// D65 sRGB -> D65 CIELAB. All three methods use exactly the same white.
export function lab(rgb) {
  const [r,g,b] = [16,8,0].map(shift => {
    const c = (rgb >> shift & 255) / 255
    return c <= .04045 ? c / 12.92 : ((c+.055)/1.055) ** 2.4
  })
  const f = v => v > 216/24389 ? Math.cbrt(v) : (24389/27*v+16)/116
  const x=f((.4124564*r+.3575761*g+.1804375*b)/.95047)
  const y=f(.2126729*r+.7151522*g+.072175*b)
  const z=f((.0193339*r+.1191920*g+.9503041*b)/1.08883)
  return [116*y-16,500*(x-y),200*(y-z)]
}
export const distance = (a,b) => ciede2000(lab(a),lab(b))
const digest = file => createHash('sha256').update(readFileSync(file)).digest('hex')
const read = name => readFileSync(new URL(name,import.meta.url))
export const engine = new WebAssembly.Instance(new WebAssembly.Module(read('../vendor/engine.wasm'))).exports

async function compare(source) {
  const sha = digest(source)
  if (sha !== 'dbaa1a8b44d2c734b48b6d44777b1f182c9740e9220d2cbded02002c8e6d271a')
    throw Error('Expected the unmodified spectral.js 3.0.0 source.')
  const spectral = (await import(pathToFileURL(resolve(source)).href)).default
  const canon = JSON.parse(read('../../skills/atelier/references/canon.json'))
  const values = [...new Set(canon.flatMap(w=>w.palette.map(p=>p.hex)))]
  const colors = values.map(hex => ({hex, rgb:parseInt(hex.slice(1),16), color:new spectral.Color(hex)}))
  const weights = [.1,.25,.5,.75,.9]
  const distributions = {legacy:[],spectral:[]}
  const pair = (a,b,w) => parseInt(spectral.mix([a,1-w],[b,w]).toString().slice(1),16)
  const reference = pair(new spectral.Color('#1B3A8A'),new spectral.Color('#E8C547'),.5)
  for (const [i,a] of colors.entries()) for (const b of colors.slice(i+1)) for (const w of weights) {
    const ref=pair(a.color,b.color,w)
    distributions.legacy.push(distance(engine.legacy_mix(a.rgb,b.rgb,w),ref))
    distributions.spectral.push(distance(engine.mix(a.rgb,b.rgb,w),ref))
  }
  const summary = entries => {
    const sorted = entries.sort((a,b)=>a-b)
    return { exact:sorted.filter(d=>d===0).length, count:sorted.length,
      mean:sorted.reduce((a,b)=>a+b,0)/sorted.length, median:sorted[Math.floor(sorted.length/2)],
      p95:sorted[Math.ceil(.95*sorted.length)-1],max:sorted.at(-1) }
  }
  console.log(JSON.stringify({
    reference:'spectral.js@3.0.0', sha256:sha, node:process.version, colours:colors.length, weights,
    example: {reference:reference.toString(16),
      legacy:distance(engine.legacy_mix(0x1B3A8A,0xE8C547,.5),reference),
      spectral:distance(engine.mix(0x1B3A8A,0xE8C547,.5),reference)},
    legacy:summary(distributions.legacy), spectral:summary(distributions.spectral),
  },null,2))
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (!process.argv[2]) throw Error('Pass the exact path to spectral.js from the npm release.')
  await compare(process.argv[2])
}
