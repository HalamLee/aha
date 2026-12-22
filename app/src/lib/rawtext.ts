import type { NewsBlock } from '../mock'

// 관리자가 붙여 넣은 원문 텍스트를 화면용 덩어리로 나눠요.
// [소제목] · "- " 목록 · "1. " 번호 목록 · "> " 인용 · 빈 줄은 문단 나눔. 나머지는 줄바꿈을 살린 문단이에요.

const BULLET = /^\s*[-•·*]\s+(.*)$/
const NUMBER = /^\s*\d+[.)]\s+(.*)$/
const HEADING = /^\s*\[([^\]]{1,60})\]\s*$/
const QUOTE = /^\s*>\s?(.*)$/

/** 접어 보여 줄 앞부분(SPEC 3절: 채용 3,000자, 소식 4,000자). 넘지 않으면 null. 중간에서 잘린 링크는 주소가 달라지니 통째로 빼요 */
export function clipRaw(text: string, limit: number): string | null {
  const chars = [...text.trim()]
  if (chars.length <= limit) return null
  const head = chars.slice(0, limit).join('')
  return /\s/.test(chars[limit]) ? head : head.replace(/https?:\/\/\S*$/, '')
}

/** 원문이 서버 한도(20,000자)를 넘어 앞부분만 저장한 글의 마지막 줄 표시 */
export const LONG_MARK = '[원문 일부만 실음]'
/** 이런 글에서 화면에 보여 줄 앞부분 글자 수 */
export const LONG_SHOW = 5000

/** 마지막 줄이 LONG_MARK이면 앞 LONG_SHOW자만 남기고 말줄임표를 붙여요. 표시가 없으면 그대로 돌려줘요 */
export function splitLong(content: string): { text: string; long: boolean } {
  const lines = content.trimEnd().split('\n')
  if (lines.at(-1)?.trim() !== LONG_MARK) return { text: content, long: false }
  const body = lines.slice(0, -1).join('\n')
  return { text: `${(clipRaw(body, LONG_SHOW) ?? body).trimEnd()}…`, long: true }
}

