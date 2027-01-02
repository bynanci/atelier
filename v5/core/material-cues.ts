/** Unified bilingual material cue matching, negation, and conjunction logic. */

export interface MaterialCueMatcher {
  pattern: RegExp
  cues: Map<string, string>
}

export interface MaterialMention {
  name: string
  start: number
  end: number
  excluded: boolean
}

const denial =
  /(?:不要|不用|別|不想|不是|拒絕|沒有|避免)(?:再)?(?:用|使用|畫|做成|以)?\s*$|(?<![a-z0-9_])(?:no|not|without|avoid|never|don't|do not)(?: want| use| using| in| a| an| any| the)*\s+$/
const conjunction = /^\s*(?:或是|或者|和|跟|與|或|及|、|(?:or|and|nor)(?: an?)?)\s*$/

export function compileMaterialCues(table: Record<string, string>): MaterialCueMatcher {
  const cues = new Map<string, string>()
  for (const [preset, terms] of Object.entries(table))
    for (const w of terms.split('|')) cues.set(w, preset)
  const alternatives = Array.from(cues.keys())
    .sort((a, b) => b.length - a.length)
    .map((w) => {
      const escaped = w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      return /^[\x00-\x7f]*$/.test(w) ? '(?<![a-z])' + escaped + '(?![a-z])' : escaped
    })
  return { pattern: new RegExp(alternatives.join('|'), 'g'), cues }
}

function scanMaterialMentions(
  text: string,
  { pattern, cues }: MaterialCueMatcher,
  visit: (mention: MaterialMention) => void,
): void {
  let end = 0
  let excluded = false
  for (const match of text.matchAll(pattern)) {
    const index = match.index!
    const between = text.slice(end, index)
    const denied = Array.from(between).slice(-40).join('').match(denial)
    const joined = end > 0 && conjunction.test(between)
    excluded = !!denied || (excluded && joined)
    const start = joined ? end : index - (denied?.[0].length ?? 0)
    end = index + match[0].length
    visit({ name: cues.get(match[0])!, start, end, excluded })
  }
}

export function materialMentions(text: string, matcher: MaterialCueMatcher): MaterialMention[] {
  const hits: MaterialMention[] = []
  scanMaterialMentions(text, matcher, (m) => hits.push(m))
  return hits
}

export function resolveMaterialChoice(text: string, matcher: MaterialCueMatcher) {
  let mentioned = false
  let choices: string[] = []
  scanMaterialMentions(text, matcher, ({ name, excluded }) => {
    mentioned = true
    if (excluded) choices = choices.filter((c) => c !== name)
    else choices.push(name)
  })
  return { mentioned, choice: choices.at(-1) }
}
