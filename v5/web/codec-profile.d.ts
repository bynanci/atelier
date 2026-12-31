export type CodecName = 'av1' | 'avc' | 'vp9'
export type LocalConfig = VideoEncoderConfig & { bitrate: number; bitrateMode: string }
export type CodecCandidate = { codec: CodecName; config: LocalConfig }
export function codecCandidates(format: string, width: number, height: number, fps: number): CodecCandidate[]
export function firstSupported(
  format: string,
  width: number,
  height: number,
  fps: number,
  isConfigSupported: (config: LocalConfig) => Promise<{ supported?: boolean }>,
): Promise<CodecCandidate | null>
export function planDurationUs(plan: {
  count: number
  timestampUs(i: number): number
  durationUs(i: number): number
}): number
export function coalesceVfrFrames<T>(
  frames: { time: number; moment: T & { index: number; stage: number; elapsed: number; visible: number } }[],
  fps: number,
  speed: number,
): { items: typeof frames; timestampUs(i: number): number; durationUs(i: number): number }
