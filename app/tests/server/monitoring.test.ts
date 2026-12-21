/** 오류 수집(Sentry)과 Slack 알림(docs/MONITORING.md): 문의 새 글 알림, Sentry 알림 웹훅 중계, 서버 오류 보내기와 개인정보 지우기 */
import { createHmac } from 'node:crypto';
import * as Sentry from '@sentry/node';
import type { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SlackMessage, SlackSend } from '../../server/alerts.js';
import { createApp } from '../../server/app.js';
import { DEVELOPMENT_URL } from '../../server/collect/geeknews.js';
import type { Monitor } from '../../server/http.js';
import { SENTRY_ALERTS_PER_HOUR } from '../../server/routes/hooks.js';
import { startSentry } from '../../server/sentry.js';
import { APP_URL, emptyTables, openApp, openTestDb, testEnv } from './helpers.js';

let pool: Pool;
let closeDb: () => Promise<void>;
beforeAll(async () => {
  ({ pool, close: closeDb } = await openTestDb());
});
afterAll(() => closeDb());
beforeEach(() => emptyTables(pool));

/** 보낸 메시지를 모으는 가짜 Slack */
function fakeSlack(behavior: 'ok' | 'fail' | 'hang' = 'ok') {
  const sent: SlackMessage[] = [];
  const send: SlackSend = (message) => {
    sent.push(message);
    if (behavior === 'fail') return Promise.reject(Object.assign(new Error('x'), { code: 'slack_500' }));
    if (behavior === 'hang') return new Promise(() => {});
    return Promise.resolve();
  };
  return { sent, send };
}

const allText = (message: SlackMessage) => JSON.stringify(message);
const blockTexts = (message: SlackMessage) => message.blocks.map((block) => block.text);

