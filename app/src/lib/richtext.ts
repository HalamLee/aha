import DOMPurify from 'dompurify'

// 게시글 본문(서식 있는 글)을 안전하게 다루는 모음이에요. 저장 형식은 HTML이고, 화면에 그리기 전에 항상 한 번 더 정리해요.
// 허용 태그만 남기고 나머지(script·img·style·on* 속성 등)는 모두 없애요. 댓글은 일반 텍스트라 여기를 거치지 않아요.

const ALLOWED_TAGS = ['p', 'h2', 'h3', 'strong', 'em', 's', 'ul', 'ol', 'li', 'blockquote', 'pre', 'code', 'a', 'hr', 'br']
const ALLOWED_ATTR = ['href', 'target', 'rel']
/** 본문 글자 수 상한(SPEC 5,000자, 태그 제외) */
export const BODY_LIMIT = 5000
/** 링크는 http · https · mailto 만 */
export const SAFE_URL = /^(?:https?:|mailto:)/i

const purify = DOMPurify(window)
// 링크는 항상 새 탭 + noopener noreferrer nofollow(SPEC BOARD-04). 허용하지 않은 주소(javascript: 등)는 href 자체를 지워요.
purify.addHook('afterSanitizeAttributes', (node) => {
  if (node.tagName !== 'A') return
  const href = node.getAttribute('href') ?? ''
  if (!SAFE_URL.test(href)) node.removeAttribute('href')
  node.setAttribute('target', '_blank')
  node.setAttribute('rel', 'noopener noreferrer nofollow')
})

export function sanitizeHtml(html: string): string {
  return purify.sanitize(html, { ALLOWED_TAGS, ALLOWED_ATTR, ALLOWED_URI_REGEXP: SAFE_URL, KEEP_CONTENT: true })
}

/** 저장 직전: 정리 + 글 끝에 남은 빈 문단(편집기가 코드·목록 뒤에 붙이는 줄) 제거 */
export const bodyToSave = (html: string) => sanitizeHtml(html).replace(/(<p>(<br>)?<\/p>)+$/, '')

/** 붙여 넣은 HTML에서 사진이 들어 있는지 */
export const hasImgTag = (html: string) => /<img[\s/>]/i.test(html) || /<picture[\s>]/i.test(html)

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** 서식 있는 글(HTML)인지, 예전 일반 텍스트 글인지: 첫 줄이 허용 블록 태그로 시작하면 HTML이에요 */
export const isHtmlBody = (body: string) => /^\s*<(p|h2|h3|ul|ol|blockquote|pre|hr)[\s>/]/i.test(body)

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
  const el = document.createElement('div')
  el.innerHTML = sanitizeHtml(body.replace(/<\/(p|h2|h3|li|blockquote|pre)>|<br\s*\/?>/gi, ' '))
  return (el.textContent ?? '').replace(/\s+/g, ' ').trim()
}
