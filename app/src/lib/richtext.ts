import DOMPurify from 'dompurify'
import { ALLOWED_TAGS, parseCalloutClass, calloutClass, spanClass, parseTableCellStyle } from './richtextRules'

// 게시글 본문(서식 있는 글)을 안전하게 다루는 모음이에요. 저장 형식은 HTML이고, 화면에 그리기 전에 항상 한 번 더 정리해요.
// 허용 태그만 남기고 나머지(script·img·style·on* 속성 등)는 모두 없애요. 댓글은 일반 텍스트라 여기를 거치지 않아요.

export { ALLOWED_TAGS, PALETTE_COLORS, CALLOUT_KINDS } from './richtextRules'
const ALLOWED_ATTR = ['href', 'target', 'rel', 'class']
/** 본문 글자 수 상한(SPEC 10,000자, 태그 제외) */
export const BODY_LIMIT = 10000
/** 링크는 http · https · mailto 만 */
export const SAFE_URL = /^(?:https?:|mailto:)/i

const purify = DOMPurify(window)
// 링크는 항상 새 탭 + noopener noreferrer nofollow(SPEC BOARD-04). 허용하지 않은 주소(javascript: 등)는 href 자체를 지워요.
purify.addHook('afterSanitizeAttributes', (node, _data, config) => {
  const callout = node.tagName === 'DIV' ? parseCalloutClass(node.getAttribute('class')) : undefined
  const classes = node.tagName === 'SPAN' ? spanClass(node.getAttribute('class')) : callout ? calloutClass(callout) : undefined
  const cellStyle = /^(TH|TD)$/.test(node.tagName) && config.ALLOWED_ATTR?.includes('style')
    ? parseTableCellStyle(node.getAttribute('style')).style : ''
  for (const attr of [...node.attributes]) {
    if (node.tagName === 'A' && /^(href|target|rel)$/.test(attr.name)) continue
    // 붙여넣기에서 병합된 칸의 위치를 복원할 때만 잠시 사용해요.
    if (/^(TH|TD)$/.test(node.tagName) && /^(colspan|rowspan)$/.test(attr.name) && config.ALLOWED_ATTR?.includes(attr.name)) continue
    node.removeAttribute(attr.name)
  }
  if (classes) node.setAttribute('class', classes)
  if (cellStyle) node.setAttribute('style', cellStyle)
  if (node.tagName !== 'A') return
  const href = node.getAttribute('href') ?? ''
  if (!SAFE_URL.test(href)) node.removeAttribute('href')
  node.setAttribute('target', '_blank')
  node.setAttribute('rel', 'noopener noreferrer nofollow')
})

function sanitizeFragment(html: string, tablePaste = false, keepCellSizes = true): DocumentFragment {
  return purify.sanitize(html, {
    ALLOWED_TAGS: tablePaste ? [...ALLOWED_TAGS, 'caption', 'tfoot'] : ALLOWED_TAGS,
    ALLOWED_ATTR: [...ALLOWED_ATTR, ...(tablePaste ? ['colspan', 'rowspan'] : []), ...(keepCellSizes ? ['style'] : [])],
    ADD_URI_SAFE_ATTR: tablePaste ? ['colspan', 'rowspan'] : [],
    ALLOWED_URI_REGEXP: SAFE_URL, KEEP_CONTENT: true, RETURN_DOM_FRAGMENT: true,
  }) ?? document.createDocumentFragment()
}

/** 허용 클래스 없는 div·span은 벗기고, 금지된 위치의 콜아웃도 내용을 살려 풀어요. */
function normalizeCallouts(fragment: DocumentFragment, insideTable = false, insideCallout = false): boolean {
  const unwrap = (node: Element) => {
    const children = document.createDocumentFragment()
    while (node.firstChild) children.append(node.firstChild)
    node.replaceWith(children)
  }
  for (const node of [...fragment.querySelectorAll('div:not([class]), span:not([class])')]) {
    unwrap(node)
  }
  let flattened = false
  for (const node of [...fragment.querySelectorAll('div.callout')]) {
    if (insideTable || insideCallout || node.parentElement?.closest('div.callout, table')) {
      unwrap(node)
      flattened = true
    }
  }
  return flattened
}

function fragmentHtml(fragment: DocumentFragment): string {
  const el = document.createElement('div')
  el.append(fragment)
  return el.innerHTML
}

export function sanitizeHtml(html: string): string {
  const fragment = sanitizeFragment(html)
  normalizeCallouts(fragment)
  return fragmentHtml(fragment)
}