describe('문의/건의 새 글 Slack 알림', () => {
  const write = (world: ReturnType<typeof openApp>, cookie: string, body: Record<string, unknown>) =>
    world.call('/api/posts', { method: 'POST', cookie, body: { category: 'ask', title: '로그인이 안 돼요', body: '<p>첫 줄</p><p>둘째 줄</p>', ...body } });

  it('작성자 이름·제목·본문(글자)·링크·배포만 보내고 이메일은 보내지 않는다', async () => {
    const slack = fakeSlack();
    const world = openApp(pool, { slack: slack.send, stage: 'development' });
    const member = await world.join('asker@example.com', { name: '김하나' });
    const response = await write(world, member.cookie, {});
    expect(response.status).toBe(200);
    const { post } = (await response.json()) as { post: { id: string } };
    await vi.waitFor(() => expect(slack.sent).toHaveLength(1));
    const message = slack.sent[0]!;
    expect(message.text).toBe('[개발계] 문의/건의 새 글');
    expect(blockTexts(message)).toEqual([
      { type: 'plain_text', text: '[개발계] 문의/건의 새 글', emoji: false },
      { type: 'plain_text', text: '작성자: 김하나\n제목: 로그인이 안 돼요', emoji: false },
      { type: 'plain_text', text: '첫 줄\n둘째 줄', emoji: false },
      { type: 'mrkdwn', text: `<${APP_URL}/board/${post.id}|글 보러 가기>` },
    ]);
    expect(allText(message)).not.toContain('asker@example.com');
  });

  it('멘션·링크·서식은 plain_text에만 들어가서 해석되지 않고, 미리보기 글에는 사용자 글자가 없다', async () => {
    const slack = fakeSlack();
    const world = openApp(pool, { slack: slack.send, stage: 'production' });
    const member = await world.join('asker@example.com', { name: '김하나' });
    const response = await write(world, member.cookie, {
      title: '<!channel> *굵게* <https://evil.example|여기>',
      body: '<p>&lt;!here&gt; 확인 &amp; <a href="https://evil.example">링크</a></p>',
    });
    expect(response.status).toBe(200);
    await vi.waitFor(() => expect(slack.sent).toHaveLength(1));
    const message = slack.sent[0]!;
    expect(message.text).toBe('[운영] 문의/건의 새 글');
    const [, meta, content, link] = message.blocks;
    expect(meta?.text).toEqual({ type: 'plain_text', text: '작성자: 김하나\n제목: <!channel> *굵게* <https://evil.example|여기>', emoji: false });
    expect(content?.text).toEqual({ type: 'plain_text', text: '<!here> 확인 & 링크', emoji: false });
    // mrkdwn 블록은 우리가 만든 글 링크 하나뿐이다
    expect(message.blocks.filter((block) => block.text.type === 'mrkdwn')).toEqual([link]);
  });

  it('긴 본문은 잘라서 …을 붙인다', async () => {
    const slack = fakeSlack();
    const world = openApp(pool, { slack: slack.send });
    const member = await world.join('asker@example.com');
    const response = await write(world, member.cookie, { body: `<p>${'가'.repeat(4000)}</p>` });
    expect(response.status).toBe(200);
    await vi.waitFor(() => expect(slack.sent).toHaveLength(1));
    const content = slack.sent[0]!.blocks[2]!.text.text;
    expect(Array.from(content)).toHaveLength(2500);
    expect(content.endsWith('…')).toBe(true);
  });

  it('관리자 모드 글은 작성자를 "관리자"로 보낸다', async () => {
    const slack = fakeSlack();
    const world = openApp(pool, { slack: slack.send });
    const admin = await world.join('admin@example.com', { role: 'ADMIN', name: '운영자이름' });
    expect((await write(world, admin.cookie, { asAdmin: true })).status).toBe(200);
    await vi.waitFor(() => expect(slack.sent).toHaveLength(1));
    expect(allText(slack.sent[0]!)).toContain('작성자: 관리자');
    expect(allText(slack.sent[0]!)).not.toContain('운영자이름');
  });

  it('문의가 아닌 글, 두 번 누른 같은 글은 알리지 않는다', async () => {
    const slack = fakeSlack();
    const world = openApp(pool, { slack: slack.send });
    const member = await world.join('asker@example.com');
    expect((await write(world, member.cookie, { category: 'free', title: '자유 글이에요' })).status).toBe(200);
    expect((await write(world, member.cookie, {})).status).toBe(200);
    expect((await write(world, member.cookie, {})).status).toBe(200);
    await vi.waitFor(() => expect(slack.sent).toHaveLength(1));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(slack.sent).toHaveLength(1);
  });

  it.each(['fail', 'hang'] as const)('Slack이 %s여도 글은 등록된다', async (behavior) => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    const slack = fakeSlack(behavior);
    const world = openApp(pool, { slack: slack.send });
    const member = await world.join('asker@example.com');
    const response = await write(world, member.cookie, {});
    expect(response.status).toBe(200);
    expect((await pool.query("select 1 from post where category = 'ask'")).rowCount).toBe(1);
    await vi.waitFor(() => expect(slack.sent).toHaveLength(1));
    if (behavior === 'fail') await vi.waitFor(() => expect(errors).toHaveBeenCalledWith('slack_failed ask slack_500'));
    errors.mockRestore();
  });

  it('웹훅이 없으면 보내지 않고 글은 등록된다', async () => {
    const world = openApp(pool);
    const member = await world.join('asker@example.com');
    expect((await write(world, member.cookie, {})).status).toBe(200);
  });
});

