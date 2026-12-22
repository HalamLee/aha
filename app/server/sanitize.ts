/**
 * 게시글 본문(위지윅 HTML) 정리(LIVE-PLAN 6절 "XSS — 게시글 본문"). 저장하기 전에 서버가 허용한 태그만 남긴다.
 * 허용 서식은 sanitize-html 설정으로 정하고 표의 크기를 추가로 검사한다. 화면(src/lib/richtext.ts)은 보여 줄 때 DOMPurify로 한 번 더 정리한다.
 */
import sanitizeHtml from 'sanitize-html';
import { ALLOWED_TAGS, parseCalloutClass, calloutClass, spanClass, parseTableCellStyle } from '../src/lib/richtextRules.js';

/** 글 본문에 쓸 수 있는 태그(SPEC BOARD-04). 이미지·script·셀 크기 외 style은 모두 없앤다. */
export { ALLOWED_TAGS, PALETTE_COLORS, CALLOUT_KINDS } from '../src/lib/richtextRules.js';

/** 정리된 HTML의 표마다 행과 열을 센다. 셀에는 검증된 크기 스타일만 남을 수 있다. */
function tableError(html: string): string | undefined {
  const parents: Record<string, string[]> = {
    table: [''], thead: ['table'], tbody: ['table'],
    tr: ['table', 'thead', 'tbody'], td: ['tr'], th: ['tr'],
  };
  const stack: { tag: string; count: number }[] = [];
  for (const match of html.matchAll(/<(\/?)(table|thead|tbody|tr|td|th)(?: style="[^"]*")?>/g)) {
    const closing = match[1];
    const tag = match[2]!;
    if (closing) {
      if (stack.pop()?.tag !== tag) return 'invalid table structure';
      continue;
    }
    if (tag === 'table' && stack.some((node) => node.tag === 'table')) return 'nested tables are not allowed';
    // 잘못된 구조를 브라우저가 보정하면서 행·열이 늘어나는 경우도 막는다.
    if (!parents[tag]!.includes(stack.at(-1)?.tag ?? '')) return 'invalid table structure';
    if (tag === 'tr') {
      const table = stack.at(-1)!.tag === 'table' ? stack.at(-1)! : stack.at(-2)!;
      if (++table.count > 10) return 'table must be at most 10 rows and 6 columns';
    } else if (tag === 'td' || tag === 'th') {
      if (++stack.at(-1)!.count > 6) return 'table must be at most 10 rows and 6 columns';
    }
    stack.push({ tag, count: 0 });
  }
  if (stack.length) return 'invalid table structure';
}

/** 정리된 div는 모두 콜아웃이다. 중첩되거나 표 안에 있으면 저장을 거부한다. */
function calloutError(html: string): string | undefined {
  let insideCallout = false;
  let tables = 0;
  for (const [tag] of html.matchAll(/<div class="callout[^"]*">|<\/(?:div|table)>|<table>/g)) {
    if (tag === '<table>') tables++;
    else if (tag === '</table>') tables--;
    else if (tag === '</div>') insideCallout = false;
    else {
      if (insideCallout) return 'nested callouts are not allowed';
      if (tables > 0) return 'callouts inside tables are not allowed';
      insideCallout = true;
    }
  }
}

function cleanCell(tagName: string, attribs: sanitizeHtml.Attributes): sanitizeHtml.Tag {
  const { style } = parseTableCellStyle(attribs.style);
  return { tagName, attribs: style ? { style } : {} };
}

const RICH_TEXT: sanitizeHtml.IOptions = {
  allowedTags: ALLOWED_TAGS,
  allowedAttributes: { a: ['href', 'target', 'rel'], div: ['class'], span: ['class'], th: ['style'], td: ['style'] },
  // 셀 스타일은 transformTags에서 공통 검사기로 다시 만들었으므로 CSS 파싱은 하지 않는다.
  parseStyleAttributes: false,
  // 링크는 http·https만. javascript:·data:·mailto: 주소는 href를 지운다.
  allowedSchemes: ['http', 'https'],
  allowProtocolRelative: false,
  disallowedTagsMode: 'discard',
  transformTags: {
    th: cleanCell,
    td: cleanCell,
    div: (_tagName, attribs): sanitizeHtml.Tag => {
      const attrs = parseCalloutClass(attribs.class);
      return attrs ? { tagName: 'div', attribs: { class: calloutClass(attrs) } } : { tagName: 'rte-unwrapped', attribs: {} };
    },
    span: (_tagName, attribs): sanitizeHtml.Tag => {
      const classes = spanClass(attribs.class);
      return classes ? { tagName: 'span', attribs: { class: classes } } : { tagName: 'rte-unwrapped', attribs: {} };
    },
    // 링크는 항상 새 탭 + noopener. 사용자가 보낸 target·rel은 버리고 우리가 정한 값만 쓴다.
    a: (_tagName, attribs) => ({
      tagName: 'a',
      attribs: {
        ...(attribs.href === undefined ? {} : { href: attribs.href }),
        target: '_blank',
        rel: 'noopener noreferrer nofollow',
      },
    }),
  },
};

const PLAIN_TEXT: sanitizeHtml.IOptions = { allowedTags: [], allowedAttributes: {} };

/** sanitize-html이 글자로 내보낼 때 바꾸는 네 가지를 되돌린다. */
const unescapeText = (text: string): string =>
  text.replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&quot;', '"').replaceAll('&amp;', '&');

/** 태그를 뺀 글자 수(DB의 char_length와 같은 단위). 앞뒤 공백은 세지 않는다. */
export const textLength = (html: string): number => Array.from(unescapeText(sanitizeHtml(html, PLAIN_TEXT)).trim()).length;

export interface CleanBody {
  /** 저장할 HTML */
  html: string;
  /** 태그를 뺀 글자 수 */
  length: number;
  /** 표 규칙에 어긋난 경우 저장을 거부하는 사유 */
  tableError?: string;
  /** 콜아웃 위치 규칙에 어긋난 경우 저장을 거부하는 사유 */
  calloutError?: string;
}

/** 저장 직전 정리: 허용하지 않은 것을 없애고, 편집기가 글 끝에 붙이는 빈 문단을 지운다. */
export function cleanBody(raw: string): CleanBody {
  const html = sanitizeHtml(raw, RICH_TEXT).replace(/(<p>(<br\s*\/?>)?<\/p>)+$/, '');
  const error = tableError(html);
  if (error) return { html: '', length: 0, tableError: error };
  const callout = calloutError(html);
  if (callout) return { html: '', length: 0, calloutError: callout };
  return { html, length: textLength(html) };
}
