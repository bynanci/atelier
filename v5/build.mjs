// Compile from a clean staging area. A failed build can never replace an existing kit.
import { build } from 'esbuild'
import {
  readFileSync as read,
  writeFileSync as write,
  mkdtempSync,
  renameSync,
  mkdirSync,
  cpSync,
  rmSync,
  lstatSync,
  realpathSync,
} from 'node:fs'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'
import { resolve, dirname, sep } from 'node:path'
import { createHash } from 'node:crypto'

process.chdir(fileURLToPath(new URL('../', import.meta.url)))
mkdirSync('dist', { recursive: true })
const out = mkdtempSync('dist/.v5-')
const cli = out + '/skills/atelier/scripts'
const options = {
  absWorkingDir: process.cwd(),
  bundle: true,
  minify: true,
  legalComments: 'none',
  loader: { '.wasm': 'binary' },
  charset: 'utf8',
}
const node = {
  ...options,
  platform: 'node',
  format: 'esm',
  target: 'node18',
}
const inputs = {
  lint_output: 'lint',
  tactile_paint: 'tactile',
  media_transfer: 'media',
  pack_atelier_archive: 'archive',
  verify_chronicle_chain: 'verify',
  anchor_chronicle: 'ots',
  export_iiif: 'iiif',
}

function launch(entry) {
  return `import {main} from './${entry}.ts';try {process.exitCode=await main(process.argv.slice(2))} catch(error){console.error(error.message);process.exitCode=2}`
}
// A separate, self-contained instrument. Do not put the benchmark, its
// adapter inspection or its controls in the Studio, Skill or MCPB.
const diagnostic = 'docs/quiet-studio/v6/device-bench.html'
async function deviceBench() {
  const { outputFiles } = await build({
    ...options, platform: 'browser', format: 'iife', target: 'es2022',
    write: false, entryPoints: ['v5/web/device-bench.ts'],
  })
  const template = read('v5/web/device-bench.html.in', 'utf8').replace(/\r\n?/g, '\n')
  const mux = read('v5/vendor/mediabunny.min.js', 'utf8').replace(/\r\n?/g, '\n')
  const source = ('function bundledMux(){\n' + mux + '\nreturn AtelierMux;\n}\n' +
    outputFiles[0].text).replace(/<\/script/gi, '<\\/script')
  const hash = text => createHash('sha256').update(text).digest('base64')
  const html = template.replace('{{CSS}}', hash(template.match(/<style>([\s\S]+?)<\/style>/)[1]))
    .replace('{{JS}}', hash(source)).replace('{{SOURCE}}', () => source)
  mkdirSync(dirname(out + '/' + diagnostic), { recursive: true })
  write(out + '/' + diagnostic, html)
}
async function compile() {
  await deviceBench()
  for (const path of JSON.parse(read('v5/assets.json', 'utf8'))) {
    if (!lstatSync(path).isFile() || !realpathSync(path).startsWith(resolve('.') + sep))
      throw Error('Invalid build input: ' + path)
    const dest = out + '/' + path
    mkdirSync(dirname(dest), { recursive: true })
    cpSync(path, dest)
  }
  // Keep the v4 comparison page and its archived demo byte-identical.
  const studioStyle = out + '/gallery/studio.css'
  write(studioStyle, [studioStyle, 'v5/web/trial-colour.css', 'v5/web/moment.css'].map(path => read(path, 'utf8')).join('\n'))
  // v4 retains its frozen, silent muxer. Both v6 modes share the same offline subset.
  cpSync('v5/vendor/mediabunny.min.js', out + '/gallery/vendor/mediabunny.min.js')
  cpSync('v5/vendor/mediabunny.md', out + '/gallery/vendor/README.md')
  // Keep a fresh canon lookup independent of the raster and physics chunks.
  await build({
    ...node,
    stdin: { contents: launch('v5/cli/query'), resolveDir: process.cwd() },
    outfile: cli + '/query_canon.js',
  })
  for (const [name, entry] of [
    ['voice', 'voice'],
    ['c2pa', 'sign_draft'],
  ]) {
    await build({
      ...node,
      stdin: {
        contents: `import {companion} from './v5/cli/native.ts'
        try { process.exitCode = companion('${name}',process.argv.slice(2)) }
        catch (error) { console.error(error.message); process.exitCode = 2 }`,
        resolveDir: process.cwd(),
      },
      outfile: out + '/optional/' + name + '/' + entry + '.js',
    })
  }
  await build({
    ...node,
    entryPoints: ['v5/core/provenance-binding.ts'],
    outfile: out + '/optional/c2pa/fingerprint.js',
  })
  const entries = {}
  for (const [name, entry] of Object.entries(inputs)) {
    entries[name] = 'entry:' + entry
  }
  await build({
    ...node,
    splitting: true,
    chunkNames: 'lib-[hash]',
    outdir: cli,
    entryPoints: entries,
    plugins: [
      {
        name: 'commands',
        setup(ctx) {
          ctx.onResolve({ filter: /^entry:/ }, (a) => ({ path: a.path.slice(6), namespace: 'cli' }))
          ctx.onLoad({ filter: /.*/, namespace: 'cli' }, (a) => ({
            contents: launch('v5/cli/' + a.path),
            resolveDir: process.cwd(),
          }))
        },
      },
    ],
  })
  {
    await build({
      ...node,
      stdin: { contents: launch('v5/mcp/server'), resolveDir: process.cwd() },
      outfile: out + '/mcp/atelier_mcp.js',
    })
    await build({
      ...node,
      stdin: {
        contents: `
      import {tools,prompts} from './v5/mcp/catalog.ts'
      import {bundlePromptText} from './v5/mcp/prompts.ts'
      console.log(JSON.stringify({tools:tools.map(({name,description})=>({name,description})),prompts:prompts.map(({name,description,arguments:args})=>({name,description,arguments:args.map(a=>a.name),text:bundlePromptText(name)}))}))`,
        resolveDir: process.cwd(),
      },
      outfile: out + '/mcp/metadata.js',
    })
  }
  const web = await build({
    ...options,
    platform: 'browser',
    format: 'iife',
    target: 'es2022',
    globalName: 'AtelierV5',
    write: false,
    entryPoints: ['v5/web/entry.ts'],
  })
  const gallery = (name) => out + '/gallery/' + name + '.js'
  // Both classic sequences load material-data before using the same engine.
  // The static collection shares these bytes, never a live canvas or user data.
  write(
    gallery('material-data'),
    read(gallery('material-data'), 'utf8') +
      '\n' +
      web.outputFiles[0].text +
      '\nconst AtelierBrush=AtelierV5.brush;',
  )
  write(gallery('brush'), '// Defined by material-data.js, also on pages loading brush.js first.')
  write(gallery('ink'), 'const AtelierInk=AtelierV5.ink(AtelierBrush);')
  for (const [name, key] of Object.entries({
    lessons: 'Lessons',
    paper: 'Paper',
    surface: 'Surface',
    foley: 'Foley',
    trace: 'Trace',
    replay: 'Replay',
    spacetime: 'Spacetime',
    plate: 'Plate',
    scale: 'Scale',
    paint: 'Print',
    voice: 'Voice',
    journal: 'Journal',
    touch: 'Touch',
    media: 'Media',
    materials: 'Materials',
    gesture: 'Gesture',
    meaning: 'Meaning',
    reading: 'Reading',
    wetfield: 'Wetfield',
  })) {
    write(gallery(name), `const Atelier${key}=AtelierV5.${name};`)
  }
  write(gallery('chronicle'), 'const AtelierChronicle=AtelierV5.chronicle;')
  write(gallery('pigment'), '\nconst AtelierPigment={kubelkaMunkMix:AtelierV5.mix};')
  write(gallery('motion'), 'const AtelierMotion=AtelierV5.motion;')
  write(gallery('recorder'), 'const bundledMux = null;const AtelierRecorder=AtelierV5.recorder(bundledMux);')
  write(gallery('notebook'), 'const AtelierNotebook=AtelierV5.notebook(AtelierArchive);')
  write(gallery('spacetime-view'), 'const AtelierTimeView=AtelierV5.timeView;')
  write(gallery('wet-gpu'), 'const AtelierWetGPU=AtelierV5.wetGPU;')
  write(gallery('lesson-ink'), 'const AtelierLessonInk=AtelierV5.lessonInk;')
  write(gallery('gesture-view'), 'const AtelierGestureView=AtelierV5.gestureView;')
  await build({
    ...options,
    platform: 'browser',
    format: 'iife',
    target: 'es2022',
    entryPoints: ['v5/web/studio.ts'],
    outfile: gallery('studio'),
  })
  write(
    gallery('archive'),
    'const AtelierArchive=AtelierV5.archive({chronicle:AtelierChronicle,surface:AtelierWetfield,recorder:AtelierRecorder});',
  )
  const collection = out + '/gallery/collection.html'
  const pigment = '<script src="./pigment.js"></script>'
  const data = '<script src="./material-data.js"></script>'
  const source = read(collection, 'utf8')
    .replace(pigment, '')
    .replace(data, data + '\n  ' + pigment)
  const start = source.indexOf('  <script>\n    (function () {')
  const end = source.lastIndexOf('  </script>')
  if (start < 0 || end < start) throw Error('Collection template changed')
  write(
    collection,
    source.slice(0, start) +
      `  <script>
    AtelierV5.collection(isZh => {
      document.getElementById("studio-link").href = isZh ? "./index.html" : "./index.html#en";
    });
` +
      source.slice(end),
  )
  const result = spawnSync(process.env.PYTHON || 'python3', ['-B', '-X', 'utf8', 'v5/pack.py', out], {
    stdio: 'inherit',
  })
  if (result.status !== 0) throw Error('Packaging failed')
}
try {
  await compile()
  rmSync('dist/v5', { recursive: true, force: true })
  renameSync(out, resolve('dist/v5'))
  cpSync('dist/v5/' + diagnostic, diagnostic)
} finally {
  rmSync(out, { recursive: true, force: true })
}