describe('가입 Slack 알림', () => {
  const consent = (world: ReturnType<typeof openApp>, cookie: string, type: string) =>
    world.call('/api/me/consent', { method: 'POST', cookie, body: { termsVersion: 'v1', type, name: '윤하늘' } });

  it.each([['INSTRUCTOR', '강사'], ['MANAGER', '매니저']])('%s 신청은 이름·이메일·구분과 승인 화면 링크를 보낸다', async (type, label) => {
    const slack = fakeSlack();
    const world = openApp(pool, { slack: slack.send, stage: 'production' });
    const { cookie } = await world.join('staff@example.com', { consented: false, profile: false });
    expect((await consent(world, cookie, type)).status).toBe(200);
    await vi.waitFor(() => expect(slack.sent).toHaveLength(1));
    expect(blockTexts(slack.sent[0]!)).toEqual([
      { type: 'plain_text', text: '[운영] 강사·매니저 가입 신청', emoji: false },
      { type: 'plain_text', text: `이름: 윤하늘\n이메일: staff@example.com\n구분: ${label}`, emoji: false },
      { type: 'mrkdwn', text: `<${APP_URL}/admin/approvals|승인하러 가기>` },
    ]);
  });

  it('수강생 가입은 회원 관리 링크와 함께 보낸다', async () => {
    const slack = fakeSlack();
    const world = openApp(pool, { slack: slack.send, stage: 'development' });
    const { cookie } = await world.join('student@example.com', { consented: false, profile: false });
    expect((await consent(world, cookie, 'STUDENT')).status).toBe(200);
    await vi.waitFor(() => expect(slack.sent).toHaveLength(1));
    expect(blockTexts(slack.sent[0]!)).toEqual([
      { type: 'plain_text', text: '[개발계] 수강생 가입', emoji: false },
      { type: 'plain_text', text: '이름: 윤하늘\n이메일: student@example.com\n구분: 수강생', emoji: false },
      { type: 'mrkdwn', text: `<${APP_URL}/admin/users|회원 관리 보기>` },
    ]);
  });

  it('거절 뒤 다시 신청해도 보낸다', async () => {
    const slack = fakeSlack();
    const world = openApp(pool, { slack: slack.send });
    const rejected = await world.join('again@example.com', { type: 'INSTRUCTOR', approval: 'rejected', profile: false });
    await pool.query('update member set real_name = $2 where user_id = $1', [rejected.id, '윤하늘']);
    expect((await world.call('/api/me/type', { method: 'POST', cookie: rejected.cookie, body: { type: 'MANAGER' } })).status).toBe(200);
    await vi.waitFor(() => expect(slack.sent).toHaveLength(1));
    expect(allText(slack.sent[0]!)).toContain('again@example.com');
  });
});

describe('POST /api/hooks/sentry', () => {
  const SECRET = 'test-client-secret';
  const alert = (event: Record<string, unknown>) =>
    JSON.stringify({ action: 'triggered', data: { event, triggered_rule: '새 오류' }, installation: { uuid: 'x' } });
  const sign = (body: string, secret = SECRET) => createHmac('sha256', secret).update(body, 'utf8').digest('hex');
  const hook = (world: ReturnType<typeof openApp>, body: string, headers: Record<string, string> = {}) =>
    world.app.request('/api/hooks/sentry', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'sentry-hook-resource': 'event_alert', 'sentry-hook-signature': sign(body), ...headers },
      body,
    });
  const event = {
    title: "TypeError: Cannot read properties of undefined (reading 'x')",
    culprit: 'assets/index.js in render',
    environment: 'production',
    platform: 'javascript',
    web_url: 'https://aha-pg.sentry.io/issues/1/events/abc/',
  };

  it('서명이 맞으면 Origin 없이도 받아 Slack으로 옮긴다', async () => {
    const slack = fakeSlack();
    const world = openApp(pool, { slack: slack.send, sentryHookSecret: SECRET });
    const response = await hook(world, alert(event));
    expect(response.status).toBe(200);
    await vi.waitFor(() => expect(slack.sent).toHaveLength(1));
    expect(slack.sent[0]).toEqual({
      text: '[운영] 화면 오류',
      blocks: [
        { type: 'header', text: { type: 'plain_text', text: '[운영] 화면 오류', emoji: false } },
        { type: 'section', text: { type: 'plain_text', text: `${event.title}\n위치: ${event.culprit}`, emoji: false } },
        { type: 'section', text: { type: 'mrkdwn', text: `<${event.web_url}|Sentry에서 보기>` } },
      ],
    });
  });

  it('개발계 서버 오류는 [개발계] 서버 오류로 보낸다', async () => {
    const slack = fakeSlack();
    const world = openApp(pool, { slack: slack.send, sentryHookSecret: SECRET });
    await hook(world, alert({ ...event, environment: 'development', platform: 'node' }));
    await vi.waitFor(() => expect(slack.sent).toHaveLength(1));
    expect(slack.sent[0]!.text).toBe('[개발계] 서버 오류');
  });

  it('서명이 틀리거나 없으면 401, 비밀 값이 없으면 404', async () => {
    const slack = fakeSlack();
    const world = openApp(pool, { slack: slack.send, sentryHookSecret: SECRET });
    const body = alert(event);
    expect((await hook(world, body, { 'sentry-hook-signature': sign(body, 'wrong') })).status).toBe(401);
    expect((await hook(world, body, { 'sentry-hook-signature': '' })).status).toBe(401);
    expect((await hook(openApp(pool, { slack: slack.send }), body)).status).toBe(404);
    expect(slack.sent).toHaveLength(0);
  });

  it('알림 규칙이 아닌 웹훅은 받기만 하고, 링크가 이상하면 링크를 빼고, 멘션은 plain_text에 남는다', async () => {
    const slack = fakeSlack();
    const world = openApp(pool, { slack: slack.send, sentryHookSecret: SECRET });
    const body = alert({ ...event, title: '<!channel> 오류', web_url: 'javascript:alert(1)' });
    expect((await hook(world, body, { 'sentry-hook-resource': 'installation' })).status).toBe(200);
    expect((await hook(world, body)).status).toBe(200);
    await vi.waitFor(() => expect(slack.sent).toHaveLength(1));
    expect(slack.sent[0]!.blocks).toHaveLength(2);
    expect(slack.sent[0]!.blocks[1]!.text).toEqual({ type: 'plain_text', text: '<!channel> 오류\n위치: assets/index.js in render', emoji: false });
  });

  it(`1시간에 ${SENTRY_ALERTS_PER_HOUR}개까지만 보낸다`, async () => {
    const slack = fakeSlack();
    const world = openApp(pool, { slack: slack.send, sentryHookSecret: SECRET });
    for (let i = 0; i < SENTRY_ALERTS_PER_HOUR + 3; i += 1) {
      expect((await hook(world, alert({ ...event, title: `오류 ${i}` }))).status).toBe(200);
    }
    await vi.waitFor(async () => {
      const { rows } = await pool.query<{ count: number }>("select count from app_rate where key = 'slack:sentry'");
      expect(rows[0]?.count).toBe(SENTRY_ALERTS_PER_HOUR + 3);
    });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(slack.sent).toHaveLength(SENTRY_ALERTS_PER_HOUR);
  });
});

