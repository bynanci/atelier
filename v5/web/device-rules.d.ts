export const schema: 'atelier.device-bench.v1'
export const version: '6.0.0'
export const swatchLimit: number
export const seekLimitMs: number
export const aacProfiles: readonly (readonly [number,number,number])[]
export const playbackStages: readonly ['encode','colour','profile','audio','decode','play','seek','passed']
export const wetShaderProfile: 'd2q9-unrolled-16x4-dryskip'
export const wetShaderProfiles: readonly ['d2q9-loop-8x8','d2q9-unrolled-8x8','d2q9-unrolled-16x4-dryskip']
export interface AdapterInfo {
  vendor?: string
  architecture?: string
  description?: string
  device?: string
  isFallbackAdapter?: boolean
}
export function softwareName(info?: AdapterInfo, fallback?: boolean): string
export function adapterName(info?: AdapterInfo): string
export function browserPlatform(ua: string, touchPoints?: number, platform?: string, automated?: boolean): {os:string, browser:string}
