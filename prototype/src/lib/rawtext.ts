import type { NewsBlock } from '../mock'

// 관리자가 붙여 넣은 원문 텍스트를 화면용 덩어리로 나눠요.
// [소제목] · "- " 목록 · "1. " 번호 목록 · "> " 인용 · 빈 줄은 문단 나눔. 나머지는 줄바꿈을 살린 문단이에요.

const BULLET = /^\s*[-•·*]\s+(.*)$/
const NUMBER = /^\s*\d+[.)]\s+(.*)$/
const HEADING = /^\s*\[([^\]]{1,60})\]\s*$/
const QUOTE = /^\s*>\s?(.*)$/

export function parseRawText(text: string): NewsBlock[] {
  const out: NewsBlock[] = []
  let para: string[] = []
  let list: { t: 'ul' | 'ol'; items: string[] } | null = null
  const flush = () => {
    if (para.length) out.push({ t: 'p', text: para.join('\n') })
    if (list) out.push(list)
    para = []; list = null
  }
  for (const raw of text.replace(/\r\n?/g, '\n').split('\n')) {
    const line = raw.trimEnd()
    if (!line.trim()) { flush(); continue }
    let m: RegExpMatchArray | null
    if ((m = line.match(HEADING))) { flush(); out.push({ t: 'h', text: m[1].trim() }); continue }
    if ((m = line.match(QUOTE))) { flush(); out.push({ t: 'quote', text: m[1] }); continue }
    const kind = BULLET.test(line) ? 'ul' : NUMBER.test(line) ? 'ol' : null
    if (kind) {
      if (para.length || (list && list.t !== kind)) flush()
      const item: string = (line.match(kind === 'ul' ? BULLET : NUMBER) as RegExpMatchArray)[1]
      if (list) list.items.push(item); else list = { t: kind, items: [item] }
      continue
    }
    if (list) flush()
    para.push(line.trim())
  }
  flush()
  return out
}
