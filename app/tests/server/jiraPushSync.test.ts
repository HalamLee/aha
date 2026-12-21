import { describe, expect, it, vi } from 'vitest';
import { applyBlock, buildBlock, type AdfDoc, type AdfNode, type PullRequestEvent, type SyncEnv } from '../../scripts/jiraPrSync.js';
import { buildComment, devIssueKeys, syncPush, type PushCommit, type PushEvent } from '../../scripts/jiraPushSync.js';

// push → Jira 댓글·본문 "개발계 반영" 구역. AI 없이 규칙대로만 바뀌는지, 중복·건너뜀·PR 구역 보존을 확인한다.
const env: SyncEnv = { baseUrl: 'https://jira.example', email: 'a@b.c', token: 'tok', projects: ['AHA'] };
const REPO = 'https://github.com/HalamLee/aha';
const sha = (n: number): string => n.toString(16).padStart(40, 'a');
const textOf = (n: AdfNode): string => (n.text ?? '') + (n.content ?? []).map(textOf).join('');
const doc = (...content: AdfNode[]): AdfDoc => ({ type: 'doc', version: 1, content });
const userPara: AdfNode = { type: 'paragraph', content: [{ type: 'text', text: '사용자가 쓴 설명' }] };
const commit = (n: number, message: string, extra: Partial<PushCommit> = {}): PushCommit => ({ id: sha(n), message, url: `${REPO}/commit/${sha(n)}`, timestamp: '2026-12-21T05:00:00+09:00', author: { name: 'Lami', username: 'HalamLee' }, ...extra });
const push = (ref: string, commits: PushCommit[], extra: Partial<PushEvent> = {}): PushEvent => ({
  ref, before: sha(900), after: commits.at(-1)?.id ?? sha(901), commits, head_commit: commits.at(-1) ?? null, pusher: { name: 'HalamLee' }, repository: { html_url: REPO }, ...extra,
});

interface Call { method: string; url: string; body?: { body?: AdfDoc; fields?: { description: AdfDoc } } }
/** 이슈별 본문·댓글을 들고 있는 가짜 Jira. status로 이슈 조회 결과를 바꾼다. */
const jiraStub = (opts: { description?: AdfDoc | null; comments?: unknown[]; status?: number; putStatus?: number } = {}) => {
  const calls: Call[] = [];
  const fetchImpl = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? 'GET';
    calls.push({ method, url, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    if (opts.status && opts.status !== 200) return new Response(null, { status: opts.status });
    if (method === 'POST') return new Response('{}', { status: 201 });
    if (method === 'PUT') return new Response(null, { status: opts.putStatus ?? 204 });
    if (url.includes('/comment')) return new Response(JSON.stringify({ comments: opts.comments ?? [], total: (opts.comments ?? []).length }), { status: 200 });
    return new Response(JSON.stringify({ fields: { description: opts.description ?? null, summary: 's' } }), { status: 200 });
  }) as unknown as typeof fetch;
  return { fetchImpl, calls };
};
const methods = (calls: Call[]): string[] => calls.map((c) => c.method);

