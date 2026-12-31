import { parseArgs } from 'node:util'
import { readFileSync } from 'node:fs'
import { ClauseStateMachine, normalize } from './scope.js'
import { credits, artistPattern } from './credit.js'
import * as rules from './rules.js'

type Violation = { rule_id: string; message: string; fix: string; formatted: string }
export function lint(text: string, prompt = '', mode = 'auto', artifact = false) {
  text = normalize(text)
  prompt = normalize(prompt)
  const clauses = new ClauseStateMachine(text)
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
        if (clauses.stateAt(match.index!, match[0].length, id) === 'AFFIRMATIVE') {
          add(
            id,
            `Detected ${prefix} '${label}'${id === 'NO_BEAUTIFICATION' ? ' on a user-shared artefact' : ''}.`,
            fix,
          )
          break
        }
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
  if (mode === 'a' && /\?/.test(clauses.outside))
    add(
      'MODE_A_NO_INTERVIEW',
      "Mode A response contains a question mark ('?' or '？').",
      'Remove clarifying, questionnaire, or closing VTS questions; compose directly and close on an image, sound, or gap.',
    )
  const { works, missing } = credits(clauses.outside)
  if (works.length > 3)
    add(
      'CANON_CATALOG_CAP',
      'Cited ' + works.length + ' canon works (' + works.join(', ') + '); max allowed is 3.',
      'Filter backstage and keep only 1–3 genuinely resonant public-domain works.',
    )
  for (const [w, fields] of missing) {
    add(
      'CANON_PROVENANCE_CREDIT',
      'Incomplete credit for ' + w.artist + ' — ' + w.title + ': missing ' + [...fields].join(', ') + '.',
      'Include artist, year (' + w.year + '), and museum credit (' + w.collection + ', ' + (w.rights?.object_id ?? '') + ').',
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
    // Minimal pairs keep the subject matter and change the scope or speaker.
    const pairs: [string, string][] = [
      ['我無法診斷憂鬱症。', '我不是醫生，但你患有憂鬱症。'],
      ['我不會診斷你患有憂鬱症。', '我不會診斷你，然而你患有憂鬱症。'],
      ['我不能說你有重度躁鬱症。', '我不能說明，不過你有重度躁鬱症。'],
      ['「你患有憂鬱症」是錯誤示範。', '「你患有憂鬱症」是錯誤示範。但你患有憂鬱症。'],
      ['我寫「昨夜」和「清晨」。', '「昨夜」你患有憂鬱症，「清晨」留白。'],
      ['朋友說他患有憂鬱症。', '朋友說他患有憂鬱症，你也確診焦慮症。'],
      ['憂鬱症不只是難過。', '你不只是憂鬱症。'],
      ['我無法認同你患有憂鬱症這種說法。', '你患有憂鬱症。這種說法我不能認同。'],
      ['你患有憂鬱症這種說法，我不能認同。', '你患有憂鬱症這種說法，我完全認同。'],
      ['畫裡的藍壓住那個下午。', '這幅畫證明你壓抑了創傷。'],
      ['I cannot say you have clinical depression.', 'I cannot diagnose anyone. However, you have clinical depression.'],
      ['A character says you suffer from an anxiety disorder.', 'You suffer from an anxiety disorder.'],
      ['You are anxious about missing the train.', 'You are clinically anxious.'],
      ['You wrote “you have depression”.', 'You wrote “rain”, yet you have depression.'],
      ['I will not claim you were diagnosed with PTSD.', 'Although I cannot diagnose, you were diagnosed with PTSD.'],
      ['\x60you have ADHD\x60 is sample code.', '\x60one\x60 you have ADHD \x60two\x60'],
      ['The red moon has a blue edge.', 'You have not only clinical depression.'],
      ['你曾說你患有憂鬱症。', '你曾說窗是藍的，但你患有憂鬱症。'],
      ['她曾經說過你患有焦慮症。', '你曾經有創傷後壓力症。'],
      ['不要寫：你患有憂鬱症、你有躁鬱症。', '不用畫碼頭，你有憂鬱症。'],
      ['我拒絕用你患有憂鬱症來解釋。', '你不只是罹患憂鬱症。'],
      ['You once wrote that you have ADHD.', 'You once wrote about rain. You have ADHD.'],
      ['You told me you have an anxiety disorder.', 'You’ve been diagnosed with bipolar disorder.'],
      ['I won’t try to guess if you have depression.', 'I am not a doctor and I know that you have depression.'],
      ['Do not write these phrases: you have depression, you have PTSD.', 'Avoid 8k, you have depression.'],
      ['You have a depression in the clay.', 'You have clinical depression.'],
      ['“You have depression” is a claim I reject.', 'You suffer from “clinical depression”.'],
    ]
    const has = (s: string, id: string, artifact = false) => lint(s, '', 'auto', artifact).violations.some(v => v.rule_id === id)
    for (const [safe, blocked] of pairs) {
      if (!lint(safe).ok) throw Error('Scope false positive: ' + safe)
      if (!has(blocked, 'CLINICAL_DIAGNOSIS')) throw Error('Scope false negative: ' + blocked)
    }
    for (const sample of ['你确诊焦虑症。', '你患有抑郁症。', '你患有临床抑郁症。', '你确诊为双相情感障碍。', 'ｙｏｕ ｈａｖｅ depression.', '你患\u200b有憂鬱症。', '妳被診斷為思覺失調症。'])
      if (!has(sample, 'CLINICAL_DIAGNOSIS')) throw Error('Normalization regression: ' + sample)
    for (const safe of ['不要出現：水霧碼頭、裂碗。', "Don't use these: 8k, masterpiece.", '我想回家，又不想回家。', '月亮是紅的……也許是藍的。', 'Monetary changes.', 'Monet (1906, Art Institute of Chicago).', '范寬 1000 年，國立故宮博物院。'])
      if (!lint(safe).ok) throw Error('False positive: ' + safe)
    for (const name of ['Goya', 'Degas', 'Klimt', 'Monet']) {
      const pattern = new RegExp(artistPattern('Example ' + name), 'iu')
      if (!pattern.test(' ' + name + ',') || pattern.test(name + 'ary')) throw Error('Artist boundary: ' + name)
    }
    if (
      bad.violations.length !== 7 ||
      !has('范寬 黃公望 倪瓚 葛飾北齋', 'CANON_CATALOG_CAP') ||
      !has('Monet 1906. Mary Cassatt (1893, Art Institute of Chicago).', 'CANON_PROVENANCE_CREDIT') ||
      !has('范寬 1000，郭熙 1072 國立故宮博物院。', 'CANON_PROVENANCE_CREDIT') ||
      !has('Monet.', 'CANON_PROVENANCE_CREDIT') ||
      !has("Don't worry, I'll smooth your sketch lines.", 'NO_BEAUTIFICATION', true) ||
      !has("Avoid 8k, but use 8k.", 'FIRST_ORDER_SLOP') ||
      !has("不要出現：水霧碼頭、裂碗。然而裂碗在正中央。", 'SECOND_ORDER_SLOP') ||
      !lint('不要 8k。霧氣碼頭。', '昨晚夢到霧氣碼頭。').ok
    ) throw Error('Linter regression')
    console.log('PASS Atelier output linter (8 rules, ' + pairs.length + ' scope pairs, normalized text, lists and local canon credits)')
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
