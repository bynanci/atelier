/** Use the Web backend, not onnxruntime-node (which has no WebGPU EP).
 * No server, service workers, persistent profile or external requests. */
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

export async function browserNLI(model, files, testArgs = []) {
  const { chromium } = await import('playwright-core')
  const dist = dirname(createRequire(import.meta.url).resolve('@huggingface/transformers'))
  const assets = new Map(Object.keys(files).map(file => ['/model/' + file, join(model, file)]))
  for (const file of ['transformers.min.js', 'ort-wasm-simd-threaded.jsep.mjs', 'ort-wasm-simd-threaded.jsep.wasm'])
    assets.set('/' + file, join(dist, file))
  assets.set('/inference.js', fileURLToPath(new URL('./inference.js', import.meta.url)))
  const weightPath = '/model/onnx/model_quantized.onnx'
  const weights = readFileSync(assets.get(weightPath))
  assets.delete(weightPath)
  const origin = 'https://atelier.invalid'
  const browser = await chromium.launch({
    headless: true, executablePath: process.env.ATELIER_CHROMIUM || undefined,
    args: ['--disable-background-networking', ...testArgs],
  })
  try {
    const context = await browser.newContext({ serviceWorkers: 'block', offline: true })
    let unexpected = false
    await context.route('**/*', async route => {
      const url = new URL(route.request().url())
      if (url.origin !== origin || route.request().method() !== 'GET' || url.search) {
        unexpected = true
        return route.abort()
      }
      if (url.pathname === '/') return route.fulfill({
        contentType: 'text/html', body: '<!doctype html><title>Atelier local inference</title>',
        headers: { 'Content-Security-Policy': "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self'; worker-src 'none'" },
      })
      const path = assets.get(url.pathname)
      if (!path) { unexpected = true; return route.abort() }
      return route.fulfill({ path })
    })
    const page = await context.newPage()
    // Entire ONNX bodies exceed Chromium's DevTools message limit in base64.
    // The in-memory cache receives only this verified file, in bounded chunks.
    await page.exposeFunction('readWeights', start => {
      if (!Number.isSafeInteger(start) || start < 0 || start >= weights.length) throw Error('Invalid model offset.')
      return weights.subarray(start, start + 2 ** 20).toString('base64')
    })
    const info = await page.evaluate(() => navigator.userAgent)
    await page.goto(origin)
    const adapter = await page.evaluate(async ({ weightPath, length }) => {
      const gpu = await navigator.gpu?.requestAdapter()
      if (!gpu) throw Error('No WebGPU adapter. Choose cpu explicitly.')
      const details = gpu.info
      const submit = GPUQueue.prototype.submit
      globalThis.submissions = 0
      GPUQueue.prototype.submit = function (...args) {
        const result = submit.apply(this, args)
        globalThis.submissions++
        return result
      }
      const { loadNLI } = await import('/inference.js')
      const lib = await import('/transformers.min.js')
      lib.env.useCustomCache = true
      lib.env.customCache = {
        async match(name) {
          if (name !== weightPath) return undefined
          const blob = new Uint8Array(length)
          for (let offset = 0; offset < length; offset += 2 ** 20) {
            const data = atob(await globalThis.readWeights(offset))
            for (let i = 0; i < data.length; i++) blob[offset+i] = data.charCodeAt(i)
          }
          return new Response(blob, { headers: { 'Content-Length': String(length) } })
        },
        async put() {},
      }
      globalThis.nli = await loadNLI(lib, 'model', 'webgpu')
      return { vendor: details?.vendor, architecture: details?.architecture, fallback: details?.isFallbackAdapter }
    }, { weightPath, length: weights.length })
    if (unexpected) throw Error('Rejected unexpected model resource.')
    return {
      runtime: { browser: info, adapter },
      async classify(text, language) {
        const result = await page.evaluate(async ([note, lang]) => {
          const start = globalThis.submissions
          const output = await globalThis.nli.classify(note, lang)
          if (globalThis.submissions <= start) throw Error('Requested WebGPU but observed no GPU submissions.')
          return output
        }, [text, language])
        if (unexpected) throw Error('Rejected unexpected model resource.')
        return result
      },
      close: () => browser.close(),
    }
  } catch (error) {
    await browser.close()
    throw error
  }
}
