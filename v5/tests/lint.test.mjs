import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { buildSync } from 'esbuild'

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

test('all 48 credits retain a supported year or period and collection', () => {
  const catalog = JSON.parse(readFileSync(new URL('../../skills/atelier/references/canon.json', import.meta.url)))
  const failures = []
  for (const item of catalog) {
    const text = [item.artist, item.title, item.year, item.collection].join(' ')
    if (!lint(text).ok) failures.push(item.id)
  }
  assert.deepEqual(failures, [])
})
