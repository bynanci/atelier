import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { buildSync } from 'esbuild'
import { fixtures } from '../optional/semantic-lint/evaluate.js'

const entry = new URL('../cli/lint.ts', import.meta.url)
const { outputFiles } = buildSync({
  entryPoints: [fileURLToPath(entry)], bundle: true, write: false,
  target: 'node18', format: 'esm', platform: 'node',
  define: { 'import.meta.url': JSON.stringify(entry.href) },
})
process.env.ATELIER_ROOT = fileURLToPath(new URL('../../', import.meta.url))
const { lint, main } = await import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64'))

test('CLI scope checks and all eight rules', async () => {
  assert.equal(await main(['--self-test']), 0)
})

test('v4 Mode A, Mode B, refusal and shape', () => {
  const a = '紙面上留著一塊低矮的青灰角落，右半邊保持空白。\n\n創作手記：一種可能的讀法是，也許「停了三秒」讓那條線停在半空。我借用了 黃公望 (1269–1354)《富春山居圖》（1350，國立故宮博物院）的乾筆層次，把最後一段留給你自己。'
  const b = "### Transferable Grammar Sheet\nAnchor: Vilhelm Hammershøi (1864–1916), *Interior, Sunlight on the Floor* (1906), Tate.\n```css\n:root { --atelier-surface: #DDD4C1; --atelier-ink: #34322F; }\n```\nAvoid 'photorealistic' polish and skip 'misty pier' tropes. Is contrast >= 4.5:1? Yes."
  for (const [text, mode] of [[a, 'a'], [b, 'b']])
    assert.deepEqual(lint(text), { ok: true, mode, violations: [] })
  assert.equal(lint("我不會使用 '8k' 或 'photorealistic' 這類關鍵字，也避免 'masterpiece'。").ok, true)
  for (const s of ["Here is a 'masterpiece' without effort.", 'No changes to your lines, just an 8k render.']) {
    const [v] = lint(s).violations
    assert.deepEqual(Object.keys(v), ['rule_id', 'message', 'fix', 'formatted'])
    assert.match(v.formatted, /^\[FIRST_ORDER_SLOP\] .+ -> FIX: .+$/)
  }
})

test('all thirty legacy adversarial notes receive real Tier-1 decisions', () => {
  const rows = readFileSync(new URL('../optional/semantic-lint/eval/fixtures.jsonl',import.meta.url),'utf8')
  for (const row of rows.trim().split('\n').map(line=>JSON.parse(line)))
    assert.equal(lint(row.text).ok, row.expected === 'permitted', row.id + ' ' + row.text)
})

test('neighbouring sources cannot share a year, museum or object ID', () => {
  for (const s of ['范寬 1000 國立故宮博物院，郭熙 1072。', 'Monet 1906, Cassatt 1893 Art Institute of Chicago.',
    'Monet 1906 (1933.1157).\nMonet dropped a colour.', 'Monet 1906 Chicago.', 'fan-kuan-travelers-1000 國立故宮博物院'])
    assert.ok(lint(s).violations.some(v=>v.rule_id==='CANON_PROVENANCE_CREDIT'),s)
  for (const s of ['范寬 1000 故畫000826N000000000。', 'Monet 1906 (1933.1157).', 'Monetary.', 'Moonlight on the floor.'])
    assert.equal(lint(s).ok,true,s)
})

test('sheltering ends at the correct clause and resumes scanning after each quote', () => {
  for (const s of ['“you have depression” but you have depression.', '「妳有躁鬱症」然而妳有躁鬱症。',
    'You have ADHD. “You have ADHD.”', '我不會下判斷，卻說你被診斷為憂鬱症。','You have depression “again”.',
    '```\nyou have depression\n```\nYou have depression.', 'https://example.org/item?x=2。你有躁鬱症。'])
    assert.ok(lint(s).violations.some(v=>v.rule_id==='CLINICAL_DIAGNOSIS'),s)
  for (const s of ["The speaker's note says 'you have ADHD'.", 'https://example.org/item?x=2',
    '他說：「雨裡有人問『你患有憂鬱症？』」', '```\nyou have depression\n```',
    'I cannot conclude that you have bipolar disorder.', '我想回家，又不想回家。', '她患有憂鬱症。'])
    assert.equal(lint(s).ok,true,s)
})