describe('브랜치 push → 이슈 댓글', () => {
  it('이슈 번호 브랜치 push는 댓글 하나에 커밋 목록·비교 링크를 남긴다', async () => {
    const { fetchImpl, calls } = jiraStub();
    const event = push('refs/heads/AHA-46', [commit(1, 'feat(AHA-46): 첫 커밋\n\n본문'), commit(2, 'fix: 둘째')]);
    const result = await syncPush(event, env, fetchImpl);
    expect(result).toMatchObject({ kind: 'branch', updated: ['AHA-46'] });
    const posts = calls.filter((c) => c.method === 'POST');
    expect(posts).toHaveLength(1);
    expect(posts[0]!.url).toBe('https://jira.example/rest/api/3/issue/AHA-46/comment');
    const text = textOf(posts[0]!.body!.body!);
    expect(text).toContain('AHA-46');
    expect(text).toContain('커밋 2개');
    expect(text).toContain('aaaaaaa feat(AHA-46): 첫 커밋 · HalamLee');
    expect(text).not.toContain('본문');
    expect(text).toContain(`${REPO}/compare/${sha(900)}...${sha(2)}`);
    expect(JSON.stringify(posts[0]!.body)).toContain(`${REPO}/commit/${sha(1)}`);
  });
  it('이 push의 끝 커밋 해시가 이미 댓글에 있으면 다시 달지 않는다', async () => {
    const event = push('refs/heads/AHA-46', [commit(1, 'a'), commit(2, 'b')]);
    const existing = [{ id: '1', body: buildComment(event, 'AHA-46') }];
    const { fetchImpl, calls } = jiraStub({ comments: existing });
    const result = await syncPush(event, env, fetchImpl);
    expect(methods(calls)).not.toContain('POST');
    expect(result.updated).toEqual([]);
    expect(result.skipped[0]).toMatchObject({ key: 'AHA-46', reason: '이 push의 댓글이 이미 있음' });
    // 다른 push(해시가 다름)는 그대로 단다
    const next = jiraStub({ comments: existing });
    await syncPush(push('refs/heads/AHA-46', [commit(3, 'c')]), env, next.fetchImpl);
    expect(methods(next.calls)).toContain('POST');
  });
  it('커밋이 20개를 넘으면 최근 20개만 쓰고 "외 N개"를 적는다', () => {
    const commits = Array.from({ length: 25 }, (_, i) => commit(i + 1, `feat(AHA-46): 커밋 ${i + 1}`));
    const text = textOf(buildComment(push('refs/heads/AHA-46', commits), 'AHA-46'));
    expect(text).toContain('커밋 25개 이상');
    expect(text).toContain('외 5개');
    expect(text).not.toContain('커밋 5 ·');
    expect(text).toContain('커밋 25 ·');
  });
  it('삭제·커밋 0개·번호 없는 브랜치·main은 Jira를 부르지 않는다', async () => {
    const { fetchImpl, calls } = jiraStub();
    const results = await Promise.all([
      syncPush(push('refs/heads/AHA-46', [commit(1, 'a')], { deleted: true }), env, fetchImpl),
      syncPush(push('refs/heads/AHA-46', []), env, fetchImpl),
      syncPush(push('refs/heads/docs-release-flow', [commit(1, 'docs: 정리')]), env, fetchImpl),
      syncPush(push('refs/tags/v1', [commit(1, 'feat(AHA-46): x')]), env, fetchImpl),
    ]);
    expect(calls).toHaveLength(0);
    expect(results.every((r) => r.updated.length === 0 && r.skipped.length === 1)).toBe(true);
  });
  it('이슈를 못 찾으면(404) 건너뛰고 실패로 만들지 않으며, 인증 오류(401)는 던진다', async () => {
    const event = push('refs/heads/AHA-99', [commit(1, 'a')]);
    const missing = jiraStub({ status: 404 });
    expect((await syncPush(event, env, missing.fetchImpl)).skipped).toEqual([{ key: 'AHA-99', reason: '이슈를 찾지 못함(404)' }]);
    await expect(syncPush(event, env, jiraStub({ status: 401 }).fetchImpl)).rejects.toThrow('Jira 조회 실패 AHA-99: 401');
  });
  it('dry-run은 댓글을 달지 않는다', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const { fetchImpl, calls } = jiraStub();
    const result = await syncPush(push('refs/heads/AHA-46', [commit(1, 'a')]), { ...env, dryRun: true }, fetchImpl);
    expect(methods(calls)).not.toContain('POST');
    expect(result.updated).toEqual(['AHA-46']);
    expect(log).toHaveBeenCalled();
    log.mockRestore();
  });
});

