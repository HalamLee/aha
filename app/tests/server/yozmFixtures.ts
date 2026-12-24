import { vi } from 'vitest';

/** 요즘IT RSS(2.0)와 글 상세 페이지 시험 자료 */
export const yozmFeed = (...ids: string[]) =>
  `<?xml version="1.0" encoding="utf-8"?><rss version="2.0" xmlns:content="http://purl.org/rss/1.0/modules/content/"><channel><title>요즘IT</title>${ids
    .map((id) => `<item><title><![CDATA[요즘 글 ${id}]]></title><link>https://yozm.wishket.com/magazine/detail/${id}/</link><description>이 소개는 저장하지 않음</description><guid>https://yozm.wishket.com/magazine/detail/${id}</guid><content:encoded><![CDATA[<p>이 본문은 저장하지 않음</p>]]></content:encoded></item>`)
    .join('')}</channel></rss>`;
export const yozmPage = (ymd = '2026-12-18', category = 'plan') =>
  `<html><head><meta name="date" content="${ymd}"/></head><body><a data-testid="category-link" href="/magazine/list/${category}/"><span>분류</span></a>본문</body></html>`;

/** GeekNews 피드와 요즘IT(피드·상세)를 주소별로 답하는 fetch. 매번 새 Response를 만든다. */
export const bothFeeds = (geekXml: string, yozmIds: string[] = ['4119'], page: (id: string) => Response | string = () => yozmPage()) =>
  vi.fn<typeof fetch>().mockImplementation(async (input) => {
    const url = String(input);
    if (url.startsWith('https://news.hada.io/')) return new Response(geekXml);
    if (url.startsWith('https://yozm.wishket.com/magazine/feed/')) return new Response(yozmFeed(...yozmIds));
    const detail = /detail\/(\d+)/.exec(url)?.[1];
    if (detail) { const r = page(detail); return typeof r === 'string' ? new Response(r) : r; }
    return new Response('not found', { status: 404 });
  });
