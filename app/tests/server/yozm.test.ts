import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type pg from 'pg';
import { collectYozm, CRAWL_DELAY_MS, MAX_NEW_PER_RUN, parseYozm, parseYozmCategory, parseYozmDate, yozmCategory } from '../../server/collect/yozm.js';
import { emptyTables, openTestDb } from './helpers.js';
import { bothFeeds, yozmFeed, yozmPage } from './yozmFixtures.js';

let pool: pg.Pool;
let close: () => Promise<void>;
beforeAll(async () => { ({ pool, close } = await openTestDb()); });
afterAll(async () => close());
beforeEach(async () => emptyTables(pool));
afterEach(() => vi.restoreAllMocks());

const wait = vi.fn<(ms: number) => Promise<void>>().mockResolvedValue(undefined);
beforeEach(() => wait.mockClear());
const collect = (fetchImpl: typeof fetch) => collectYozm(pool, fetchImpl, wait);

describe('요즘IT RSS 읽기', () => {
  it('CDATA 제목과 글 주소(끝의 / 제거)를 읽는다', () => {
    expect(parseYozm(yozmFeed('4119'))).toEqual([{ id: 'yozm:4119', title: '요즘 글 4119', url: 'https://yozm.wishket.com/magazine/detail/4119' }]);
  });
  it('요즘IT 글 주소가 아닌 항목은 건너뛴다', () => {
    const bad = yozmFeed('1').replace('</channel>', '<item><title>다른 사이트</title><link>https://evil.example/magazine/detail/9</link></item><item><title>목록 페이지</title><link>https://yozm.wishket.com/magazine/list/new/</link></item></channel>');
    expect(parseYozm(bad).map((e) => e.id)).toEqual(['yozm:1']);
  });
  it.each(['', '<html>error</html>', yozmFeed(), '<!DOCTYPE rss [<!ENTITY x "x">]>' + yozmFeed('1'), 'x'.repeat(3 * 1024 * 1024 + 1)])('비었거나 깨진 피드는 실패한다', (xml) => {
    expect(() => parseYozm(xml)).toThrow();
  });
});

describe('요즘IT 발행일 읽기', () => {
  it('meta date와 JSON-LD datePublished를 읽는다', () => {
    expect(parseYozmDate(yozmPage('2026-12-18'))).toBe('2026-12-18');
    expect(parseYozmDate('{"datePublished":"2026-12-17T14:00:17+09:00"}')).toBe('2026-12-17');
  });
  it.each(['', '<meta name="date" content="어제"/>', '<meta name="date" content="2026-02-31"/>'])('날짜가 없거나 잘못되면 null이다', (html) => {
    expect(parseYozmDate(html)).toBeNull();
  });
});

describe('요즘IT 분류', () => {
  it('글 페이지의 카테고리 링크에서 읽는다', () => {
    expect(parseYozmCategory(yozmPage('2026-12-18', 'develop'))).toBe('develop');
    expect(parseYozmCategory('<a data-testid="category-link" href="/magazine/list/ai/"><span>AI</span></a>')).toBe('ai');
    expect(parseYozmCategory('<html>카테고리 없음</html>')).toBeNull();
  });
  it.each([
    ['develop', '일렉트론을 선택한 이유', 'dev'],
    ['plan', '기획자가 쓰는 PRD', 'pm'],
    ['design', '디자이너 채용', 'pm'],
    ['ai', '요즘 뜨는 도구 모음', 'ai'],
    ['ai', 'AI 에이전트 총정리', 'ai'],
    ['business', '유통 회사의 AX', 'ai'],
    ['plan', 'ChatGPT로 PRD 쓰기', 'ai'],
    ['develop', 'Claude Code로 개발하기', 'ai'],
    ['develop', 'MCP 서버 만들기', 'ai'],
    ['ai', '토스의 AI 결제 상담', 'fintech'],
    ['plan', 'FAIR 원칙과 AIDS 연구', 'pm'],
    ['plan', 'MAIN 화면 설계', 'pm'],
    ['career', '이직 후기', 'pm'],
    ['itservice', '토스의 새 결제 흐름', 'fintech'],
    ['plan', '금융 앱의 온보딩 개선', 'fintech'],
    [null, '카테고리를 못 읽은 글', 'pm'],
  ] as const)('카테고리 %s, 제목 "%s" → %s', (flag, title, expected) => {
    expect(yozmCategory(flag, title)).toBe(expected);
  });
});

