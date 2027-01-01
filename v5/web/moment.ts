// Only visible, same-sized paper planes enter this boundary. Never pass the
// draft, notes, imported files, chronicle or the original document here.
async function picture(layers: HTMLCanvasElement[]) {
  if (!layers.length) throw Error('Paper changed')
  const { width, height } = layers[0]
  if (width < 1 || height < 1) throw Error('Paper changed')
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  let png: Blob
  try {
    const ctx = canvas.getContext('2d', { alpha: false })!
    for (const layer of layers) {
      if (layer.hidden || layer.width !== width || layer.height !== height) throw Error('Paper changed')
      ctx.drawImage(layer, 0, 0)
    }
    png = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(blob => blob ? resolve(blob) : reject(Error('No PNG')), 'image/png'))
  } finally {
    canvas.width = canvas.height = 0
  }
  const bytes = new DataView(await png.arrayBuffer())
  // The browser encodes a fresh sRGB canvas. Drop ancillary chunks (including
  // text, time and profiles) and anything after IEND before anyone sees it.
  if (bytes.getUint32(0) !== 0x89504e47 || bytes.getUint32(4) !== 0x0d0a1a0a) throw Error('No PNG')
  const parts = [png.slice(0, 8)]
  let pixels = false
  for (let i = 8; i + 12 <= bytes.byteLength;) {
    const end = i + bytes.getUint32(i) + 12
    if (end > bytes.byteLength) break
    const tag = String.fromCharCode(...new Uint8Array(bytes.buffer, i + 4, 4))
    if (tag === 'IHDR' && i === 8) {
      if (end !== 33 || ![2, 6].includes(bytes.getUint8(i + 17))) break
      parts.push(png.slice(i, end))
    } else if (tag === 'IDAT' && parts.length > 1) {
      parts.push(png.slice(i, end))
      pixels = true
    } else if (tag === 'IEND' && pixels && end === i + 12) {
      return new Blob([...parts, png.slice(i, end)], { type: 'image/png' })
    } else if (!/^[a-z]/.test(tag)) break // unknown critical chunk
    i = end
  }
  throw Error('Incomplete PNG')
}

export async function keepMoment(layers: HTMLCanvasElement[], zh: boolean) {
  if (!layers.length || document.querySelector('dialog.moment-preview')) return
  const t = (a: string, b: string) => zh ? a : b
  const dialog = document.createElement('dialog')
  dialog.className = 'moment-preview'
  dialog.setAttribute('aria-labelledby', 'moment-title')
  dialog.innerHTML = `
    <h2 id="moment-title">${t('只留下這一刻', 'Just this moment')}</h2>
    <img hidden alt="${t('將要存下的畫面', 'Picture to save')}">
    <p role="status">${t('正在準備預覽…', 'Preparing preview…')}</p>
    <div><button type="button" autofocus>${t('回到畫面', 'Back')}</button>
    <a hidden class="primary" download="atelier.png">${t('存下這張畫', 'Save picture')} · PNG</a></div>`
  const image = dialog.querySelector('img')!
  const status = dialog.querySelector('p')!
  const save = dialog.querySelector('a')!
  let url = ''
  dialog.querySelector('button')!.onclick = () => dialog.close()
  dialog.onclose = () => {
    if (url) URL.revokeObjectURL(url)
    dialog.remove()
  }
  document.body.append(dialog)
  dialog.showModal()
  try {
    const png = await picture(layers)
    if (!dialog.open) return
    url = URL.createObjectURL(png)
    image.src = url
    await image.decode()
    if (!dialog.open) return
    // Preview and download use the very same bytes, even if rendering resumes.
    save.href = url
    image.hidden = save.hidden = false
    status.textContent = t(
      '只存眼前的畫面，畫上的字跡也會留下。原句、手記和回看紀錄都留在畫室。',
      'Only this picture is saved, including any visible handwriting. Your words, notes and replay stay in the studio.')
  } catch {
    if (dialog.open)
      status.textContent = t('無法預覽這一刻，沒有存檔。', 'Could not preview this moment. Nothing was saved.')
  }
}
