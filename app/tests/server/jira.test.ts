/** 문의/건의 새 글 → Jira CS 이슈(docs/MONITORING.md): 이슈 내용 만들기, Jira 요청 모양, 글 등록과의 분리 */
import type { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { csIssue, jiraCreator, type JiraCreate } from '../../server/jira.js';
import { APP_URL, emptyTables, openApp, openTestDb } from './helpers.js';

let pool: Pool;
let closeDb: () => Promise<void>;
beforeAll(async () => {
  ({ pool, close: closeDb } = await openTestDb());
});
afterAll(() => closeDb());
beforeEach(() => emptyTables(pool));

const post = { id: 'abc', title: '로그인이 안 돼요', body: '<p>첫 줄</p><p>둘째 줄</p>', authorName: '김하나' };

describe('CS 이슈 내용', () => {
  it('운영은 제목 그대로, 본문·작성자·링크를 설명에 담는다', () => {
    const issue = csIssue('production', APP_URL, post);
    expect(issue.summary).toBe('로그인이 안 돼요');
    expect(issue.text).toBe(`작성자: 김하나\n글 링크: ${APP_URL}/board/abc\n\n첫 줄\n둘째 줄`);
  });

  it('개발계는 제목 앞에 [개발계 테스트]를 붙인다', () => {
    expect(csIssue('development', APP_URL, post).summary).toBe('[개발계 테스트] 로그인이 안 돼요');
  });

  it('제목은 Jira 한도(255자) 안으로 자르고, 이메일은 어디에도 넣지 않는다', () => {
    const issue = csIssue('development', APP_URL, { ...post, title: '가'.repeat(300) });
    expect(Array.from(issue.summary).length).toBeLessThanOrEqual(255);
    expect(JSON.stringify(issue)).not.toContain('@');
  });
});

describe('Jira 요청', () => {
  const config = { baseUrl: 'https://example.atlassian.net', email: 'bot@example.com', token: 'secret-token', projectKey: 'AHA' };

  it('CS 유형으로 이슈를 만드는 요청을 보낸다(인증은 헤더에만)', async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const fake = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(url), init: init ?? {} });
      return new Response('{"key":"AHA-1"}', { status: 201 });
    }) as unknown as typeof fetch;
    await jiraCreator(config, fake)({ summary: '제목', text: '작성자: 김하나\n\n본문' });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe('https://example.atlassian.net/rest/api/3/issue');
    expect(calls[0]!.init.method).toBe('POST');
    const headers = calls[0]!.init.headers as Record<string, string>;
    expect(headers.Authorization).toBe(`Basic ${Buffer.from('bot@example.com:secret-token').toString('base64')}`);
    const body = JSON.parse(String(calls[0]!.init.body)) as { fields: Record<string, unknown> };
    expect(body.fields.project).toEqual({ key: 'AHA' });
    expect(body.fields.issuetype).toEqual({ name: 'CS' });
    expect(body.fields.summary).toBe('제목');
    expect(JSON.stringify(body)).not.toContain('secret-token');
    expect(JSON.stringify(body.fields.description)).toContain('본문');
  });

  describe('진행 중인 스프린트에 넣기(보드 번호가 있을 때)', () => {
    const withBoard = { ...config, boardId: '1' };
    /** 스프린트 조회에는 sprintReply, 이슈 만들기에는 201로 답하고 보낸 요청을 모은다. */
    const fakeJira = (sprintReply: () => Response) => {
      const urls: string[] = [];
      const bodies: Record<string, unknown>[] = [];
      const fake = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
        urls.push(String(url));
        if (String(url).includes('/rest/agile/')) return sprintReply();
        bodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
        return new Response('{"key":"AHA-1"}', { status: 201 });
      }) as unknown as typeof fetch;
      return { fake, urls, bodies };
    };
    const fieldsOf = (body: Record<string, unknown> | undefined) => (body?.fields ?? {}) as Record<string, unknown>;

    it('진행 중인 스프린트가 있으면 이슈를 거기에 넣어 보드의 해야 할 일로 보낸다', async () => {
      const { fake, urls, bodies } = fakeJira(() => new Response('{"values":[{"id":7,"state":"active"}]}', { status: 200 }));
      await jiraCreator(withBoard, fake)({ summary: 'a', text: 'b' });
      expect(urls[0]).toBe('https://example.atlassian.net/rest/agile/1.0/board/1/sprint?state=active');
      expect(fieldsOf(bodies[0]).customfield_10020).toBe(7);
    });

    it('진행 중인 스프린트가 여럿이면 끝나는 날이 가장 늦은 것에 넣는다', async () => {
      const values = [
        { id: 1, endDate: '2026-12-21T09:00:00.000Z' },
        { id: 2, endDate: '2026-12-31T09:00:00.000Z' },
        { id: 3 },
      ];
      const { fake, bodies } = fakeJira(() => new Response(JSON.stringify({ values }), { status: 200 }));
      await jiraCreator(withBoard, fake)({ summary: 'a', text: 'b' });
      expect(fieldsOf(bodies[0]).customfield_10020).toBe(2);
    });

    it('진행 중인 스프린트가 없으면 스프린트 없이(백로그로) 만든다', async () => {
      const { fake, bodies } = fakeJira(() => new Response('{"values":[]}', { status: 200 }));
      await jiraCreator(withBoard, fake)({ summary: 'a', text: 'b' });
      expect(fieldsOf(bodies[0])).not.toHaveProperty('customfield_10020');
    });

    it('스프린트를 못 찾아도(조회 실패) 이슈는 만든다', async () => {
      const { fake, bodies } = fakeJira(() => new Response('nope', { status: 500 }));
      await jiraCreator(withBoard, fake)({ summary: 'a', text: 'b' });
      expect(bodies).toHaveLength(1);
      expect(fieldsOf(bodies[0])).not.toHaveProperty('customfield_10020');
    });
  });

  it('Jira가 거절하면 상태 코드만 담아 던진다(응답 본문·토큰은 담지 않는다)', async () => {
    const fake = vi.fn(async () => new Response('secret-token leaked?', { status: 400 })) as unknown as typeof fetch;
    const error = await jiraCreator(config, fake)({ summary: 'a', text: 'b' }).catch((e: unknown) => e);
    expect(error).toMatchObject({ code: 'jira_400' });
    expect(String((error as Error).message)).not.toContain('secret-token');
  });
});