describe('요즘IT 수집', () => {
  it('새 글을 저장한다: 발행일은 09:00(한국), 본문·요약은 저장하지 않는다', async () => {
    const result = await collect(bothFeeds('', ['4119'], () => yozmPage('2026-12-18')));
    expect(result).toEqual({ received: 1, inserted: 1, skipped: 0, deferred: 0 });
    const { rows } = await pool.query("select platform, category, outlet, title, url, url_key, content, summary, insight, external_id, published_at from news");
    expect(rows).toMatchObject([{ platform: 'yozm', category: 'pm', outlet: '요즘IT', title: '요즘 글 4119', url: 'https://yozm.wishket.com/magazine/detail/4119', url_key: 'https://yozm.wishket.com/magazine/detail/4119', content: '', summary: null, insight: null, external_id: 'yozm:4119' }]);
    expect(rows[0].published_at.toISOString()).toBe('2026-12-18T00:00:00.000Z'); // 2026-12-18 09:00(한국)
  });
  it('글마다 카테고리를 읽어 우리 분류로 저장한다', async () => {
    await collect(bothFeeds('', ['1', '2', '3'], (id) => yozmPage('2026-12-18', { '1': 'develop', '2': 'design', '3': 'ai' }[id])));
    const { rows } = await pool.query('select external_id, category from news order by external_id');
    expect(rows).toEqual([{ external_id: 'yozm:1', category: 'dev' }, { external_id: 'yozm:2', category: 'pm' }, { external_id: 'yozm:3', category: 'ai' }]);
  });
  it('이미 있는 글은 상세 페이지를 다시 열지 않고, 숨긴 글을 되살리지 않는다', async () => {
    await collect(bothFeeds('', ['4119']));
    await pool.query('update news set hidden = true');
    const fetcher = bothFeeds('', ['4119']);
    expect(await collect(fetcher)).toEqual({ received: 1, inserted: 0, skipped: 1, deferred: 0 });
    expect(fetcher.mock.calls).toHaveLength(1); // 피드만 읽고 상세 페이지는 열지 않는다
    expect((await pool.query('select hidden from news')).rows).toEqual([{ hidden: true }]);
  });
  it('피드 주소 뒤에 매번 다른 시각 값을 붙여 CDN 캐시의 낡은 사본을 피한다', async () => {
    const fetcher = bothFeeds('', ['4119']);
    const now = vi.spyOn(Date, 'now');
    now.mockReturnValue(1_800_000_000_000);
    await collect(fetcher);
    now.mockReturnValue(1_800_000_600_000);
    await collect(fetcher);
    const feedUrls = fetcher.mock.calls.map((c) => String(c[0])).filter((u) => u.includes('/magazine/feed/'));
    expect(feedUrls).toEqual(['https://yozm.wishket.com/magazine/feed/?_=1800000000000', 'https://yozm.wishket.com/magazine/feed/?_=1800000600000']);
  });
  it(`한 번에 ${MAX_NEW_PER_RUN}건까지만 받고 나머지는 다음으로 미루며, 상세 페이지는 ${CRAWL_DELAY_MS / 1000}초 간격으로 연다`, async () => {
    const ids = Array.from({ length: MAX_NEW_PER_RUN + 3 }, (_, i) => String(5000 - i));
    expect(await collect(bothFeeds('', ids))).toEqual({ received: ids.length, inserted: MAX_NEW_PER_RUN, skipped: 0, deferred: 3 });
    expect(wait).toHaveBeenCalledTimes(MAX_NEW_PER_RUN - 1);
    expect(wait).toHaveBeenCalledWith(CRAWL_DELAY_MS);
    // 최신 글부터 받고, 다음 수집이 나머지를 이어서 받는다
    expect((await pool.query("select count(*) from news where external_id = 'yozm:5000'")).rows[0].count).toBe('1');
    expect(await collect(bothFeeds('', ids))).toEqual({ received: ids.length, inserted: 3, skipped: MAX_NEW_PER_RUN, deferred: 0 });
  });
  it('발행일을 못 읽으면 그 글만 수집한 시각으로 저장하고 기록을 남긴다', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const before = Date.now();
    await collect(bothFeeds('', ['4119', '4118'], (id) => (id === '4119' ? new Response('x', { status: 503 }) : yozmPage('2026-12-10'))));
    const { rows } = await pool.query('select external_id, published_at from news order by external_id');
    expect(rows.map((r) => r.external_id)).toEqual(['yozm:4118', 'yozm:4119']);
    expect(rows[1].published_at.getTime()).toBeGreaterThanOrEqual(before);
    expect(rows[0].published_at.toISOString()).toBe('2026-12-10T00:00:00.000Z');
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('yozm_date_missing'));
  });
  it('피드를 못 읽으면 실패하고 글은 그대로다', async () => {
    await expect(collect(vi.fn<typeof fetch>().mockResolvedValue(new Response('x', { status: 503 })))).rejects.toThrow();
    expect((await pool.query('select count(*) from news')).rows[0].count).toBe('0');
  });
});
