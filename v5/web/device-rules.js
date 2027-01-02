// A device report crosses a privacy boundary. Never emit the source UA,
// driver strings, device IDs, URLs or unrecognised free text.
export const schema = 'atelier.device-bench.v1'
export const version = '6.0.0'
export const swatchLimit = 32
export const seekLimitMs = 40

// Candidate order is shared by the Studio, the offline probe and its importer.
// AAC-LC sample rate, channel count, total bitrate. Only synthetic friction.
export const aacProfiles = [
  [48000,1,64000], [48000,1,96000], [48000,2,128000],
  [44100,1,96000], [44100,2,128000],
]
export const playbackStages = ['encode','colour','profile','audio','decode','play','seek','passed']
export const wetShaderProfile = 'd2q9-unrolled-16x4-dryskip'
export const wetShaderProfiles = ['d2q9-loop-8x8','d2q9-unrolled-8x8',wetShaderProfile]

const software = [
  [/swiftshader/, 'SwiftShader'],
  [/llvmpipe/, 'llvmpipe'],
  [/lavapipe/, 'lavapipe'],
  [/microsoftbasicrenderdriver/, 'Microsoft Basic Render Driver'],
  [/software|fallback|microsoftwarp|^warp$|cpurenderer/, 'Software adapter'],
]

export function softwareName(info = {}, fallback = false) {
  const text = [info.vendor, info.architecture, info.description, info.device]
    .join(' ').normalize('NFKC').toLowerCase().replace(/[^a-z0-9]/g, '')
  return software.find(([pattern]) => pattern.test(text))?.[1] ||
    (fallback || info.isFallbackAdapter === true ? 'Software adapter' : '')
}

// Extract a family or model, never a full adapter description. Some drivers
// include machine-specific suffixes. A missing vendor is not evidence.
const models = [
  /\bApple (?:M(?:[1-9]\d?(?: Pro| Max| Ultra)?|-series)|A\d{1,2}(?: Pro)?|GPU)\b/i,
  /\b(?:NVIDIA )?(?:GeForce )?(?:RTX|GTX|GT) \d{3,4}(?: Ti)?(?: SUPER)?(?: Laptop GPU)?\b/i,
  /\b(?:AMD )?Radeon (?:RX |Pro )?\d{3,4}(?:M| XT| XTX|S)?\b/i,
  /\bIntel (?:(?:Iris(?: Plus| Xe)?|UHD|HD)(?: Graphics)?(?: \d{3,4})?|Arc(?: [AB]\d{3,4})?(?: Graphics)?)\b/i,
  /\b(?:Qualcomm )?Adreno \d{3,4}\b/i,
  /\b(?:ARM )?Mali-[GT]\d{2,4}\b/i,
]
export function adapterName(info = {}) {
  const text = [info.description, info.vendor, info.architecture].join(' ')
    .replace(/\((?:R|TM)\)|[®™]/gi, '').replace(/\s+/g,' ')
  for (const model of models) {
    const match = model.exec(text)
    if (match) return match[0]
  }
  const vendor = ['Apple','NVIDIA','Intel','AMD','Qualcomm','ARM'].find(
    name => new RegExp('\\b' + name + '\\b','i').test(text))
  return vendor ? vendor + ' GPU' : ''
}

export function browserPlatform(ua, touchPoints = 0, platform = '', automated = false) {
  // OS version tokens are compatibility hints, not installed system versions.
  const v = pattern => pattern.exec(ua)?.[1].replaceAll('_', '.')
  const mac = /Mac OS X /.test(ua)
  const ios = /(?:iPhone |CPU )OS \d/.test(ua)
  const win = /Windows NT /.test(ua)
  const android = /Android \d/.test(ua)
  const os = ios ? 'iOS' : mac && touchPoints > 1 ? 'iPadOS' :
    mac && /^Linux/.test(platform) ? 'Linux' : mac ? 'macOS' :
    win ? 'Windows' : android ? 'Android' : /Linux/.test(ua) ? 'Linux' : 'Unknown'
  for (const [brand,pattern] of [
    ['Edge', /Edg(?:e|A|iOS)?\/(\d{1,3}(?:\.\d{1,3})?)/],
    ['Chromium', /(?:HeadlessChrome|Chromium)\/(\d{1,3}(?:\.\d{1,3})?)/],
    ['Chrome', /(?:Chrome|CriOS)\/(\d{1,3}(?:\.\d{1,3})?)/],
    ['Firefox', /(?:Firefox|FxiOS)\/(\d{1,3}(?:\.\d{1,3})?)/],
    ['Safari', /Version\/(\d{1,3}(?:\.\d{1,3})?).*Safari\//],
  ]) {
    const number = v(pattern)
    if (!number) continue
    // Linux Playwright WebKit also sends a macOS Safari UA. Do not let
    // its decoder exercise count as an installed Safari measurement.
    const name = brand === 'Safari' && (automated || os === 'Linux') ? 'WebKit' : brand
    return {os, browser:name + ' ' + number}
  }
  return {os, browser:'Unknown'}
}
