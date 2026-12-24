import type { Pool } from 'pg';
import { XMLParser, XMLValidator } from 'fast-xml-parser';
import { urlKey } from '../urlKey.js';
import { isAiTitle } from './aiTitle.js';

export const GEEKNEWS_FEED = 'https://news.hada.io/rss/news';
export const DEVELOPMENT_URL = 'https://aha-sesac-dev.vercel.app';
const MAX_BYTES = 2 * 1024 * 1024;
const parser = new XMLParser({ ignoreAttributes: false, removeNSPrefix: true, parseTagValue: false });
type Node = Record<string, unknown>;
const object = (value: unknown): Node => typeof value === 'object' && value !== null ? value as Node : {};
const text = (value: unknown): string => typeof value === 'string' ? value.trim() : textValue(object(value)['#text']);
const textValue = (value: unknown): string => typeof value === 'string' ? value.trim() : '';
const array = (value: unknown): unknown[] => value === undefined ? [] : Array.isArray(value) ? value : [value];

/** GeekNews 글의 분류. 제목에 AI 말이 있으면 AI, 아니면 개발이다. */
export const geeknewsCategory = (title: string): 'ai' | 'dev' => (isAiTitle(title) ? 'ai' : 'dev');

export interface GeekNewsEntry { id: string; title: string; url: string; publishedAt: string }

/** 선언된 외부 엔티티는 받지 않고 공식 토픽 주소와 날짜가 있는 Atom만 받는다. */
export function parseGeekNews(xml: string): GeekNewsEntry[] {
  if (Buffer.byteLength(xml) > MAX_BYTES || /<!DOCTYPE|<!ENTITY/i.test(xml) || XMLValidator.validate(xml) !== true) {
    throw new Error('invalid_feed');
  }
  const feed = object(object(parser.parse(xml)).feed);
  const entries = array(feed.entry);
  if (!entries.length || entries.length > 100) throw new Error('invalid_feed');
  return entries.map((raw) => {
    const entry = object(raw);
    const link = array(entry.link).map(object).find((l) => l['@_rel'] === 'alternate' || l['@_rel'] === undefined);
    const rawUrl = text(link?.['@_href']);
    const url = urlKey(rawUrl);
    const parsed = url ? new URL(url) : null;
    const id = text(entry.id);
    const title = text(entry.title);
    const date = text(entry.published ?? entry.updated);
    // 날짜만 있거나 Date.parse가 느슨하게 해석하는 입력은 받지 않는다.
    if (!id || id.length > 1000 || Array.from(title).length < 2 || !parsed || parsed.origin !== 'https://news.hada.io' ||
        parsed.pathname !== '/topic' || !/^\d+$/.test(parsed.searchParams.get('id') ?? '') ||
        !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(date) ||
        !Number.isFinite(Date.parse(date)) ||
        new Date(`${date.slice(0, 10)}T00:00:00Z`).toISOString().slice(0, 10) !== date.slice(0, 10)) throw new Error('invalid_entry');
    return { id, title: Array.from(title).slice(0, 100).join(''), url: url!, publishedAt: new Date(date).toISOString() };
  });
}

export async function collectGeekNews(pool: Pool, fetchFeed: typeof fetch = fetch) {
  const response = await fetchFeed(GEEKNEWS_FEED, { signal: AbortSignal.timeout(15_000), headers: { Accept: 'application/atom+xml, application/xml' } });
  if (!response.ok || !response.body) throw new Error('feed_unavailable');
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_BYTES) throw new Error('feed_too_large');
      chunks.push(value);
    }
  } finally {
    await reader.cancel();
  }
  const entries = parseGeekNews(Buffer.concat(chunks).toString('utf8'));
  const client = await pool.connect();
  let inserted = 0;
  try {
    await client.query('begin');
    for (const entry of entries) {
      const result = await client.query(
        `insert into news (platform, category, outlet, title, url, url_key, published_at, external_id)
         values ('geeknews', $5, 'GeekNews', $1, $2, $2, $3, $4) on conflict do nothing`,
        [entry.title, entry.url, entry.publishedAt, entry.id, geeknewsCategory(entry.title)],
      );
      inserted += result.rowCount ?? 0;
    }
    await client.query('commit');
  } catch (error) {
    await client.query('rollback');
    throw error;
  } finally {
    client.release();
  }
  return { received: entries.length, inserted, skipped: entries.length - inserted };
}