describe('서버 오류 보내기', () => {
  it('예상하지 못한 오류는 500을 주고, 경로 패턴과 함께 monitor로 넘긴다', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    const captured: { error: unknown; where: { method: string; route: string } }[] = [];
    const monitor: Monitor = { captureError: (error, where) => captured.push({ error, where }) };
    const world = openApp(pool, { monitor });
    const boom = new Error('boom');
    world.app.get('/api/test-boom/:id', () => {
      throw boom;
    });
    const response = await world.call('/api/test-boom/hong@example.com');
    expect(response.status).toBe(500);
    expect(captured).toEqual([{ error: boom, where: { method: 'GET', route: '/api/test-boom/:id' } }]);
    errors.mockRestore();
  });

  it('Sentry로 가는 내용에 이메일·쿠키·헤더·본문·사용자 정보가 없다', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    const bodies: string[] = [];
    const transport = (options: Parameters<typeof Sentry.createTransport>[0]) =>
      Sentry.createTransport(options, async (request) => {
        bodies.push(typeof request.body === 'string' ? request.body : new TextDecoder().decode(request.body));
        return { statusCode: 200 };
      });
    const monitor = startSentry('https://public@o0.ingest.us.sentry.io/0', 'preview', transport);
    const world = openApp(pool, { monitor });
    world.app.post('/api/test-boom', () => {
      throw new Error('failed for hong@example.com with "내 글 제목"');
    });
    const member = await world.join('hong@example.com', { name: '홍길동' });
    const response = await world.call('/api/test-boom', {
      method: 'POST',
      cookie: member.cookie,
      body: { title: '내 글 제목', body: '<p>비밀 본문</p>' },
    });
    expect(response.status).toBe(500);
    await Sentry.flush(2000);
    expect(bodies).toHaveLength(1);
    const sent = bodies[0]!;
    expect(sent).toContain('"environment":"development"');
    expect(sent).toContain('POST /api/test-boom');
    expect(sent).toContain('failed for [이메일] with \\"[값]\\"');
    for (const secret of ['hong@example.com', '홍길동', '내 글 제목', '비밀 본문', member.cookie.split('=')[1]!.slice(0, 20), 'ip_address', 'cookies']) {
      expect(sent).not.toContain(secret);
    }
    await Sentry.close();
    errors.mockRestore();
  });
});

