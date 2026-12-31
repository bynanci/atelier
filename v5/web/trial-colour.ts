/** A private swatch. Nothing is applied to an existing mark or a background. */
declare const AtelierV5: Pick<typeof import('../core/engine.js'), 'mix' | 'glaze'>

export function trialColour(brush: HTMLElement, before: HTMLElement, zh: () => boolean) {
  const t = (a:string, b:string) => zh() ? a : b
  const open = document.createElement('button')
  open.id = 'trial-colour'
  open.type = 'button'
  open.setAttribute('aria-haspopup', 'dialog')
  brush.insertBefore(open, before)
  let selected = '', a = '#1b3a8a', b = '#e8c547', fraction = 0.5, mode = 'mix'
  function refresh() {
    open.textContent = t('光譜試色', 'Try pigments')
    open.setAttribute('aria-label', open.textContent + (selected ? ' ' + selected : ''))
    open.style.setProperty('--trial', selected || 'transparent')
    open.setAttribute('aria-pressed', String(!!selected))
  }
  open.onclick = () => {
    const dialog = document.createElement('dialog')
    dialog.id = 'trial-sheet'
    dialog.setAttribute('aria-labelledby','trial-title')
    dialog.innerHTML = `
      <h2 id="trial-title">${t('光譜試色', 'Try pigments')}</h2>
      <p>${t('試試兩種顏料。調好的顏色從下一筆開始。','Mix two pigments. The new colour starts with your next stroke.')}</p>
      <div class="trial-pair">
        <label>${t('底色','Base')}<input type="color" value="${a}"></label>
        <label>${t('顏料','Pigment')}<input type="color" value="${b}"></label>
      </div>
      <label>${t('方法','Method')}<select>
        <option value="mix">${t('混色 · 38 波段','Mix · 38 bands')}</option>
        <option value="glaze">${t('透明罩染','Transparent glaze')}</option>
      </select></label>
      <div class="trial-ramp" aria-hidden="true"></div>
      <label class="trial-amount"><span></span><input type="range" min="0" max="100" value="${Math.round(fraction * 100)}"></label>
      <output></output>
      <div class="trial-actions"><button type="button">${t('取消','Cancel')}</button>
        <button type="button" class="primary">${t('下一筆用這個顏色','Use for next stroke')}</button></div>`
    const [base, pigment, amount] = dialog.querySelectorAll('input')
    const method = dialog.querySelector('select')!
    method.value = mode
    const output = dialog.querySelector('output')!
    const ramp = dialog.querySelector<HTMLElement>('.trial-ramp')!
    const [cancel, apply] = dialog.querySelectorAll('button')
    const paint = (v:number) => (method.value === 'mix'
      ? AtelierV5.mix(base.value, pigment.value, v)
      : AtelierV5.glaze(base.value, pigment.value, 2*v)).toUpperCase()
    function preview() {
      const v = amount.valueAsNumber / 100
      const label = method.value === 'mix' ? t('顏料比例','Pigment') + ' ' + amount.value + '%'
        : t('厚度','Thickness') + ' ' + (2*v).toFixed(2)
      dialog.querySelector('span')!.textContent = label
      ramp.replaceChildren(...Array.from({length: 11}, (_, k) => {
        const sample = document.createElement('i')
        sample.style.backgroundColor = paint(k/10)
        return sample
      }))
      output.value = paint(v)
      output.style.setProperty('--trial', output.value)
    }
    dialog.oninput = preview
    cancel.onclick = () => dialog.close()
    apply.onclick = () => {
      selected = paint(amount.valueAsNumber/100)
      a = base.value
      b = pigment.value
      mode = method.value
      fraction = amount.valueAsNumber/100
      brush.querySelectorAll('.swatch').forEach(el => el.setAttribute('aria-pressed','false'))
      refresh()
      dialog.close()
    }
    dialog.onclose = () => dialog.remove()
    document.body.append(dialog)
    preview()
    dialog.showModal()
  }
  refresh()
  return {refresh, clear() { selected = ''; refresh() }, active: () => selected, open}
}