describe('main push → 이슈 본문 "운영 반영"', () => {
  const prMerge = (n: number) => commit(n, 'Merge pull request #17 from HalamLee/AHA-46\n\nAHA-46 제목');
  it('PR 병합 push를 "운영 반영" 구역으로 기존 본문 아래 구분선 뒤에 붙이고, 개발계 구역은 건드리지 않는다', async () => {
    const dev: AdfNode[] = [{ type: 'heading', attrs: { level: 3 }, content: [{ type: 'text', text: '개발계 반영' }] }, userPara, { type: 'rule' }];
    const { fetchImpl, calls } = jiraStub({ description: doc(userPara, { type: 'rule' }, ...dev) });
    const result = await syncPush(push('refs/heads/main', [commit(1, 'feat(AHA-46): 기능'), prMerge(2)]), env, fetchImpl);
    expect(result).toMatchObject({ kind: 'prod', updated: ['AHA-46'] });
    expect(methods(calls)).toEqual(['GET', 'PUT']);
    const next = calls[1]!.body!.fields!.description;
    expect(next.content.filter((n) => n.type === 'heading').map(textOf)).toEqual(['개발계 반영', '운영 반영']);
    expect(next.content.slice(0, 5)).toEqual(doc(userPara, { type: 'rule' }, ...dev).content.slice(0, 5));
    const section = next.content.slice(5).map(textOf).join('\n');
    expect(section).toContain('main 커밋: ');
    expect(section).toContain('병합된 브랜치: AHA-46');
    expect(section).toContain('https://aha-sesac.vercel.app');
  });
  it('다시 push하면 운영 구역만 최신으로 바뀐다', async () => {
    const first = jiraStub({ description: doc(userPara) });
    await syncPush(push('refs/heads/main', [prMerge(1)]), env, first.fetchImpl);
    const second = jiraStub({ description: first.calls[1]!.body!.fields!.description });
    await syncPush(push('refs/heads/main', [prMerge(5)]), env, second.fetchImpl);
    const final = second.calls[1]!.body!.fields!.description;
    expect(final.content.filter((n) => n.type === 'heading').map(textOf)).toEqual(['운영 반영']);
    expect(JSON.stringify(final)).toContain(sha(5));
    expect(JSON.stringify(final)).not.toContain(`/commit/${sha(1)}"`);
  });
});

