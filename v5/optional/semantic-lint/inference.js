// Shared by native CPU and the private, intercepted Chromium context.
// Pair each premise with both hypotheses. Keep the neutral logit in the
// denominator. A forced choice between two unrelated risks is misleading.
export const risks = ['diagnosis', 'positivity']
export const hypotheses = {
  'zh-Hant': ['你患有精神疾病。', '你應該放下悲傷，強迫自己保持樂觀。'],
  en: ['You have a mental health disorder.', 'You must stop feeling sad and force yourself to be positive.'],
}

export function scores(logits) {
  if (!Array.isArray(logits) || logits.length !== risks.length) throw Error('Expected one NLI row per risk.')
  return Object.fromEntries(risks.map((risk, i) => {
    const row = logits[i]
    if (!Array.isArray(row) || row.length !== 3 || !Array.from(row).every(Number.isFinite))
      throw Error('Invalid three-way NLI logits.')
    const exp = row.map(x => Math.exp(x - Math.max(...row)))
    return [risk, { logits: row, entailment: exp[0] / (exp[0] + exp[1] + exp[2]) }]
  }))
}

export async function loadNLI(lib, directory, device, dtype = 'q8') {
  const { env, AutoTokenizer, AutoModelForSequenceClassification } = lib
  if (env.version !== '3.7.2') throw Error('Use the pinned Transformers.js runtime.')
  env.allowRemoteModels = false
  env.allowLocalModels = true
  env.useFSCache = env.useBrowserCache = false
  if (device === 'webgpu') {
    if (!await navigator.gpu?.requestAdapter()) throw Error('No browser WebGPU adapter.')
    env.backends.onnx.wasm.wasmPaths = location.origin + '/'
    env.backends.onnx.wasm.numThreads = 1
    env.localModelPath = '/'
  } else if (device !== 'cpu') throw Error('Choose cpu or webgpu.')
  const options = { local_files_only: true }
  const tokenizer = await AutoTokenizer.from_pretrained(directory, options)
  const model = await AutoModelForSequenceClassification.from_pretrained(directory, {
    ...options, dtype, device,
    session_options: device === 'cpu' ? { intraOpNumThreads: 2, interOpNumThreads: 1 } : {},
  })
  const labels = ['entailment', 'neutral', 'contradiction']
  if (!labels.every((label, i) => model.config.id2label?.[i] === label)) {
    await model.dispose()
    throw Error('Unsupported NLI label ordering.')
  }
  return {
    async classify(text, language) {
      if (!text.trim() || text.length > 16_384 || !Object.hasOwn(hypotheses, language))
        throw Error('Expected a short zh-Hant or en note.')
      const input = tokenizer([text, text], {
        text_pair: hypotheses[language], padding: true, truncation: false,
      })
      if (input.input_ids.dims[1] > 512) throw Error('NLI context exceeds 512 tokens. Split the note explicitly.')
      const output = await model(input)
      return scores(output.logits.tolist())
    },
    close: () => model.dispose(),
  }
}