/** 병합 칸을 펼쳤을 때 원래 셀이 있던 위치를 나타내요. 6열을 넘으면 표를 일반 글로 바꿔요. */
function expandedCells(rows: HTMLTableRowElement[]): HTMLTableCellElement[][] | null {
  if (rows.length > 10) return null
  const grid: (HTMLTableCellElement | undefined)[][] = rows.map(() => [])
  let width = 0
  for (const [r, row] of rows.entries()) {
    let col = 0
    // rowspan은 현재 행 그룹 끝까지만 유효해요(0은 그룹의 마지막 행까지).
    const groupRows = rows.slice(r).filter((next) => next.parentElement === row.parentElement).length
    for (const cell of [...row.cells]) {
      const cols = cell.colSpan
      const height = Math.min(cell.rowSpan || groupRows, groupRows)
      while (grid[r].slice(col, col + cols).some(Boolean)) col++
      if (col + cols > 6) return null
      for (let y = r; y < r + height; y++) {
        for (let x = col; x < col + cols; x++) {
          grid[y][x] = y === r && x === col ? cell : document.createElement(cell.tagName === 'TH' ? 'th' : 'td')
        }
      }
      col += cols
      width = Math.max(width, col)
    }
  }
  return grid.map((row, i) => {
    const header = [...rows[i].cells].every((cell) => cell.tagName === 'TH')
    return Array.from({ length: width }, (_, j) => row[j] ?? document.createElement(header ? 'th' : 'td'))
  })
}

/**
 * 일부 편집기(Slate/Plate 계열)는 목록 항목마다 <div class="slate-indent-N"> 안에 <ul>·<ol>을 하나씩 따로 담아 내보내요.
 * 단계는 N으로만 알 수 있어서, 그대로 정리하면 항목마다 별개의 목록이 되어 번호가 1.로 돌아가고 하위 항목이 바깥으로 나와요.
 * 정리하기 전에 N을 보고 연속한 항목을 하나의 중첩 목록으로 다시 묶어요.
 */
const INDENT_CLASS = /\bslate-indent-(\d+)\b/
function indentedListItem(el: Element): { depth: number; tag: 'UL' | 'OL'; li: Element } | undefined {
  const depth = Number(INDENT_CLASS.exec(el.getAttribute('class') ?? '')?.[1])
  if (el.tagName !== 'DIV' || !depth || el.children.length !== 1) return undefined
  const list = el.firstElementChild!
  if ((list.tagName !== 'UL' && list.tagName !== 'OL') || list.children.length !== 1 || list.firstElementChild!.tagName !== 'LI') return undefined
  return { depth: Math.min(depth, 6), tag: list.tagName, li: list.firstElementChild! }
}

export function rebuildIndentedLists(html: string): string {
  if (!INDENT_CLASS.test(html)) return html
  const doc = new DOMParser().parseFromString(html, 'text/html')
  const parents = new Set<Element>()
  doc.body.querySelectorAll('div').forEach((el) => { if (indentedListItem(el) && el.parentElement) parents.add(el.parentElement) })
  for (const parent of parents) {
    let stack: Element[] = [] // stack[i]는 i+1단계 목록
    for (const child of [...parent.children]) {
      const item = indentedListItem(child)
      if (!item) { stack = []; continue }
      while (stack.length > item.depth) stack.pop()
      if (stack.length === item.depth && stack[item.depth - 1].tagName !== item.tag) stack.pop()
      while (stack.length < item.depth) {
        const list = doc.createElement(stack.length + 1 === item.depth ? item.tag : 'UL')
        if (!stack.length) child.before(list)
        else {
          const owner = stack[stack.length - 1]
          ;(owner.lastElementChild ?? owner.appendChild(doc.createElement('li'))).append(list)
        }
        stack.push(list)
      }
      stack[item.depth - 1].append(item.li)
      child.remove()
    }
  }
  return doc.body.innerHTML
}

