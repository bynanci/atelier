export type CodecName = 'av1' | 'avc' | 'vp9'
export type LocalConfig = VideoEncoderConfig & { bitrateMode: 'quantizer' | 'variable' }
export type CodecCandidate = { codec: CodecName; config: LocalConfig }
export function codecCandidates(format: string, width: number, height: number, fps: number): CodecCandidate[]
export function firstSupported(
  format: string,
  width: number,
  height: number,
  fps: number,
  isConfigSupported: (config: LocalConfig) => Promise<{ supported?: boolean; config?: VideoEncoderConfig }>,
  probe?: (candidate: CodecCandidate) => Promise<boolean>,
): Promise<CodecCandidate | null>
export function planDurationUs(plan: {
  count: number
  timestampUs(i: number): number
  durationUs(i: number): number
}): number
export function muxTimeline(plan: Parameters<typeof planDurationUs>[0], format: string): {
  packets: Map<number, { timestamp: number; duration: number; endUs: number }>
  length: number
}
export function coalesceVfrFrames<T>(
  frames: { time: number; moment: T & { index: number; stage: number; elapsed: number; visible: number } }[],
  fps: number,
  speed: number,
  endUs?: number,
): { items: typeof frames; timestampUs(i: number): number; durationUs(i: number): number }

export function frameOptions(config: VideoEncoderConfig, keyFrame: boolean, scale?: number): VideoEncoderEncodeOptions
export function schedule<T>(
  clock: {duration: number; items: {index: number; start: number; end: number; wait: number}[];
          at(ms: number, through?: number): T},
  options?: {every?: number; fps?: number; speed?: number; dense?: boolean},
): {
  fps: number; count: number; at(i: number): T; atAudio?: (us: number) => T
  timestampUs(i: number): number; durationUs(i: number): number
}
