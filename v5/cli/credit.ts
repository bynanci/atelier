import { canon } from '../core/files.js'
import { normalize } from './scope.js'
import { cities } from './rules.js'

type Work = {
  id: string
  title: string
  artist: string
  year: string
  collection: string
  rights?: { object_id?: string }
}
type Mention = { w: Work; start: number; end: number }
type Index = { w: Work; pattern: RegExp }[]
const split = (s: string) => normalize(s).split(/[()/]/).map(x => x.trim()).filter(Boolean)
const escape = (term: string) => term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const termPattern = (term: string) => {
  const escaped = escape(term)
  return /\p{Script=Latin}/u.test(term)
    ? '(?<![\\p{Script=Latin}\\d_])' + escaped + '(?![\\p{Script=Latin}\\d_])'
    : escaped
}
export function artistPattern(artist: string) {
  const terms = split(artist).filter(n => n.length >= 2)
  for (const term of [...terms]) {
    // Avoid treating an everyday first name, title or particle as a citation.
    const surname = term.match(/(?:van Gogh|de La Tour|[\p{Script=Latin}-]{4,})$/u)?.[0]
    if (surname && !/^(?:John|Elder)$/i.test(surname)) terms.push(surname)
    const local = term.split('・').at(-1)
    if (local && /^\p{Script=Han}{2,}$/u.test(local)) terms.push(local)
  }
  return [...new Set(terms)].map(termPattern).join('|')
}

let lookup: Index | undefined
function index() {
  return lookup ??= canon().map((w: Work) => {
    const titles = split(w.title).filter(n => n.length >= 4)
    // Single common words such as "Moonlight" need a title marker.
    const aliases = titles.map(term => /^[\p{Script=Latin}]+$/u.test(term)
      ? '(?<=[*《])' + termPattern(term) : termPattern(term))
    const pattern = new RegExp([termPattern(w.id), artistPattern(w.artist), ...aliases].join('|'), 'giu')
    return { w, pattern }
  })
}

export function credits(text: string) {
  const found: Mention[] = []
  for (const { w, pattern } of index()) {
    for (const match of text.matchAll(pattern)) {
      const end = match.index! + match[0].length
      // The digitizing foundation bears the artist's name (Chen Cheng-po).
      if (/^(?:文化基金會|\s+Cultural Foundation\b)/i.test(text.slice(end, end + 24))) continue
      found.push({ w, start: match.index!, end })
    }
  }
  found.sort((a,b) => a.start - b.start || b.end - a.end)
  const mentions: Mention[] = []
  const divider = /[\r\n;。!?|]/
  for (const hit of found) {
    const last = mentions.at(-1)
    if (last && hit.start < last.end) continue
    if (last?.w.id === hit.w.id && hit.start - last.start < 150 &&
        !divider.test(text.slice(last.end, hit.start))) {
      last.end = hit.end
      continue
    }
    mentions.push(hit)
  }
  const works = [...new Set(mentions.map(m => m.w.id))]
  const missing = new Map<Work, Set<string>>()
  if (works.length <= 3) for (const [i,{w,start,end}] of mentions.entries()) {
    // One window per mention. A neighbour owns its trailing credit even if
    // both works have the same museum or year and share a line.
    const previous = mentions[i - 1]
    const left = text.slice(Math.max(0, start - 80, previous?.end ?? 0), start).split(divider)
    const before = previous && left.length === 1 ? '' : left.at(-1)!
    const after = text.slice(end, Math.min(end + 260, mentions[i+1]?.start ?? Infinity)).split(divider)[0]
    const label = text.slice(start, end).replaceAll(new RegExp(escape(w.id), 'ig'), ' ')
    const area = (before + label + after).toLowerCase()
    const year = w.year.match(/\d{3,4}/)?.[0]
    const names = normalize(w.collection).toLowerCase().split(/[,、;\/()]/)
      .map(s => s.trim()).filter(s => s.length >= 3 && !cities.has(s))
    if (w.rights?.object_id) names.push(normalize(w.rights.object_id).toLowerCase())
    const absent = missing.get(w) ?? new Set<string>()
    if (year ? !new RegExp('(?<![0-9])' + year + '(?![0-9])').test(area)
             : !area.includes(w.year.toLowerCase())) absent.add(`year (${w.year})`)
    if (!names.some(n => new RegExp(termPattern(n), 'iu').test(area)))
      absent.add(`collection (${w.collection}) or object_id (${w.rights?.object_id ?? ''})`)
    if (absent.size) missing.set(w, absent)
  }
  return { works, missing }
}
