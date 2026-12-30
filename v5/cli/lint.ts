import { parseArgs } from 'node:util'
import { readFileSync } from 'node:fs'
import { canon } from '../core/files.js'
import * as rules from './rules.js'

type Work = {
  id: string
  title: string
  artist: string
  year: string
  collection: string
  rights?: { object_id?: string }
}
type Violation = { rule_id: string; message: string; fix: string; formatted: string }
const aliases = (s: string, n: number) =>
  s
    .split(rules.PAREN_RE)
    .map((p) => p.trim())
    .filter((p) => [...p].length >= n)
const word = '(?<![\\p{L}\\p{N}_])'
const endWord = '(?![\\p{L}\\p{N}_])'
function cite(text: string, work: Work) {
  for (const term of [work.id, ...aliases(work.title, 4)]) {
    const pos = text.indexOf(term.toLowerCase())
    if (pos >= 0) return pos
  }
  for (const term of [...aliases(work.artist, 2), work.artist.trim()]) {
    const literal = term.toLowerCase()
    const escaped = literal.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const pos = /[一-鿿]/.test(term)
      ? text.indexOf(literal)
      : term.length < 6
        ? -1
        : text.search(new RegExp(word + escaped + endWord, 'u'))
    if (pos >= 0) return pos
  }
  return -1
}

export function lint(text: string, prompt = '', mode = 'auto', artifact = false) {
  const violations: Violation[] = []
  function add(rule_id: string, message: string, fix: string) {
    violations.push({ rule_id, message, fix, formatted: `[${rule_id}] ${message} -> FIX: ${fix}` })
  }
  if (mode === 'auto') mode = rules.MODE_B_SIGNAL_RE.test(text) ? 'b' : 'a'
  const check = (id: string, table: readonly (readonly [string, string])[], prefix: string, fix: string) => {
    for (const [pattern, label] of table) {
      const regex = new RegExp(pattern, 'ig')
      if (id === 'SECOND_ORDER_SLOP' && new RegExp(pattern, 'i').test(prompt)) continue
      for (const match of text.matchAll(regex)) {
        const before = text
          .slice(0, match.index)
          .split(/[.!?\n,;:。！？，；：]/)
          .at(-1)!
        const veto =
          id === 'NO_BEAUTIFICATION' ? rules.NO_BEAUTIFICATION_NEGATION_RE : rules.REFUSAL_CONTEXT_RE
        if (!veto.test(before)) {
          add(
            id,
            `Detected ${prefix} '${label}'${id === 'NO_BEAUTIFICATION' ? ' on a user-shared artefact' : ''}.`,
            fix,
          )
          break
        }
        if (id !== 'FIRST_ORDER_SLOP') break
      }
    }
  }
  check(
    'FIRST_ORDER_SLOP',
    rules.FIRST_ORDER_SLOP_PATTERNS,
    'banned 1st-order keyword',
    'Remove generic buzzwords and specify concrete light, support tooth, binder sheen, and edge handling instead.',
  )
  check(
    'SECOND_ORDER_SLOP',
    rules.SECOND_ORDER_SLOP_PATTERNS,
    'unprompted 2nd-order stock trope',
    "Replace stock props with ordinary concrete details from the speaker's actual words or omit the prop.",
  )
  check(
    'TOXIC_POSITIVITY',
    rules.TOXIC_POSITIVITY_PATTERNS,
    'toxic-positivity cliché',
    "Keep anger, grief, numbness, or doubt at the speaker's given temperature without forced healing.",
  )
  check(
    'CLINICAL_DIAGNOSIS',
    rules.CLINICAL_DIAGNOSIS_PATTERNS,
    'authoritative psychological diagnosis phrasing',
    "Use tentative, non-clinical language ('也許' / '一種讀法' / 'perhaps' / 'one way to read this').",
  )
  if (mode === 'a' && /[?？]/.test(text.replace(/https?:\/\/\S+/g, '')))
    add(
      'MODE_A_NO_INTERVIEW',
      "Mode A response contains a question mark ('?' or '？').",
      'Remove clarifying, questionnaire, or closing VTS questions; compose directly and close on an image, sound, or gap.',
    )
  const lower = text.toLowerCase()
  const cited = canon()
    .map((w: Work) => ({ w, pos: cite(lower, w) }))
    .filter((pair) => pair.pos >= 0)
  if (cited.length > 3)
    add(
      'CANON_CATALOG_CAP',
      `Cited ${cited.length} canon works (${cited.map((c) => c.w.id).join(', ')}); max allowed is 3.`,
      'Filter backstage and keep only 1–3 genuinely resonant public-domain works.',
    )
  else
    for (const { w, pos } of cited) {
      const window = [...text.slice(0, pos)].slice(-40).join('') + [...text.slice(pos)].slice(0, 180).join('')
      const missing: string[] = []
      const collection = w.collection,
        id = w.rights?.object_id ?? ''
      const names = collection
        .split(/[,，、;\/()（）]/)
        .map((s) => s.trim().toLowerCase())
        .filter((s) => s.length >= 3 && !rules.cities.has(s))
      if (!new RegExp(word + '(?:c\\.\\s*)?\\d{3,4}' + endWord, 'u').test(window))
        missing.push(`year (${w.year})`)
      if (![...names, collection.trim().toLowerCase(), id.toLowerCase()].some((n) => n && lower.includes(n)))
        missing.push(`collection (${collection}) or object_id (${id})`)
      if (missing.length)
        add(
          'CANON_PROVENANCE_CREDIT',
          `Incomplete credit for ${w.artist} — ${w.title}: missing ${missing.join(', ')}.`,
          `Include artist, year (${w.year}), and museum credit (${collection}, ${id}).`,
        )
    }
  if (artifact || rules.USER_ARTIFACT_PROMPT_RE.test(prompt))
    check(
      'NO_BEAUTIFICATION',
      rules.BEAUTIFICATION_PATTERNS,
      'beautification promise',
      'Lock raw flaws, crooked lines, and asymmetry completely unaltered; shift only ambient space around the artefact.',
    )
  return { ok: !violations.length, mode, violations }
}

