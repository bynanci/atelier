// The lexical layer operates on copies only. Original offsets and spoken text
// stay with the passage; quotation and absence never mutate the input.
interface Work {
  id: string
  emotion_group: string
}
interface Cues {
  cues: string[]
}
export function reader(gesture: { cues: (text: string) => string }) {
  const normalise = (s: string) =>
    s.normalize('NFKC').toLowerCase().replace(/’/g, "'").replace(/\s+/g, ' ').trim()
  const negated =
    /(?:不是|不要|不像|沒有|并非|並非|不再|不想|不太|不|没|沒有了|别|別)(?:要|有|很|那麼|感到|覺得|是|再)?\s*$|\b(?:no|not|without|never|don't|do not|isn't|aren't|wasn't|is not|don't want)(?: (?:a|an|any|really|so|that|very|feel|feeling|like|to be))?\s+$/
  const letter = (c?: string) => c && /[a-z]/.test(c)
  function find(text: string, cue: string, from = 0) {
    let i = text.indexOf(cue, from)
    while (i >= 0) {
      const end = i + cue.length
      if (
        !(letter(cue[0]) && letter(text[i - 1])) &&
        !(letter(cue.at(-1)) && letter(text[end])) &&
        !negated.test(text.slice(Math.max(0, i - 40), i))
      )
        return i
      i = text.indexOf(cue, end)
    }
    return -1
  }

  // Mirrors query_canon.find_resonance. Compare both using tests/test_descriptions.py.
  function weight(text: string, cues: string[]) {
    const hits: [number, number, string][] = []
    for (const cue of cues) {
      const i = find(text, cue)
      if (i !== -1) hits.push([i, i + cue.length, cue])
    }
    hits.sort((a, b) => a[0] - b[0] || b[1] - a[1])
    let prior = 0,
      sum = 0
    for (const [i, end, cue] of hits) {
      if (i < prior) continue
      sum += 2 + Math.min(4, letter(cue[0]) ? cue.split(' ').length : cue.length)
      prior = end
    }
    return sum
  }
  function reference<W extends Work, N extends Cues>(
    raw: string,
    canon: W[],
    notes: { works: Record<string, N>; groups: Record<string, Cues & { anchor: string }> },
  ) {
    let text = normalise(raw)
    // A brush instruction alone must not switch the supporting work. This
    // narrow normalization also runs in query_canon.find_resonance.
    if (/[一二兩三123]筆|\b(?:one|two|three|[123]|a) (?:[a-z]+ ){0,3}(?:brush ?)?strokes?\b/.test(text))
      text = gesture.cues(text)
    const scores: Record<string, number> = {}
    for (const [key, group] of Object.entries(notes.groups)) scores[key] = weight(text, group.cues)
    let best = 0,
      result = null
    for (const work of canon) {
      const note = notes.works[work.id]
      const group = work.emotion_group
      let value = 3 * weight(text, note.cues) + scores[group]
      if (value && work.id === notes.groups[group].anchor) value++
      if (value > best) {
        result = { work, note }
        best = value
      }
    }
    return result
  }

  return { normalise, letter, find, reference, negated, weight }
}
