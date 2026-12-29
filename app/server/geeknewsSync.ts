/**
 * 개발계 → 운영 GeekNews 게시. 두 환경은 DB 비밀번호를 서로 모르므로, 개발계 서버가 운영 서버의 받기 주소를 공유 비밀 키로 서명해 부른다.
 * 서명 = HMAC-SHA256(비밀 키, `${시각}.${본문 원문}`). 시각이 5분 넘게 어긋나면 받지 않는다.
 * 받는 쪽은 운영뿐이고, 같은 글을 다시 받아도 주소(url_key)가 겹치면 건너뛰므로 여러 번 보내도 안전하다.
 */
import { createHmac, timingSafeEqual } from 'node:crypto';
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import type { Pool } from 'pg';
import { z } from 'zod';
import { insightText, jobSchema, longText, newsColumns, saveJobRow, syncNewsSchema } from './routes/admin.js';
import { UNIQUE_VIOLATION } from './errorCode.js';
import { urlKey } from './urlKey.js';

export const PRODUCTION_URL = 'https://aha-sesac.vercel.app';
export const SYNC_PATH = '/api/internal/geeknews';
export const MAX_ITEMS = 50;
/** 채용·뉴스레터는 본문이 길어서 한 번에 이만큼씩만 보낸다(받는 쪽 본문 한도 때문) */
export const CHUNK_ITEMS = 5;
const MAX_AGE_MS = 5 * 60_000;
/** 받는 본문의 한도. 뉴스레터·채용공고 5건(본문 각 20,000자)을 담고도 남는 크기 */
export const MAX_BODY_BYTES = 512 * 1024;

export const sign = (secret: string, timestamp: string, body: string): string =>
  createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex');

/** 서명과 시각이 맞는지. 비밀 키가 없으면 항상 거짓이다. */
export function verify(secret: string | undefined, timestamp: string | undefined, signature: string | undefined, body: string, now = Date.now()): boolean {
  if (!secret?.trim() || !timestamp || !signature || !/^\d{13}$/.test(timestamp)) return false;
  if (Math.abs(now - Number(timestamp)) > MAX_AGE_MS) return false;
  const expected = Buffer.from(sign(secret, timestamp, body));
  const supplied = Buffer.from(signature);
  return supplied.length === expected.length && timingSafeEqual(supplied, expected);
}

/** GeekNews 토픽 주소만 받는다(수집기와 같은 규칙). */
const topicUrl = z.string().max(500).refine((s) => {
  const key = urlKey(s);
  if (!key) return false;
  const url = new URL(key);
  return url.origin === 'https://news.hada.io' && url.pathname === '/topic' && /^\d+$/.test(url.searchParams.get('id') ?? '');
});

const item = z.strictObject({
  title: z.string().trim().refine((s) => [...s].length >= 2 && [...s].length <= 100 && !s.includes('\u0000')),
  url: topicUrl,
  publishedAt: z.string().refine((s) => !Number.isNaN(Date.parse(s))),
  externalId: z.string().min(1).max(1000),
  /** 개발계가 분류한 값. 없으면 개발(이전 형식) */
  category: z.enum(['dev', 'ai']).default('dev'),
  /** 개발계에서 쓴 인사이트·본문. 있으면 같이 저장하고, 이미 있는 글이면 운영의 빈 칸만 채운다 */
  insight: insightText.optional(),
  content: longText.optional(),
});
export type SyncItem = z.infer<typeof item>;

const requestSchema = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('check'), kind: z.enum(['news', 'job']).optional(), urlKeys: z.array(z.string().max(500)).max(MAX_ITEMS * 2) }),
  z.strictObject({ action: z.literal('publish'), items: z.array(item).min(1).max(MAX_ITEMS) }),
  // 관리자가 직접 올린 뉴스레터·채용공고: 관리자 폼과 같은 검사를 거친다
  z.strictObject({ action: z.literal('publishNews'), items: z.array(syncNewsSchema).min(1).max(CHUNK_ITEMS) }),
  z.strictObject({ action: z.literal('publishJobs'), items: z.array(jobSchema).min(1).max(CHUNK_ITEMS) }),
]);
export type SyncRequest = z.infer<typeof requestSchema>;

export interface CheckResult { existing: string[] }
export interface PublishResult { inserted: number; skipped: number }