describe('느린 요청 알림', () => {
  it('기준을 넘긴 요청은 단계별 시간과 함께 monitor로 넘기고, 응답에 Server-Timing을 단다', async () => {
    const warns = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const slow: { method: string; route: string; totalMs: number; steps: Record<string, number> }[] = [];
    const monitor: Monitor = { captureError: () => {}, captureSlow: (where) => slow.push(where) };
    const world = openApp(pool, { monitor, slowMs: 0 });
    const response = await world.call('/api/bootstrap');
    expect(response.status).toBe(200);
    expect(response.headers.get('Server-Timing')).toMatch(/session;dur=[\d.]+.*total;dur=[\d.]+/);
    expect(slow).toHaveLength(1);
    expect(slow[0]).toMatchObject({ method: 'GET', route: '/api/bootstrap' });
    expect(Object.keys(slow[0]!.steps)).toEqual(expect.arrayContaining(['session', 'limit', 'me', 'users', 'board', 'feeds']));
    const logged = JSON.parse(String(warns.mock.calls[0]?.[0])) as Record<string, unknown>;
    expect(logged).toMatchObject({ event: 'slow_request', route: '/api/bootstrap', status: 200 });
    expect(logged.pool).toEqual({ total: expect.any(Number), idle: expect.any(Number), waiting: expect.any(Number) });
    warns.mockRestore();
  });

  it('원래 오래 걸리는 수집 주소는 5초를 넘겨도 알리지 않는다', async () => {
    const warns = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const slow: { route: string }[] = [];
    const monitor: Monitor = { captureError: () => {}, captureSlow: (where) => slow.push(where) };
    // 개발계 주소로 만든 앱: 잘못된 인증이라 401이어도 기준은 요청 경로로 정한다
    const app = createApp({ pool, env: { ...testEnv, APP_URL: DEVELOPMENT_URL }, cronSecret: 'test-secret', monitor, slowMs: 0 });
    expect((await app.request(`${DEVELOPMENT_URL}/api/cron/geeknews`, { headers: { authorization: 'Bearer wrong' } })).status).toBe(401);
    expect(slow).toHaveLength(0);
    await app.request(`${DEVELOPMENT_URL}/api/health`); // 다른 주소는 같은 기준(0ms)으로 그대로 알린다
    expect(slow).toHaveLength(1);
    warns.mockRestore();
  });

  it('기준 안의 요청은 알리지 않는다', async () => {
    const warns = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const slow: unknown[] = [];
    const monitor: Monitor = { captureError: () => {}, captureSlow: (where) => slow.push(where) };
    const world = openApp(pool, { monitor, slowMs: 60_000 });
    await world.call('/api/bootstrap');
    expect(slow).toEqual([]);
    expect(warns).not.toHaveBeenCalled();
    warns.mockRestore();
  });

  it('Sentry에는 경로 패턴·걸린 시간·단계만 가고 사용자 값은 없다', async () => {
    const warns = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const bodies: string[] = [];
    const transport = (options: Parameters<typeof Sentry.createTransport>[0]) =>
      Sentry.createTransport(options, async (request) => {
        bodies.push(typeof request.body === 'string' ? request.body : new TextDecoder().decode(request.body));
        return { statusCode: 200 };
      });
    const monitor = startSentry('https://public@o0.ingest.us.sentry.io/0', 'preview', transport);
    const world = openApp(pool, { monitor, slowMs: 0 });
    const member = await world.join('hong@example.com', { name: '홍길동' });
    await world.call('/api/bootstrap', { cookie: member.cookie });
    await Sentry.flush(2000);
    const sent = bodies.find((body) => body.includes('느린 요청 GET /api/bootstrap')) ?? '';
    expect(sent).toContain('느린 요청 GET /api/bootstrap');
    expect(sent).toContain('"level":"warning"');
    for (const secret of ['hong@example.com', '홍길동', member.cookie.split('=')[1]!.slice(0, 20)]) expect(sent).not.toContain(secret);
    await Sentry.close();
    warns.mockRestore();
  });
});
