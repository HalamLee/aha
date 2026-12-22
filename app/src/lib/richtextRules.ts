// 저장·표시·편집기에서 함께 쓰는 게시글 서식 계약.
export const ALLOWED_TAGS = ['p', 'br', 'strong', 'em', 's', 'h2', 'h3', 'ul', 'ol', 'li', 'blockquote', 'pre', 'code', 'a', 'hr', 'table', 'thead', 'tbody', 'tr', 'th', 'td', 'div', 'span']
export const PALETTE_COLORS = ['red', 'orange', 'yellow', 'green', 'blue', 'gray'] as const
export const CALLOUT_KINDS = ['info', 'success', 'warning', 'danger'] as const
export const CALLOUT_ICONS = ['info', 'check', 'warning', 'danger', 'star', 'bulb', 'pin', 'heart', 'question', 'flag'] as const
/** 서버에 저장하는 HTML(태그 포함)의 최대 길이예요. */
export const BODY_HTML_LIMIT = 60000
export const TABLE_WIDTH = { min: 48, max: 600, default: 96 } as const
export const TABLE_HEIGHT = { min: 32, max: 400 } as const
export type PaletteColor = typeof PALETTE_COLORS[number]
export type CalloutKind = typeof CALLOUT_KINDS[number]
export type CalloutIcon = typeof CALLOUT_ICONS[number]
export interface CalloutAttrs { color: PaletteColor; icon: CalloutIcon }
/** 예전 저장본의 종류(kind) 클래스를 색·아이콘으로 바꿔 읽는 표예요. */
const LEGACY_CALLOUTS: Record<CalloutKind, CalloutAttrs> = {
  info: { color: 'blue', icon: 'info' }, success: { color: 'green', icon: 'check' },
  warning: { color: 'yellow', icon: 'warning' }, danger: { color: 'red', icon: 'danger' },
}

export function isPaletteColor(value: unknown): value is PaletteColor {
  return PALETTE_COLORS.some((color) => color === value)
}

/** 허용된 글자색·하이라이트 클래스만 각각 하나씩, 정해진 순서로 남겨요. */
export function spanClass(value: string | null | undefined): string | undefined {
  const classes = value?.trim().split(/\s+/) ?? []
  const text = classes.find((name) => name.startsWith('rte-c-'))
  const highlight = classes.find((name) => name.startsWith('rte-h-'))
  if (classes.length !== Number(!!text) + Number(!!highlight)) return
  if (text && !isPaletteColor(text.slice(6))) return
  if (highlight && !isPaletteColor(highlight.slice(6))) return
  return [text, highlight].filter(Boolean).join(' ') || undefined
}

export function isCalloutIcon(value: unknown): value is CalloutIcon {
  return CALLOUT_ICONS.some((icon) => icon === value)
}

/**
 * 색과 아이콘 클래스를 하나씩 읽어요. 예전 종류 클래스가 있으면 빠지거나 범위 밖인 값을 그 종류의 모양으로 채우고,
 * 종류가 없으면 색과 아이콘이 모두 올바라야 해요. 중복이거나 모르는 클래스가 있으면 콜아웃이 아니에요.
 */
export function parseCalloutClass(value: string | null | undefined): CalloutAttrs | undefined {
  const classes = value?.trim().split(/\s+/) ?? []
  const kind = CALLOUT_KINDS.find((name) => classes.includes(`callout-${name}`))
  const color = classes.find((name) => name.startsWith('callout-c-'))?.slice(10)
  const icon = classes.find((name) => name.startsWith('callout-i-'))?.slice(10)
  if (!classes.includes('callout') || classes.length !== 1 + Number(!!kind) + Number(color !== undefined) + Number(icon !== undefined)) return
  const fallback = kind && LEGACY_CALLOUTS[kind]
  const attrs = { color: isPaletteColor(color) ? color : fallback?.color, icon: isCalloutIcon(icon) ? icon : fallback?.icon }
  return attrs.color && attrs.icon ? { color: attrs.color, icon: attrs.icon } : undefined
}

export function calloutClass(attrs: CalloutAttrs): string {
  const color = isPaletteColor(attrs.color) ? attrs.color : LEGACY_CALLOUTS.info.color
  const icon = isCalloutIcon(attrs.icon) ? attrs.icon : LEGACY_CALLOUTS.info.icon
  return `callout callout-c-${color} callout-i-${icon}`
}

export function clampTableSize(value: number, range: { min: number; max: number }): number {
  return Math.min(range.max, Math.max(range.min, Math.round(value)))
}

/** 원본 CSS에서 독립된 width·height의 소문자 숫자 px 선언만 읽어요. */
export function parseTableCellStyle(value: string | null | undefined): { width?: number; height?: number; style: string } {
  const source = value ?? ''
  const sizes: { width?: number; height?: number } = {}
  let start = 0
  let quote = ''
  let depth = 0
  const read = (end: number) => {
    const match = /^(width|height)\s*:\s*(\d+(?:\.\d+)?)px$/.exec(source.slice(start, end).trim())
    if (match?.[1] === 'width') sizes.width = clampTableSize(Number(match[2]), TABLE_WIDTH)
    if (match?.[1] === 'height') sizes.height = clampTableSize(Number(match[2]), TABLE_HEIGHT)
  }
  // 주석·문자열·함수 안의 세미콜론을 선언 경계로 해석하지 않아요.
  for (let i = 0; i < source.length; i++) {
    const char = source[i]!
    if (char === '\\') { i++; continue }
    if (quote) {
      if (char === quote) quote = ''
    } else if (char === '"' || char === "'") {
      quote = char
    } else if (char === '/' && source[i + 1] === '*') {
      const end = source.indexOf('*/', i + 2)
      if (end < 0) break
      i = end + 1
    } else if ('([{'.includes(char)) depth++
    else if (')]}'.includes(char) && depth > 0) depth--
    else if (char === ';' && depth === 0) {
      read(i)
      start = i + 1
    }
  }
  read(source.length)
  const style = [sizes.width && `width: ${sizes.width}px`, sizes.height && `height: ${sizes.height}px`].filter(Boolean).join('; ')
  return { ...sizes, style }
}