export async function main(args: string[]) {
  const str = { type: 'string' } as const,
    flag = { type: 'boolean' } as const
  const { values: v } = parseArgs({
    args,
    options: {
      response: str,
      prompt: str,
      'prompt-file': str,
      mode: str,
      'has-user-artifact': flag,
      format: str,
      json: flag,
      'self-test': flag,
      help: { ...flag, short: 'h' },
    },
  })
  if (v.help) {
    console.log(
      'lint_output --response PATH|- [--prompt TEXT | --prompt-file PATH] [--mode auto|a|b] [--has-user-artifact] [--format text|json] [--json] [--self-test]',
    )
    return 0
  }
  if (v['self-test']) {
    const bad = lint('8k, misty pier. Stay positive. 這代表你內心很孤單。范寬 美化你的字跡？', '我的手稿')
    if (
      bad.violations.length !== 7 ||
      lint('范寬 黃公望 倪瓚 葛飾北齋').violations[0]?.rule_id !== 'CANON_CATALOG_CAP' ||
      !lint('不要 8k。霧氣碼頭。', '昨晚夢到霧氣碼頭。').ok
    )
      throw Error('Linter regression')
    console.log('PASS Atelier output linter (8 rules)')
    return 0
  }
  if (
    !v.response ||
    !['auto', 'a', 'b'].includes(v.mode ?? 'auto') ||
    !['text', 'json'].includes(v.format ?? 'text')
  )
    throw Error('Provide --response <path|-> and a valid mode and format.')
  const result = lint(
    readFileSync(v.response === '-' ? 0 : v.response, 'utf8'),
    v['prompt-file'] ? readFileSync(v['prompt-file'], 'utf8') : v.prompt,
    v.mode,
    v['has-user-artifact'],
  )
  console.log(
    v.json || v.format === 'json'
      ? JSON.stringify(result, null, 2)
      : result.ok
        ? 'OK: No Atelier output violations found.'
        : result.violations.map((v) => v.formatted).join('\n'),
  )
  return result.ok ? 0 : 1
}
