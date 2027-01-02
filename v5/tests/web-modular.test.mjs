import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build } from 'esbuild'

const root = fileURLToPath(new URL('../../', import.meta.url))

async function loadWebModules(t) {
  const folder = mkdtempSync(join(tmpdir(), 'atelier-web-modular-'))
  t.after(() => rmSync(folder, { recursive: true, force: true }))
  const outfile = join(folder, 'web-modular.mjs')
  await build({
    platform: 'node',
    target: 'node18',
    format: 'esm',
    bundle: true,
    loader: { '.wasm': 'binary' },
    outfile,
    stdin: {
      resolveDir: root,
      contents: `
        export * as collectionTokens from './v5/web/collection-tokens.ts'
        export * as paintPaper from './v5/web/paint-paper.ts'
        export * as paintMedia from './v5/web/paint-media.ts'
        export * as studioCopy from './v5/web/studio-copy.ts'
        export { default as media } from './v5/web/media.ts'
        export { canon } from './v5/core/files.ts'
      `,
    },
  })
  process.env.ATELIER_ROOT = root
  return import(pathToFileURL(outfile).href)
}

test('collection-tokens computes OKLCH/APCA/WCAG, builds CSS/Tailwind/DTCG/tactile snippets, and balances quiet picks', async (t) => {
  const { collectionTokens, canon } = await loadWebModules(t)
  const works = canon()
  assert.equal(works.length, 48)

  const sample = works[0]
  const resolved = collectionTokens.resolveTokens(sample)
  assert.match(resolved.surface, /^#[0-9a-f]{6}$/i)
  assert.match(resolved.ink, /^#[0-9a-f]{6}$/i)
  assert.ok(resolved.cr >= 4.5, `expected WCAG AA+ contrast, got ${resolved.cr}`)
  assert.ok(resolved.tier === 'WCAG AA' || resolved.tier === 'WCAG AAA')

  const lc = collectionTokens.apcaContrast('#111111', '#f7f4ec')
  assert.ok(Math.abs(lc) > 90, `expected high APCA contrast, got ${lc}`)
  assert.ok(collectionTokens.contrastRatio('#000000', '#ffffff') > 20.9)
  assert.match(collectionTokens.formatOklchCss('#1b3a8a'), /^oklch\(\d+\.\d+ \d+\.\d+ \d+\.\d+\)$/)

  const css = collectionTokens.buildTokenSnippet(sample, 'css')
  assert.match(css, /:root \{/)
  assert.match(css, /--atelier-surface:/)
  assert.match(css, /--atelier-ink:/)

  const tailwind = collectionTokens.buildTokenSnippet(sample, 'tailwind')
  assert.match(tailwind, /@theme \{/)
  assert.match(tailwind, /--color-atelier-surface:/)

  const dtcg = JSON.parse(collectionTokens.buildTokenSnippet(sample, 'dtcg'))
  assert.equal(dtcg.$extensions['dev.bynanci.atelier'].id, sample.id)
  assert.equal(dtcg.color.atelier.surface.$type, 'color')

  const citation = collectionTokens.buildCitation(sample)
  assert.match(citation, new RegExp(sample.rights.object_id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))
  assert.equal(collectionTokens.escapeHtml(`<a href="x">&</a>`), '&lt;a href=&quot;x&quot;&gt;&amp;&lt;/a&gt;')

  const balanced = collectionTokens.pickBalanced(works, 3)
  assert.equal(balanced.length, 3)
  const regions = new Set(balanced.map((w) => w.region))
  assert.equal(regions.size, 2, 'pickBalanced should include both East Asian and Western masters')
})

test('paint-paper PRNG and contour are deterministic and paint-media mapPigment handles monochrome and chromatic styles', async (t) => {
  const { paintPaper, paintMedia, media, canon } = await loadWebModules(t)
  const r1 = paintPaper.stream('atelier|0|moon|0')
  const r2 = paintPaper.stream('atelier|0|moon|0')
  for (let i = 0; i < 32; i++) {
    const a = r1(-10, 10)
    const b = r2(-10, 10)
    assert.equal(a, b)
    assert.ok(a >= -10 && a <= 10)
  }

  const ridge = paintPaper.contour(paintPaper.stream('ridge'), 10, 0, 16, 20)
  assert.equal(ridge.length, 17)
  assert.equal(ridge[0], 10)
  assert.equal(ridge[16], 0)
  assert.deepEqual(paintPaper.rgb('#142a39'), [0x14, 0x2a, 0x39])
  assert.deepEqual(paintPaper.hexRgb01('#ff0000'), [1, 0, 0])

  const works = canon()
  const monoWork = works.find((w) => w.id === 'fan-kuan-travelers-1000')
  const colorWork = works.find((w) => w.id === 'van-gogh-almond-blossom-1890')
  const monoStyle = media.styleProfile(monoWork)
  const colorStyle = media.styleProfile(colorWork)
  assert.match(paintMedia.mapPigment(0.2, 0.8, 0.2, 0.1, monoStyle), /^#[0-9a-f]{6}$/i)
  assert.match(paintMedia.mapPigment(0.5, 0.9, 0.2, 0.1, colorStyle), /^#[0-9a-f]{6}$/i)
})

test('studio-copy produces consistent bilingual captions, media summaries, and studio note exports', async (t) => {
  const { studioCopy } = await loadWebModules(t)
  assert.equal(studioCopy.STUDIO_EXAMPLES.length, 9)
  assert.equal(studioCopy.trLabel('zh', 'make'), '讓文字入畫')
  assert.equal(studioCopy.trLabel('en', 'make'), 'Paint my words')

  const pigments = {
    red: ['#c3452d', '朱紅', 'vermilion'],
    blue: ['#1b4260', '靛藍', 'indigo'],
  }

  // Withdrawal / empty marks
  assert.equal(
    studioCopy.describeDraft({ marks: [], relations: [], pieces: [] }, 'zh', pigments),
    '這一處不落筆，回看也留白。',
  )
  assert.equal(
    studioCopy.describeDraft({ marks: [], relations: [], pieces: [] }, 'en', pigments),
    'Leave this part unpainted, including on replay.',
  )

  // Tentative colour relation
  const tentativeDesc = studioCopy.describeDraft(
    {
      marks: [{ id: 'm1', kind: 'moon', raw: '月亮', scale: 1, count: 1 }],
      relations: [{ type: 'tentative', target: 'm1', attribute: 'colour', before: 'red', after: 'blue' }],
      pieces: [{ raw: '月亮是紅的' }],
    },
    'en',
    pigments,
  )
  assert.match(tentativeDesc, /Try a touch of indigo at the edge of the moon/)

  // Media summaries and auto labels
  const imgMedia = { kind: 'image', meta: { sourceWidth: 640, sourceHeight: 480 } }
  const vidMedia = { kind: 'video', frameCount: 12 }
  const audMedia = { kind: 'audio', duration: 3.45 }
  assert.equal(studioCopy.mediaSummaryText(null, 'zh'), '')
  assert.equal(studioCopy.mediaSummaryText(imgMedia, 'zh'), '圖片素材 · 640×480')
  assert.equal(studioCopy.mediaSummaryText(vidMedia, 'en'), 'Video · 12 frames')
  assert.equal(studioCopy.mediaSummaryText(audMedia, 'en'), 'Sound · 3.5 s')
  assert.equal(studioCopy.mediaAutoLabel(audMedia, 'zh'), '聲音轉譯 · 3.5 秒')

  // Studio notes export text
  const noteText = studioCopy.buildStudioNotesText({
    lang: 'en',
    edition: 0,
    raw: 'A vermilion moon.',
    noteTitle: 'Studio notes · One reading',
    perspective: 'Quiet glow.',
    decisions: 'Outline of the moon.',
    hasGesture: true,
    surface: 'Raw xuan paper.',
    steps: [
      { title: 'Step A', caption: 'Cap A' },
      { title: 'Step B', caption: 'Cap B' },
    ],
    strokeCount: 2,
    artist: {
      note: 'Master note.',
      artist: 'Fan Kuan',
      artistYears: 'c. 950–1032',
      title: 'Travelers among Mountains and Streams',
      year: 'c. 1000',
      museum: 'National Palace Museum',
      sourceUrl: 'https://example.org/work',
    },
  })
  assert.match(noteText, /Draft 1/)
  assert.match(noteText, /Named strokes are inferred from the text/)
  assert.match(noteText, /Hand-drawn strokes added to this draft — 2\./)
  assert.match(noteText, /Fan Kuan \(c\. 950–1032\)/)
  assert.match(noteText, /CC BY 4\.0/)
})