/** 붙여 넣는 표는 병합·중첩·제목·크기를 정리한 뒤 일반 HTML 정리 규칙을 적용해요. */
export function sanitizePastedHtml(rawHtml: string, insideTable: boolean, notify: (message: string) => void, insideCallout = false): string {
  const html = rebuildIndentedLists(rawHtml)
  const tablePaste = /<table[\s/>]/i.test(html)
  const fragment = sanitizeFragment(html, tablePaste, false)
  if (normalizeCallouts(fragment, insideTable, insideCallout)) notify('콜아웃 안이나 표 안의 콜아웃은 일반 글로 바꿨어요')
  if (!tablePaste) return fragmentHtml(fragment)
  let merged = false
  let tooLarge = false
  let nested = false
  // 안쪽 표부터 처리해야 바깥 표의 칸에 안쪽 글이 그대로 남아요.
  for (const table of [...fragment.querySelectorAll('table')].reverse()) {
    const rows = [...table.rows]
    if (table.caption) {
      const title = document.createElement('p')
      title.textContent = plainTextFromHtml(table.caption.innerHTML)
      table.before(title)
      table.caption.remove()
    }
    const hasMerged = rows.some((row) => [...row.cells].some((cell) => cell.colSpan !== 1 || cell.rowSpan !== 1))
    merged ||= hasMerged
    const isNested = insideTable || !!table.parentElement?.closest('table')
    nested ||= isNested
    const grid = expandedCells(rows)
    tooLarge ||= !grid
    if (isNested || !grid) {
      const paragraphs = document.createDocumentFragment()
      for (const row of rows) {
        const p = document.createElement('p')
        p.textContent = [...row.cells].map((cell) => plainTextFromHtml(cell.innerHTML)).join(' ')
        paragraphs.append(p)
      }
      table.replaceWith(paragraphs)
      continue
    }
    rows.forEach((row, i) => row.replaceChildren(...grid[i]))
  }
  if (merged) notify('병합된 셀은 나눠서 넣어요')
  if (nested) notify('표 안에는 표를 넣을 수 없어 일반 글로 바꿨어요')
  if (tooLarge) notify('표는 최대 10행 6열까지 만들 수 있어요. 넘는 표는 일반 글로 바꿨어요')
  return sanitizeHtml(fragmentHtml(fragment))
}

/** 저장 직전: 정리하고 동일한 범위의 글자색·하이라이트를 합쳐 서식 길이를 줄여요. */
export function bodyToSave(html: string): string {
  const fragment = sanitizeFragment(html)
  normalizeCallouts(fragment)
  for (const span of [...fragment.querySelectorAll('span[class]')].reverse()) {
    const child = span.firstElementChild
    if (span.childNodes.length !== 1 || child?.tagName !== 'SPAN') continue
    const classes = spanClass(`${span.getAttribute('class')} ${child.getAttribute('class')}`)
    if (!classes) continue
    span.setAttribute('class', classes)
    span.replaceChildren(...child.childNodes)
  }
  // 편집기가 코드·목록 뒤에 붙인 끝의 빈 문단을 제거해요.
  return fragmentHtml(fragment).replace(/(<p>(<br>)?<\/p>)+$/, '')
}

/** 붙여 넣은 HTML에서 사진이 들어 있는지 */
export const hasImgTag = (html: string) => /<img[\s/>]/i.test(html) || /<picture[\s>]/i.test(html)

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** 서식 있는 글(HTML)인지, 예전 일반 텍스트 글인지: 첫 줄이 허용 블록 태그로 시작하면 HTML이에요 */
export const isHtmlBody = (body: string) => /^\s*<(p|h2|h3|ul|ol|blockquote|pre|hr|table)[\s>/]/i.test(body) || /^\s*<div\s+class=["']callout[\s"']/i.test(body)

/** 일반 텍스트 글을 HTML로: 빈 줄은 문단, 한 줄 바꿈은 <br>, http(s) 주소는 링크 */
export function textToHtml(text: string): string {
  const link = (s: string) => esc(s).replace(/(https?:\/\/[^\s<]+)/g, (u) => `<a href="${u}">${u}</a>`)
  return text.trim().split(/\n{2,}/).map((para) => `<p>${para.split('\n').map(link).join('<br>')}</p>`).join('')
}

/** 저장된 본문(HTML 또는 일반 텍스트)을 화면에 그릴 안전한 HTML로 */
export const bodyToSafeHtml = (body: string) => sanitizeHtml(isHtmlBody(body) ? body : textToHtml(body))

/** 편집기에 넣을 HTML (예전 일반 텍스트 글 포함) */
export const bodyToEditorHtml = (body: string) => (isHtmlBody(body) ? body : body.trim() ? textToHtml(body) : '')

/** 목록·카드 미리보기용: 태그를 뺀 글자만 */
export function bodyToPlainText(body: string): string {
  if (!isHtmlBody(body)) return body
  return plainTextFromHtml(body)
}

function plainTextFromHtml(body: string): string {
  const el = document.createElement('div')
  el.innerHTML = sanitizeHtml(body.replace(/<\/(p|h2|h3|li|blockquote|pre|td|th|tr)>|<br\s*\/?>/gi, ' '))
  const lines: string[] = []
  let text = ''
  const flush = () => {
    const line = text.replace(/\s+/g, ' ').trim()
    if (line) lines.push(line)
    text = ''
  }
  const walk = (node: globalThis.Node) => {
    if (node.nodeType === globalThis.Node.TEXT_NODE) {
      text += node.textContent ?? ''
      return
    }
    const callout = node instanceof HTMLElement && node.matches('div.callout')
    if (callout) flush()
    node.childNodes.forEach(walk)
    if (callout) flush()
  }
  walk(el)
  flush()
  return lines.join('\n')
}
