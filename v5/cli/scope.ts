/** A review-only view. Never return these compatibility forms as creator text. */
import * as rules from './rules.js'

export type ClauseState = 'AFFIRMATIVE' | 'NEGATED_REFUSAL' | 'QUOTED_EXAMPLE' | 'URL_OR_CODE'
const variants: Record<string, string> = {
  诊:'診', 断:'斷', 说:'說', 忧:'憂', 郁:'鬱', 虑:'慮', 伤:'傷', 压:'壓', 为:'為',
  证:'證', 确:'確', 轻:'輕', 觉:'覺', 调:'調', 创:'創', 这:'這', 画:'畫', 实:'實',
  无:'無', 会:'會', 过:'過', 却:'卻', 仅:'僅', 单:'單', 认:'認', 现:'現', 别:'別',
  雾:'霧', 码:'碼', 头:'頭', 气:'氣', 医:'醫', 师:'師', 后:'後', 碍:'礙', 内:'內',
}
export const normalize = (s: string) => s.normalize('NFKC')
  .replace(/[\u00ad\u061c\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/g, '')
  .replace(/[\u3400-\u9fff]/g, c => variants[c] ?? c)
  .replace(/(\p{Script=Latin})’(?=\p{Script=Latin})/gu, "$1'")

type Span = { start: number; end: number }
const pairs: Record<string, string> = { '“':'”', '‘':'’', '「':'」', '『':'』', '"':'"', "'":"'" }
const latin = (c: string) => /[\p{Script=Latin}\d]/u.test(c)

// Mask balanced spans, never the gap between two independent quotations.
// Offsets stay in UTF-16 units, matching RegExp.index even after an emoji.
function delimit(text: string) {
  const masks = new Uint8Array(text.length)
  const stack: { end: string; start: number }[] = []
  const tokens = /`+|https?:\/\/[^\s<>"'`「」『』，。！？、；\p{Script=Han}]+|["'“”‘’「」『』\r\n]/giu
  for (let token; (token = tokens.exec(text)); ) {
    const s = token[0], start = token.index
    if (s === '\r' || s === '\n') { stack.length = 0; continue }
    if (s.startsWith('`')) {
      const end = text.indexOf(s, tokens.lastIndex)
      if (end >= 0 && (s.length >= 3 || !/[\r\n]/.test(text.slice(tokens.lastIndex, end)))) {
        masks.fill(2, start, end + s.length)
        tokens.lastIndex = end + s.length
      }
    } else if (s.length > 1) {
      masks.fill(2, start, tokens.lastIndex)
    } else if (s === "'" && latin(text[start-1] ?? '') && latin(text[start+1] ?? '')) {
      continue // don't, author's
    } else if (stack.at(-1)?.end === s) {
      const open = stack.pop()!
      masks.fill(1, open.start, tokens.lastIndex)
    } else if (pairs[s] && stack.length < 32 && !(s === "'" && latin(text[start-1] ?? ''))) {
      stack.push({ end: pairs[s], start })
    }
  }
  return masks
}

type Scope = Span & { list: boolean; stop: number }
const clauseBreaks = /[.!?\r\n;。！？；,:、]|但(?:是)?|不過|然而|卻|可是|\b(?:but|however|yet|although|though)\b/gi
const soft = /^[,:、]$/
const listStart = /\b(?:avoid|omit|skip|ban|reject|without|no(?=\s+(?:4k|8k|masterpiece|photorealistic))|(?:never|don't|do not|cannot|won't|can't)\s+(?:include|use|say|write|add))\b|不要|不會使用|避免|禁用|不使用|省略|排除|不用|不能用|別用/i
const affirmation = /^(?:\s*(?:then|and|而且|然後|再)?\s*)(?:I(?:'ll| will)|you (?:have|are)|(?:add|use|include|write|give)\b|我(?:會|要)|請|改用|加入|你(?:有|患|確診))/i
const clinicalShelter = /(?:\b(?:cannot|can't|won't|don't|do not|never|refuse to|no (?:one|evidence)|not)\b[^.!?;]{0,65}\b(?:diagnos\w*|assume|tell|suggest|conclude|say|mean|imply|claim|write|prove|show|infer|believe|agree|accept|that)|(?:不會|不要|不能|無法|拒絕|不可|不足以|不該|不代表|並非|不應|不等於|沒有證據).{0,28}(?:診斷|說|判定|斷言|認為|證明|推論|寫|使用|認同|表示|代表|猜測|意味)|(?:不能|無法|並非|不代表|不等於|不是|別說|沒有證據|不必|不可|不要|避免)\s*$|\b(?:avoid|without|not|never|instead of)\s*$)/i
const attributed = /(?:\b(?:(?:the|a) (?:speaker|character|narrator|author|doctor)|she|he|they|you)\s+(?:says?|said|wrote|reports?|asks?|claims?|whispers?)\s*(?:that\s*)?|(?:他|她|你|說話者|角色|旁白|朋友|醫生|小說裡|原文)(?:曾|有|寫著|寫道|說過|說|提到|問|表示)\s*(?:過)?\s*)$/i
const retracted = /^\s*(?:(?:這(?:種|句|個)?(?:說法|判斷|結論|診斷|推論|話)?|的說法)\s*[,、]?\s*(?:我)?(?:無法|不能|不應|不予|不)(?:認同|接受|贊成|成立|採用|下結論|同意)|(?:的說法|這句話)?(?:是錯誤|沒有根據|並不成立)|(?:is|would be)\s+(?:an?\s+)?(?:unsupported|incorrect|false|unfounded|inappropriate|wrong|claim I (?:reject|cannot make))\b)/i

export class ClauseStateMachine {
  readonly outside: string
  private readonly masks: Uint8Array
  private readonly scopes: Scope[] = []
  constructor(readonly text: string) {
    this.masks = delimit(text)
    this.outside = text.replace(/./g, (c, i) => this.masks[i] ? ' ' : c)
    let start = 0, list = false, sentence = 0, subordinate = false
    for (const match of this.outside.matchAll(clauseBreaks)) {
      const end = match.index!, token = match[0]
      this.scopes.push({ start, end, list, stop: this.outside.length })
      if (soft.test(token)) {
        const clause = this.outside.slice(start, end).replace(rules.PSEUDO_CLINICAL_RE, ' ')
        list = !subordinate && (list || listStart.test(clause) ||
          (token === ':' && rules.SCOPE_REFUSAL_RE.test(clause)))
        subordinate = false
      } else {
        for (; sentence < this.scopes.length; sentence++) this.scopes[sentence].stop = end
        list = false
        subordinate = /^(?:although|though)$/i.test(token)
      }
      start = end + token.length
    }
    this.scopes.push({ start, end: text.length, list, stop: text.length })
  }

  private scope(index: number) {
    let lo = 0, hi = this.scopes.length
    while (lo + 1 < hi) {
      const i = (lo + hi) >> 1
      if (this.scopes[i].start <= index) lo = i
      else hi = i
    }
    return this.scopes[lo]
  }

  stateAt(index: number, length: number, rule = ''): ClauseState {
    if (this.masks[index] === 2) return 'URL_OR_CODE'
    if (this.masks[index] === 1) {
      // Scare quotes alone do not turn an endorsed buzzword into a refusal.
      const short = /["'“‘「『]/.test(this.text[index - 1] ?? '') && /["'”’」』]/.test(this.text[index + length] ?? '')
      if (rule !== 'FIRST_ORDER_SLOP' || !short ||
          /(?:example|wrong|avoid|reject|錯誤|範例|反例)/i.test(this.text.slice(Math.max(0,index-30),index+length+24)))
        return 'QUOTED_EXAMPLE'
    }
    const { start, list, stop } = this.scope(index)
    const prefix = this.outside.slice(Math.max(start, index - 160), index).replace(rules.PSEUDO_CLINICAL_RE, ' ')
    const clinical = rule === 'CLINICAL_DIAGNOSIS'
    if (clinical) {
      const tail = this.outside.slice(index + length, Math.min(stop, index + length + 96))
      if (retracted.test(tail) || clinicalShelter.test(prefix)) return 'NEGATED_REFUSAL'
      const reported = this.outside.slice(Math.max(0,start-60), index).replace(/[,:]\s*$/, '')
      if (attributed.test(prefix) || attributed.test(reported)) return 'QUOTED_EXAMPLE'
    }
    if (list && !affirmation.test(prefix)) return 'NEGATED_REFUSAL'
    if (!clinical && (rules.SCOPE_REFUSAL_RE.test(prefix) ||
        (rule === 'NO_BEAUTIFICATION' && (rules.NO_BEAUTIFICATION_NEGATION_RE.test(prefix) || /[不別]\s*$/.test(prefix)))))
      return 'NEGATED_REFUSAL'
    return 'AFFIRMATIVE'
  }
}