/** 운영이 받는 쪽. 운영 주소(PRODUCTION_URL)이고 비밀 키가 있을 때만 켜지고, 아니면 모두 404다. */
export function syncReceiver(pool: Pool, appUrl: string, secret: string | undefined): Hono {
  const app = new Hono();
  app.post(SYNC_PATH, bodyLimit({ maxSize: MAX_BODY_BYTES, onError: (c) => c.json({ error: { code: 'too_long', message: 'request body is too large' } }, 413) }), async (c) => {
    const notFound = () => c.json({ error: { code: 'not_found', message: 'not found' } }, 404);
    if (appUrl !== PRODUCTION_URL || !secret?.trim()) return notFound();
    const raw = await c.req.text();
    if (!verify(secret, c.req.header('x-sync-timestamp'), c.req.header('x-sync-signature'), raw)) {
      return c.json({ error: { code: 'forbidden', message: 'invalid signature' } }, 403);
    }
    let json: unknown;
    try { json = JSON.parse(raw); } catch { json = null; }
    const parsed = requestSchema.safeParse(json);
    if (!parsed.success) return c.json({ error: { code: 'bad_request', message: 'invalid body' } }, 400);

    if (parsed.data.action === 'check') {
      const sql = parsed.data.kind === 'job'
        ? 'select url_key from job where url_key = any($1::text[]) union select url_key from job_link where url_key = any($1::text[])'
        : 'select url_key from news where url_key = any($1::text[])';
      const { rows } = await pool.query<{ url_key: string }>(sql, [parsed.data.urlKeys]);
      return c.json({ existing: rows.map((r) => r.url_key) } satisfies CheckResult);
    }
    if (parsed.data.action === 'publishNews' || parsed.data.action === 'publishJobs') return c.json(await saveMany(pool, parsed.data));
    // inserted = 새로 저장한 글 + 이미 있던 글의 빈 인사이트·본문을 채운 글. 운영의 값은 덮어쓰지 않는다 [AHA-74]
    let inserted = 0;
    for (const entry of parsed.data.items) {
      const key = urlKey(entry.url)!;
      try {
        const result = await pool.query(
          `insert into news (platform, category, outlet, title, url, url_key, published_at, external_id, insight, content)
           values ('geeknews', $5, 'GeekNews', $1, $2, $2, $3::timestamptz, $4, nullif(btrim($6), ''), coalesce($7, ''))
           on conflict (url_key) do update set
             insight = case when coalesce(btrim(news.insight), '') = '' then coalesce(excluded.insight, news.insight) else news.insight end,
             content = case when news.content = '' then excluded.content else news.content end,
             updated_at = now()
           where (coalesce(btrim(news.insight), '') = '' and excluded.insight is not null) or (news.content = '' and excluded.content <> '')`,
          [entry.title, key, new Date(entry.publishedAt).toISOString(), entry.externalId, entry.category, entry.insight ?? null, entry.content ?? null],
        );
        inserted += result.rowCount ?? 0;
      } catch (error) {
        if (!isUnique(error)) throw error; // 주소는 다르지만 외부 번호가 같은 글은 이전처럼 건너뛴다
      }
    }
    return c.json({ inserted, skipped: parsed.data.items.length - inserted } satisfies PublishResult);
  });
  return app;
}

const isUnique = (e: unknown): boolean => typeof e === 'object' && e !== null && (e as { code?: string }).code === UNIQUE_VIOLATION;

/** 뉴스레터·채용공고 저장. 같은 원문 링크가 이미 있으면 건너뛴다(여러 번 보내도 안전). 만든 사람은 비워 둔다(개발계 관리자는 운영 회원이 아니다). */
async function saveMany(pool: Pool, request: Extract<SyncRequest, { action: 'publishNews' | 'publishJobs' }>): Promise<PublishResult> {
  let inserted = 0;
  const run = async (save: () => Promise<boolean>) => {
    try { if (await save()) inserted += 1; } catch (error) { if (!isUnique(error)) throw error; }
  };
  if (request.action === 'publishNews') {
    for (const v of request.items) {
      await run(async () => {
        const key = urlKey(v.url)!;
        if ((await pool.query('select 1 from news where url_key = $1', [key])).rowCount) return false;
        await pool.query(
          `insert into news (platform, platform_etc, category, outlet, title, summary, url, content, published_at, hidden, insight, url_key, created_by)
           values ($1, $2, $3, $4, $5, $6, $7, $8, $9::timestamptz, $10, $11, $12, null)`,
          [...newsColumns(v), key],
        );
        return true;
      });
    }
  } else {
    for (const v of request.items) await run(async () => (await saveJobRow(pool, v, null)).kind === 'ok');
  }
  return { inserted, skipped: request.items.length - inserted };
}

/** 개발계가 운영을 부르는 쪽. 응답이 정상이 아니면 던진다(주소·값은 오류에 담지 않는다). */
export async function callProduction<T>(secret: string, request: SyncRequest, fetchImpl: typeof fetch = fetch): Promise<T> {
  const body = JSON.stringify(request);
  const timestamp = String(Date.now());
  const response = await fetchImpl(`${PRODUCTION_URL}${SYNC_PATH}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-sync-timestamp': timestamp, 'x-sync-signature': sign(secret, timestamp, body) },
    body,
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw Object.assign(new Error('production_rejected'), { status: response.status });
  return (await response.json()) as T;
}