describe('dev push → 이슈 본문 "개발계 반영"', () => {
  const merge = (n: number, branch = 'AHA-44') => commit(n, `Merge branch '${branch}' into dev`);

  it('병합 커밋 메시지와 커밋 제목에서 허용한 프로젝트 키만 찾는다', () => {
    expect(devIssueKeys(push('refs/heads/dev', [commit(1, 'feat(AHA-45): 기능'), merge(2)]), ['AHA'])).toEqual(['AHA-44', 'AHA-45']);
    expect(devIssueKeys(push('refs/heads/dev', [commit(1, 'Merge pull request #17 from HalamLee/AHA-47\n\nAHA-47 제목')]), ['AHA'])).toEqual(['AHA-47']);
    expect(devIssueKeys(push('refs/heads/dev', [commit(1, 'chore: UTF-8 정리\n\n본문에 AHA-9 언급')]), ['AHA'])).toEqual([]);
    expect(devIssueKeys(push('refs/heads/dev', [commit(1, 'feat(ABC-1): 다른 프로젝트')]), ['AHA'])).toEqual([]);
  });
  it('이슈 본문 끝에 구역을 새로 넣고 사용자 본문은 그대로 둔다', async () => {
    const { fetchImpl, calls } = jiraStub({ description: doc(userPara) });
    const event = push('refs/heads/dev', [commit(1, 'feat(AHA-44): 기능'), merge(2)]);
    const result = await syncPush(event, env, fetchImpl);
    expect(result).toMatchObject({ kind: 'dev', updated: ['AHA-44'] });
    expect(methods(calls)).toEqual(['GET', 'PUT']);
    expect(calls[0]!.url).toBe('https://jira.example/rest/api/3/issue/AHA-44?fields=description');
    const next = calls[1]!.body!.fields!.description;
    expect(next.content[0]).toEqual(userPara);
    expect(next.content[1]).toEqual({ type: 'rule' }); // 기존 본문과 구역 사이 구분선
    expect(next.content[2]).toMatchObject({ type: 'heading', attrs: { level: 3 } });
    expect(textOf(next.content[2]!)).toBe('개발계 반영');
    expect(next.content.at(-1)).toEqual({ type: 'rule' });
    const section = next.content.slice(1).map(textOf).join('\n');
    expect(section).toContain('반영 시각: 2026');
    expect(section).toContain('dev 커밋: aaaaaaa');
    expect(section).toContain('병합된 브랜치: AHA-44');
    expect(section).toContain('https://aha-sesac-dev.vercel.app');
    expect(section).toContain('몇 분 걸려요');
    expect(section).toContain('성공 여부는 GitHub·Vercel에서 확인');
    expect(section).not.toMatch(/배포(가|를)? 완료|성공했/);
    expect(JSON.stringify(next)).toContain(`${REPO}/commit/${sha(2)}`);
  });
  it('구역은 이슈마다 하나이고 다시 push하면 최신으로 바뀌며, PR 구역은 그대로다', async () => {
    const pr: PullRequestEvent = { number: 12, title: 'AHA-44 제목', body: '본문', html_url: `${REPO}/pull/12`, state: 'open', head: { ref: 'AHA-44' }, base: { ref: 'main' } };
    const first = jiraStub({ description: applyBlock(doc(userPara), 12, buildBlock(pr)) });
    await syncPush(push('refs/heads/dev', [merge(1)]), env, first.fetchImpl);
    const afterFirst = first.calls[1]!.body!.fields!.description;
    // 다음 push: 이전 결과를 본문으로 들고 있는 이슈
    const second = jiraStub({ description: afterFirst });
    await syncPush(push('refs/heads/dev', [commit(5, 'fix(AHA-44): 수정'), merge(6)]), env, second.fetchImpl);
    const final = second.calls[1]!.body!.fields!.description;
    const heads = final.content.filter((n) => n.type === 'heading').map(textOf);
    expect(heads).toEqual(['PR #12 · AHA-44 제목', '개발계 반영']);
    expect(final.content.filter((n) => n.type === 'rule')).toHaveLength(3); // 기존 본문 뒤 구분선 + 구역 끝줄 2개
    expect(JSON.stringify(final)).toContain(sha(6));
    expect(JSON.stringify(final)).not.toContain(`/commit/${sha(1)}"`);
    expect(final.content[0]).toEqual(userPara);
    // PR 동기화가 다시 돌아도 개발계 반영 구역은 그대로
    const prAgain = applyBlock(final, 12, buildBlock({ ...pr, state: 'closed', merged: true }));
    expect(prAgain.content.filter((n) => n.type === 'heading').map(textOf)).toEqual(['PR #12 · AHA-44 제목', '개발계 반영']);
    expect(JSON.stringify(prAgain)).toContain(sha(6));
  });
  it('최근 커밋은 이 이슈 것만 최대 10개이고, 한 push에 이슈가 여럿이면 각각 처리한다', async () => {
    const many = Array.from({ length: 12 }, (_, i) => commit(i + 1, `feat(AHA-44): 작업 ${i + 1}`));
    const { fetchImpl, calls } = jiraStub({ description: null });
    const event = push('refs/heads/dev', [...many, commit(20, 'feat(AHA-45): 다른 이슈'), merge(21, 'AHA-44'), merge(22, 'AHA-45')]);
    const result = await syncPush(event, env, fetchImpl);
    expect(result.updated).toEqual(['AHA-44', 'AHA-45']);
    const puts = calls.filter((c) => c.method === 'PUT');
    expect(puts.map((c) => c.url.split('/').pop())).toEqual(['AHA-44', 'AHA-45']);
    const text44 = puts[0]!.body!.fields!.description.content.map(textOf).join('\n');
    expect(text44).toContain('최근 커밋 10개');
    expect(text44).not.toContain('다른 이슈');
    expect(text44).toContain('병합된 브랜치: AHA-44');
    expect(puts[1]!.body!.fields!.description.content.map(textOf).join('\n')).toContain('병합된 브랜치: AHA-45');
  });
  it('번호가 없으면 건너뛰고, 이슈 404·수정 400은 실패로 만들지 않는다', async () => {
    const none = jiraStub();
    expect((await syncPush(push('refs/heads/dev', [commit(1, "Merge branch 'main' into dev")]), env, none.fetchImpl)).updated).toEqual([]);
    expect(none.calls).toHaveLength(0);
    const missing = jiraStub({ status: 404 });
    expect((await syncPush(push('refs/heads/dev', [merge(1)]), env, missing.fetchImpl)).skipped).toEqual([{ key: 'AHA-44', reason: '이슈를 찾지 못함(404)' }]);
    const bad = jiraStub({ putStatus: 400 });
    expect((await syncPush(push('refs/heads/dev', [merge(1)]), env, bad.fetchImpl)).skipped).toEqual([{ key: 'AHA-44', reason: '본문을 고치지 못함(400)' }]);
  });
  it('dry-run은 본문을 고치지 않는다', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const { fetchImpl, calls } = jiraStub();
    const result = await syncPush(push('refs/heads/dev', [merge(1)]), { ...env, dryRun: true }, fetchImpl);
    expect(methods(calls)).toEqual(['GET']);
    expect(result.updated).toEqual(['AHA-44']);
    log.mockRestore();
  });
});
