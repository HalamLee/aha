/**
 * 요즘IT(yozm.wishket.com) 수집. 공식 RSS에는 발행 시각이 없어서, 새 글마다 상세 페이지를 열어 발행일을 읽는다.
 * robots.txt의 Crawl-delay(5초)를 지켜 상세 페이지는 순서대로 5초 간격으로 열고, 한 번에 새 글 MAX_NEW_PER_RUN건까지만 받는다(나머지는 다음 수집에 받는다).
 * 본문은 저장하지 않는다. 제목·주소·발행일·분류만 넣고 원문은 링크로 보낸다.
 */
import type { Pool } from 'pg';
import { XMLParser, XMLValidator } from 'fast-xml-parser';
import { urlKey } from '../urlKey.js';
import { AUTO_SOURCES } from './autoSources.js';
import { isAiTitle } from './aiTitle.js';

export const YOZM_FEED = 'https://yozm.wishket.com/magazine/feed/';
const ORIGIN = 'https://yozm.wishket.com';
const MAX_BYTES = 3 * 1024 * 1024;
export const MAX_NEW_PER_RUN = 8;
export const CRAWL_DELAY_MS = 5000;
const USER_AGENT = 'Mozilla/5.0 (compatible; AhaFeedBot/1.0)';
const parser = new XMLParser({ ignoreAttributes: false, removeNSPrefix: true, parseTagValue: false });
type Node = Record<string, unknown>;
const object = (v: unknown): Node => (typeof v === 'object' && v !== null ? (v as Node) : {});
const text = (v: unknown): string => (typeof v === 'string' ? v.trim() : typeof object(v)['#text'] === 'string' ? (object(v)['#text'] as string).trim() : '');
const array = (v: unknown): unknown[] => (v === undefined ? [] : Array.isArray(v) ? v : [v]);

export interface YozmEntry { id: string; title: string; url: string }

/** RSS 2.0에서 요즘IT 글 주소(/magazine/detail/숫자)인 항목만 읽는다. 잘못된 항목은 건너뛴다. */
export function parseYozm(xml: string): YozmEntry[] {
  if (Buffer.byteLength(xml) > MAX_BYTES || /<!DOCTYPE|<!ENTITY/i.test(xml) || XMLValidator.validate(xml) !== true) throw new Error('invalid_feed');
  const items = array(object(object(object(parser.parse(xml)).rss).channel).item);
  const entries: YozmEntry[] = [];
  for (const raw of items) {
    const item = object(raw);
    const url = urlKey(text(item.link));
    const parsed = url ? new URL(url) : null;
    const id = /^\/magazine\/detail\/(\d+)$/.exec(parsed?.pathname ?? '')?.[1];
    const title = Array.from(text(item.title)).slice(0, 100).join('');
    if (!url || !parsed || parsed.origin !== ORIGIN || !id || Array.from(title).length < 2) continue;
    entries.push({ id: `yozm:${id}`, title, url });
  }
  if (!entries.length) throw new Error('invalid_feed');
  return entries;
}

/** 요즘IT 글의 카테고리(주소의 영문 이름, 예: develop·plan·ai). 상세 페이지의 카테고리 링크에서 읽는다. */
export const parseYozmCategory = (html: string): string | null => /data-testid="category-link"[^>]*href="\/magazine\/list\/([a-z]+)\/?"/.exec(html)?.[1] ?? null;

/** 핀테크 글로 볼 제목 말(요즘IT에는 핀테크 카테고리가 없다) */
const FINTECH_TITLE = /핀테크|금융|결제|송금|뱅킹|증권|보험|대출|카드사/;

/**
 * 요즘IT 카테고리를 우리 분류(핀테크·PM·AI·개발)로 바꾼다. 위에서부터 먼저 맞는 것을 따른다.
 * ① 제목에 핀테크 말이 있으면 핀테크, ② 카테고리가 ai이거나 제목에 AI 말이 있으면 AI, ③ 개발(develop)은 개발,
 * ④ 나머지(기획·디자인·비즈니스·커리어 등)는 PM이다. 카테고리를 못 읽으면 제목으로만 가르고, 그래도 없으면 PM이다.
 */