describe('문의/건의 글 등록과 Jira', () => {
  const write = (world: ReturnType<typeof openApp>, cookie: string, body: Record<string, unknown>) =>
    world.call('/api/posts', { method: 'POST', cookie, body: { category: 'ask', title: '로그인이 안 돼요', body: '<p>첫 줄</p>', ...body } });

  it('문의/건의 새 글이면 CS 이슈를 한 번 만든다', async () => {
    const created: { summary: string; text: string }[] = [];
    const jira: JiraCreate = async (issue) => void created.push(issue);
    const world = openApp(pool, { jira, stage: 'development' });
    const member = await world.join('asker@example.com', { name: '김하나' });
    const response = await write(world, member.cookie, {});
    expect(response.status).toBe(200);
    await vi.waitFor(() => expect(created).toHaveLength(1));
    expect(created[0]!.summary).toBe('[개발계 테스트] 로그인이 안 돼요');
    expect(created[0]!.text).toContain('작성자: 김하나');
    expect(created[0]!.text).not.toContain('asker@example.com');
  });

  it('다른 분류 글은 만들지 않는다', async () => {
    const created: unknown[] = [];
    const world = openApp(pool, { jira: async (issue) => void created.push(issue) });
    const member = await world.join('free@example.com');
    const response = await write(world, member.cookie, { category: 'free' });
    expect(response.status).toBe(200);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(created).toEqual([]);
  });

  it('Jira가 실패해도 글 등록은 성공하고 오류 종류만 남긴다', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    const jira: JiraCreate = () => Promise.reject(Object.assign(new Error('boom secret'), { code: 'jira_500' }));
    const world = openApp(pool, { jira });
    const member = await world.join('asker@example.com');
    const response = await write(world, member.cookie, {});
    expect(response.status).toBe(200);
    await vi.waitFor(() => expect(errors).toHaveBeenCalledWith('jira_failed ask jira_500'));
    errors.mockRestore();
  });
});