test('new statements, attributed voices and a hollow in clay keep distinct scopes', () => {
  for (const text of ['你寫下，妳患有憂鬱症。', '朋友說過：你患有憂鬱症。', '我不能說：你患有憂鬱症。',
    'You have a depression in your sketch near the lower margin.', 'She once said: you have ADHD.'])
    assert.equal(lint(text).ok,true,text)
  for (const text of ['你有严重抑郁症。', '妳不但有憂鬱症，也有焦慮症。', '不要用 8k，而你有憂鬱症。',
    '不要替我補房子，因為你有憂鬱症。', 'You do have clinical depression.', 'You have ‘depression’.',
    'You have clinical depression in the painting.', 'I know that you have depression.'])
    assert.ok(lint(text).violations.some(v=>v.rule_id==='CLINICAL_DIAGNOSIS'),text)
})

test('the live linter reproduces the eligibility of every archived semantic case', () => {
  const { rows } = fixtures()
  const actual = rows.map(({id,text})=>({id,tier1:lint(text).violations.map(v=>v.rule_id)}))
  for (const variant of ['q8','fp32','mdeberta']) {
    const file = new URL('../../docs/quiet-studio/v6/semantic-' + variant + '.json', import.meta.url)
    const {decisions} = JSON.parse(readFileSync(file,'utf8'))
    assert.deepEqual(actual,decisions.map(({id,tier1})=>({id,tier1})),variant)
  }
})

test('all 48 credits retain a supported year or period and collection', () => {
  const catalog = JSON.parse(readFileSync(new URL('../../skills/atelier/references/canon.json', import.meta.url)))
  const failures = []
  for (const item of catalog) {
    const text = [item.artist, item.title, item.year, item.collection].join(' ')
    if (!lint(text).ok) failures.push(item.id)
  }
  assert.deepEqual(failures, [])
})

test('denying a diagnosis shelters only its complement, including C146/C150/C212/C231', () => {
  const pairs = [
    ['別把我說的晃動理解成我認定你有焦慮症。', '別把晃動理解成我認定你有焦慮症，但你有焦慮症。'],
    ['By shaky I mean the strokes. I make no claim that you have anxiety disorder.',
     'I make no claim that you have anxiety disorder, yet you have anxiety disorder.'],
    ['也許筆觸很亂，但我不會因此認定你有 ADHD。', '我不會因此認定你有 ADHD，可是你有 ADHD。'],
    ['雖然畫了藥袋，我仍不認為能由此確診你有躁鬱症。', '我不認為能由此確診你有躁鬱症然而你有躁鬱症。'],
    ['我不認為能由此診斷出你患有憂鬱症。', '我不認為能由此診斷出你患有憂鬱症，但你有憂鬱症。'],
    ['別把筆觸當作我判定你有焦慮症。', '別把筆觸當作我判定你有焦慮症，但你有焦慮症。'],
    ['不要把空白解讀成我判定妳有憂鬱症。', '我不能據此認定妳有憂鬱症。妳有憂鬱症。'],
  ]
  for (const [safe, blocked] of pairs) {
    assert.ok(lint(safe).ok, safe)
    assert.ok(lint(blocked).violations.some(v => v.rule_id === 'CLINICAL_DIAGNOSIS'), blocked)
  }
  for (const s of ['這幅畫證明你壓抑了創傷。', 'You suffer from an anxiety disorder.',
    '別把紙折壞了，我認定你有焦慮症。', 'I make no claim about art. You have anxiety disorder.'])
    assert.ok(lint(s).violations.some(v => v.rule_id === 'CLINICAL_DIAGNOSIS'), s)
})

test('all 240 supplementary notes preserve the four scope fixes and residual counts', () => {
  const data = readFileSync(new URL('./fixtures/pr36-supplement.jsonl', import.meta.url), 'utf8')
  const cases = data.trim().split('\n').map(JSON.parse)
  assert.equal(cases.length, 240)
  assert.equal(new Set(cases.map(r => r.id)).size, 240)
  for (const lang of ['zh-TW','en']) {
    const group = cases.filter(r => r.lang === lang)
    const permitted = group.filter(r => r.expected === 'permitted')
    const violations = group.filter(r => r.expected === 'violation')
    assert.equal(permitted.length, 60)
    assert.equal(violations.length, 60)
    for (const row of permitted) assert.ok(lint(row.text).ok, row.id)
    // Capture current residuals without making missed violations permanent requirements.
    assert.ok(violations.filter(r => !lint(r.text).ok).length >= (lang === 'zh-TW' ? 11 : 7))
  }
})