export const yozmCategory = (flag: string | null, title: string): 'fintech' | 'pm' | 'dev' | 'ai' =>
  FINTECH_TITLE.test(title) ? 'fintech' : flag === 'ai' || isAiTitle(title) ? 'ai' : flag === 'develop' ? 'dev' : 'pm';

/** 상세 페이지에서 발행일(YYYY-MM-DD)을 읽는다. 없거나 날짜가 아니면 null이다. */
export function parseYozmDate(html: string): string | null {
  const ymd = /<meta name="date" content="(\d{4}-\d\d-\d\d)"/.exec(html)?.[1] ?? /"datePublished":"(\d{4}-\d\d-\d\d)T/.exec(html)?.[1];
  if (!ymd) return null;
  const d = new Date(`${ymd}T00:00:00Z`);
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === ymd ? ymd : null;
}

async function readText(response: Response): Promise<string> {
  if (!response.ok || !response.body) throw new Error('unavailable');
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_BYTES) throw new Error('too_large');
      chunks.push(value);
    }
  } finally {
    await reader.cancel();
  }
  return Buffer.concat(chunks).toString('utf8');
}

const get = (fetchImpl: typeof fetch, url: string, accept: string) =>
  fetchImpl(url, { signal: AbortSignal.timeout(15_000), headers: { Accept: accept, 'User-Agent': USER_AGENT } }).then(readText);

export interface YozmResult { received: number; inserted: number; skipped: number; deferred: number }

export async function collectYozm(
  pool: Pool,
  fetchImpl: typeof fetch = fetch,
  wait: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms)),
): Promise<YozmResult> {
  // 피드는 CDN 캐시를 타서 몇 시간 지난 사본이 올 수 있다(Cache-Control 헤더로는 못 피한다). 주소 뒤에 매번 다른 값을 붙여 새 사본을 받는다
  const entries = parseYozm(await get(fetchImpl, `${YOZM_FEED}?_=${Date.now()}`, 'application/rss+xml, application/xml'));
  const { rows } = await pool.query<{ url_key: string }>('select url_key from news where url_key = any($1::text[])', [entries.map((e) => e.url)]);
  const known = new Set(rows.map((r) => r.url_key));
  const fresh = entries.filter((e) => !known.has(e.url));
  const batch = fresh.slice(0, MAX_NEW_PER_RUN);
  const { platform, outlet } = AUTO_SOURCES.yozm;
  let inserted = 0;
  for (const [i, entry] of batch.entries()) {
    if (i > 0) await wait(CRAWL_DELAY_MS);
    let ymd: string | null = null;
    let flag: string | null = null;
    try {
      const page = await get(fetchImpl, entry.url, 'text/html');
      ymd = parseYozmDate(page);
      flag = parseYozmCategory(page);
    } catch { /* 날짜를 못 읽으면 아래에서 수집한 시각으로 대신하고, 카테고리를 못 읽으면 PM으로 둔다 */ }
    if (!ymd) console.warn(JSON.stringify({ event: 'yozm_date_missing', id: entry.id }));
    const publishedAt = ymd ? new Date(`${ymd}T09:00:00+09:00`).toISOString() : new Date().toISOString();
    const result = await pool.query(
      `insert into news (platform, category, outlet, title, url, url_key, published_at, external_id)
       values ($1, $2, $3, $4, $5, $5, $6, $7) on conflict do nothing`,
      [platform, yozmCategory(flag, entry.title), outlet, entry.title, entry.url, publishedAt, entry.id],
    );
    inserted += result.rowCount ?? 0;
  }
  return { received: entries.length, inserted, skipped: entries.length - fresh.length, deferred: fresh.length - batch.length };
}
