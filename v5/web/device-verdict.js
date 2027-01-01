// This verdict describes the wet field alone. Browser playback and the
// independent second machine are checked separately at release time.
export function wetVerdict(p50Ms, lost) {
  if (lost) return 'FAIL'
  if (!Number.isFinite(p50Ms) || p50Ms <= 0) return 'INCOMPLETE'
  if (p50Ms > 16) return 'FAIL'
  return p50Ms <= 8 ? 'PASS_1080P' : 'RECOMMEND_720P_CAP'
}