/** 사진 설명·글쓴이·저작권 줄(본문보다 작게 보여요) */
export const CREDIT = /^(?:by\.? |ⓒ|©|\[사진[:：]|\(사진[=:：]|게티이미지)|\[사진[:：][^\]]*\]$|\S 제공$/i
/** 빈 줄 사이에 홀로 선 짧은 줄을 작은 소제목으로 올려요. 문장 부호로 끝나거나 문장이 섞인 줄, [ 로 여는 줄, 주소·메일·사진 설명은 빼요 */
const isSubHead = (s: string) =>
  [...s].length <= 40 && /[가-힣A-Za-z].*[가-힣A-Za-z]/.test(s) && !/^\[|[.,:;。…!·]$|[.!。]\s|https?:\/\/|@/.test(s) && !CREDIT.test(s)

export function parseRawText(text: string): NewsBlock[] {
  const out: NewsBlock[] = []
  let para: string[] = []
  let list: { t: 'ul' | 'ol'; items: string[]; start?: number } | null = null
  const flush = (blank = false) => {
    const sub = blank && !list && para.length === 1 && isSubHead(para[0]!)
    if (sub) out.push({ t: 'h', text: para[0]!, sub: true })
    else if (para.length) out.push({ t: 'p', text: para.join('\n') })
    if (list) out.push(list)
    para = []; list = null
  }
  for (const raw of text.replace(/\r\n?/g, '\n').split('\n')) {
    const line = raw.trimEnd()
    if (!line.trim()) { flush(true); continue }
    let m: RegExpMatchArray | null
    if ((m = line.match(HEADING))) {
      flush()
      const last = out.at(-1)
      if (last?.t !== 'h' || last.sub || last.text !== m[1].trim()) out.push({ t: 'h', text: m[1].trim() }) // 같은 머리가 바로 겹치면 하나만
      continue
    }
    if ((m = line.match(QUOTE))) { flush(); out.push({ t: 'quote', text: m[1] }); continue }
    const kind = BULLET.test(line) ? 'ul' : NUMBER.test(line) ? 'ol' : null
    if (kind) {
      if (para.length || (list && list.t !== kind)) flush()
      const item: string = (line.match(kind === 'ul' ? BULLET : NUMBER) as RegExpMatchArray)[1]
      // 번호 목록이 문단에 끊겨 다시 시작해도 원문 번호를 지켜요
      const num: number = kind === 'ol' ? Number(line.match(/\d+/)![0]) : 1
      if (list) list.items.push(item); else list = { t: kind, items: [item], ...(num > 1 ? { start: num } : {}) }
      continue
    }
    if (list) flush()
    para.push(line.trim())
  }
  flush()
  // 맨 끝이나 다른 소제목 바로 앞의 작은 소제목은 문단으로 되돌려요(아래에 묶을 글이 없어요)
  return out.map((b, i) => (b.t === 'h' && b.sub && (i === out.length - 1 || out[i + 1]!.t === 'h') ? { t: 'p', text: b.text } : b))
}

// ── 채용공고 원문 ──
// 플랫폼마다 글 모양이 달라 소제목·글머리·줄바꿈을 더 알아봐요. 저장한 글은 그대로 두고 화면에서만 나눠요(SPEC 3절 "원문 본문 표시").
// 문장을 소제목으로 올리지 않게 아는 낱말과 꾸밈 기호만 봐요. 글머리·꾸밈 기호와 겹친 머리 말고는 글자를 버리지 않아요.

/** 한 줄이 통째로 이 낱말이면 소제목이에요(띄어쓰기·끝의 괄호와 : ? ! . 는 무시) */
const HEAD_WORDS = new Set([
  '주요업무', '담당업무', '업무상세', '업무내용', '직무내용', '직무소개', '자격요건', '지원자격', '필수요건', '필수경험및역량',
  '우대사항', '우대조건', '자격요건및우대사항', '포지션및자격요건', '근무조건', '근무환경', '복지', '혜택', '복리후생', '복지및혜택', '혜택및복지', '복지및근무환경',
  '채용절차', '전형절차', '채용과정', '채용전형', '채용절차및일정', '진행절차', '접수방법', '접수기간', '접수기간및방법', '지원방법', '제출서류',
  '유의사항', '채용유의사항', '기타', '기타사항', '기타안내', '참고사항',
  '모집요강', '상세모집요강', '모집부문', '모집분야', '모집부문및상세내용', '모집분야및자격요건',
  '기업소개', '회사소개', '팀소개', '포지션소개', '공고소개', '서비스소개', '합류여정',
  '이런업무를해요', '이런업무를담당하게돼요', '이런일을합니다', '이런일을하게됩니다',
  '이런분들을찾고있어요', '이런분을찾고있어요', '이런분을찾고있습니다', '이런분을찾습니다', '이런분과함께하고싶어요', '이런분과함께하고싶습니다', '이런분과잘맞습니다',
  '이런분이면더좋아요', '이런분이면더좋습니다', '이런기술이필요해요', '이런조건에서근무할예정이에요', '합류여정은이렇게진행돼요', '이기간동안모집해요', '지원시유의해주세요', '함께하면이런점들이좋아요',
])
/** 앞 낱말 바로 뒤에 내용 없이 이어지면 앞 머리를 빼요 */
const SAME_HEAD: Record<string, string> = { 모집분야: '모집부문' }

const BOXED = /^(?:\[([^[\]]{1,60})\]|【([^【】]{1,60})】|[<＜]([^<>＜＞]{1,40})[>＞]|#{1,4} (.{1,60})|[|∣] ?([^|∣]{1,60}))$/
const HEAD_MARK = /^[■□◆◇▶▷●▌]\uFE0F? ?(.+)$/
const EMOJI_HEAD = /^(?:📋|🏠|🚀|🛎|🎁|📌)/u
const EMOJI_EDGE = /^[\p{Extended_Pictographic}\uFE0F\u200D ]+|[\p{Extended_Pictographic}\uFE0F\u200D ]+$/gu
const JOB_BULLET = /^(?:[•ㆍ◦▪■□◆◇▶▷➡●○√✓✔☑∙‣・]\uFE0F? ?|[-–—*·] |[-·](?=[가-힣A-Za-z([]))(.+)$/
const JOB_NUMBER = /^(\d{1,2})[.)](?: |(?=[가-힣]))(.+)$/
/** 영문으로만 쓰는 플랫폼·회사 양식의 머리 */
const EN_HEAD = /^(?:ABOUT [A-Z]+|THE ROLE|WHAT YOU['’`]LL DO|WHO WE['’`]RE LOOKING FOR|PREFERRED|HOW TO JOIN|WORKING CONDITIONS)$/
const LONE_MARK = /^[-–—*•·ㆍ◦▪■●○◆▶∙・]\uFE0F?$/
const RULE_LINE = /^(?:[-=_~─━]{3,}|\.+)$/
/** 여기서 끝났으면 다음 줄로 이어지는 문장이에요 */
const UNFINISHED = /(?:[,·→]|을|를|는|에서|으로| 및| 또는)$/

const headKey = (s: string) => s.replace(EMOJI_EDGE, '').replace(/\([^()]*\)$/, '').replace(/[ :：?!.]/g, '')

/** 겹친 머리를 견줄 때는 괄호 속 말까지 같아야 해요 */
const sameKey = (s: string) => s.replace(EMOJI_EDGE, '').replace(/[ :：?!.]/g, '')

const unclosed = (s: string) => (s.match(/\(/g)?.length ?? 0) > (s.match(/\)/g)?.length ?? 0)

/** 소제목이면 보여 줄 글, 아니면 null. prev는 앞 줄, nextMark는 다음 줄의 글머리 기호(목록이 아니면 '') */
function headingOf(s: string, prev: string, nextMark: string): string | null {
  if (s.includes('http')) return null
  const boxed = s.match(BOXED)
  if (boxed) {
    const inner = boxed.slice(1).find(Boolean)!.trim()
    return inner.endsWith('삭제') ? null : inner // "[전화번호 삭제]" 같은 자리 표시는 소제목이 아니에요
  }
  if (prev.endsWith(',')) return null
  const marked = s.match(HEAD_MARK)?.[1]
  const body = marked ?? s
  if (HEAD_WORDS.has(headKey(body))) return body.replace(/ ?[:：]$/, '')
  if (EN_HEAD.test(s)) return s
  if (EMOJI_HEAD.test(s)) return s.length <= 40 ? s : null
  // 기호만 붙은 짧은 줄은 아래에 다른 기호의 목록이 올 때만 묶음 이름으로 봐요
  return marked && marked.length <= 30 && !/[:：]/.test(marked) && nextMark && nextMark !== s[0] ? marked : null
}

export function parseJobText(text: string): NewsBlock[] {
  const lines = text.replace(/\r\n?/g, '\n').replace(/[\u200B\uFEFF]/g, '').split('\n')
    .map((raw) => ({ indent: raw.length - raw.trimStart().length, s: raw.trim().replace(/\s+/g, ' ') }))
    .filter((l, i, all) => l.s || all[i - 1]?.s)
  const out: NewsBlock[] = []
  let para: string[] = []
  /** 바로 윗줄이 목록 항목일 때 그 목록(이어지는 줄을 붙일 자리) */
  let open: { items: string[]; indent: number } | null = null
  /** 기호만 있는 줄을 지나 다음 줄을 항목으로 삼아요 */
  let lone = false
  let prev = ''
  const flush = () => {
    if (para.length) out.push({ t: 'p', text: para.join('\n') })
    para = []
  }
  const addItem = (item: string, indent: number, num?: number) => {
    flush()
    const last = out.at(-1)
    const fits = num === undefined ? last?.t === 'ul' : last?.t === 'ol' && (last.start ?? 1) + last.items.length === num
    const items = fits ? (last as { items: string[] }).items : []
    items.push(item)
    if (!fits) out.push(num === undefined ? { t: 'ul', items } : { t: 'ol', items, ...(num === 1 ? {} : { start: num }) })
    open = { items, indent }
    lone = false
  }
  const addHead = (head: string, sub?: true) => {
    flush()
    const last = out.at(-1)
    const key = sameKey(head)
    if (!sub && last?.t === 'h' && [key, SAME_HEAD[key]].includes(sameKey(last.text))) out.pop()
    out.push({ t: 'h', text: head, ...(sub ? { sub } : {}) })
    open = null
    lone = false
  }

  lines.forEach(({ s, indent }, i) => {
    if (!s || RULE_LINE.test(s)) { flush(); open = null; return }
    if (LONE_MARK.test(s)) { flush(); open = null; lone = true; return }
    const next = lines.slice(i + 1, i + 3).find((l) => l.s)?.s ?? ''
    const nextMark = JOB_BULLET.test(next) || LONE_MARK.test(next) ? next[0]! : ''
    const head = headingOf(s, prev, nextMark)
    const bullet = s.match(JOB_BULLET)
    const num = s.match(JOB_NUMBER)
    const quote = s.match(QUOTE)
    if (head) addHead(head)
    else if (quote) { flush(); out.push({ t: 'quote', text: quote[1]! }); open = null; lone = false }
    else if (bullet) addItem(bullet[1]!.trim(), indent)
    else if (lone) addItem(s, indent)
    else if (num && nextMark && s.length <= 40 && out.at(-1)?.t !== 'ol') addHead(s, true)
    else if (num) addItem(num[2]!, indent, Number(num[1]))
    else if (open && !/^[*※→⇒]/.test(s) && (indent > open.indent || UNFINISHED.test(open.items.at(-1)!) || unclosed(open.items.at(-1)!))) {
      open.items[open.items.length - 1] += ` ${s}`
    } else { para.push(s); open = null }
    prev = s
  })
  flush()
  return out
}
