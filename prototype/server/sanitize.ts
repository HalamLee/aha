/**
 * 게시글 본문(위지윅 HTML) 정리(LIVE-PLAN 6절 "XSS — 게시글 본문"). 저장하기 전에 서버가 허용한 태그만 남긴다.
 * 정리 규칙은 직접 만들지 않고 sanitize-html 설정으로만 정한다. 화면(src/lib/richtext.ts)은 보여 줄 때 DOMPurify로 한 번 더 정리한다.
 */
import sanitizeHtml from 'sanitize-html';

/** 글 본문에 쓸 수 있는 태그(SPEC BOARD-04). 이미지·script·style 등은 모두 없앤다. */
const ALLOWED_TAGS = ['p', 'br', 'strong', 'em', 's', 'h2', 'h3', 'ul', 'ol', 'li', 'blockquote', 'pre', 'code', 'a', 'hr'];

const RICH_TEXT: sanitizeHtml.IOptions = {
  allowedTags: ALLOWED_TAGS,
  allowedAttributes: { a: ['href', 'target', 'rel'] },
  // 링크는 http·https만. javascript:·data:·mailto: 주소는 href를 지운다.
  allowedSchemes: ['http', 'https'],
  allowProtocolRelative: false,
  disallowedTagsMode: 'discard',
  transformTags: {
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
}

/** 저장 직전 정리: 허용하지 않은 것을 없애고, 편집기가 글 끝에 붙이는 빈 문단을 지운다. */
export function cleanBody(raw: string): CleanBody {
  const html = sanitizeHtml(raw, RICH_TEXT).replace(/(<p>(<br\s*\/?>)?<\/p>)+$/, '');
  return { html, length: textLength(html) };
}
