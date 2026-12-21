import { describe, expect, it, vi } from 'vitest';
import { applyBlock, buildBlock, issueKeys, markdownToAdf, syncPullRequest, type AdfDoc, type AdfNode, type PullRequestEvent, type SyncEnv } from '../../scripts/jiraPrSync.js';

// PR 제목·본문을 Jira 이슈 본문 구역으로 옮기는 스크립트(GitHub Actions에서 실행). AI 없이 규칙대로만 바뀌는지 확인한다.
const pr = (extra: Partial<PullRequestEvent> = {}): PullRequestEvent => ({
  number: 12, title: 'AHA-40 채용공고·뉴스레터 운영 게시', body: '## 요약\n- 첫째\n- **둘째** `코드`', html_url: 'https://github.com/HalamLee/aha/pull/12',
  state: 'open', head: { ref: 'dev' }, base: { ref: 'main' }, ...extra,
});
const env: SyncEnv = { baseUrl: 'https://jira.example', email: 'a@b.c', token: 'tok', projects: ['AHA'] };
const textOf = (n: AdfNode): string => (n.text ?? '') + (n.content ?? []).map(textOf).join('');
const doc = (...content: AdfNode[]): AdfDoc => ({ type: 'doc', version: 1, content });
const userPara: AdfNode = { type: 'paragraph', content: [{ type: 'text', text: '사용자가 쓴 설명' }] };

describe('이슈 번호 찾기', () => {
  it('제목과 브랜치 이름에서 허용한 프로젝트 키만 찾고, 본문의 언급은 보지 않는다', () => {
    expect(issueKeys({ title: 'AHA-40 기능', head: { ref: 'dev' } }, ['AHA'])).toEqual(['AHA-40']);
    expect(issueKeys({ title: '기능', head: { ref: 'aha-41' } }, ['AHA'])).toEqual(['AHA-41']);
    expect(issueKeys({ title: 'AHA-1, AHA-2 그리고 AHA-1', head: { ref: 'x' } }, ['AHA'])).toEqual(['AHA-1', 'AHA-2']);
    expect(issueKeys({ title: 'UTF-8 지원', head: { ref: 'main' } }, ['AHA'])).toEqual([]);
  });
});

describe('마크다운 → ADF', () => {
  it('제목·목록·굵게·코드·링크를 바꾼다', () => {
    const nodes = markdownToAdf('## 요약\n\n- 하나 **굵게**\n  - 안쪽\n- 둘 `code` [링크](https://x.y/z)\n\n1. 순서\n\n문장 한 줄\n둘째 줄');
    expect(nodes.map((n) => n.type)).toEqual(['heading', 'bulletList', 'orderedList', 'paragraph']);
    const list = nodes[1]!;
    expect(list.content).toHaveLength(2);
    expect(list.content![0]!.content!.map((n) => n.type)).toEqual(['paragraph', 'bulletList']);
    const second = list.content![1]!.content![0]!.content!;
    expect(second.find((n) => n.text === 'code')!.marks).toEqual([{ type: 'code' }]);
    expect(second.find((n) => n.text === '링크')!.marks).toEqual([{ type: 'link', attrs: { href: 'https://x.y/z' } }]);
    expect(nodes[3]!.content!.map((n) => n.type)).toEqual(['text', 'hardBreak', 'text']);
  });
  it('코드 블록·표·인용·체크박스를 바꾸고, 본문의 가로줄과 주석은 뺀다', () => {
    const nodes = markdownToAdf('```ts\nconst a = 1\n```\n\n| 이름 | 값 |\n| --- | --- |\n| a | 1 |\n\n> 인용 문장\n\n- [x] 끝\n- [ ] 남음\n\n---\n\n<!-- 숨김 -->끝');
    expect(nodes.map((n) => n.type)).toEqual(['codeBlock', 'table', 'blockquote', 'bulletList', 'paragraph']);
    expect(nodes[0]!.attrs).toEqual({ language: 'ts' });
    expect(nodes[1]!.content!.map((r) => r.content!.map((c) => c.type))).toEqual([['tableHeader', 'tableHeader'], ['tableCell', 'tableCell']]);
    expect(textOf(nodes[3]!)).toContain('☑ 끝');
    expect(textOf(nodes[3]!)).toContain('☐ 남음');
  });
  it('코드와 굵게가 겹쳐도 Jira가 받지 않는 표시 조합을 만들지 않는다', () => {
    const [p] = markdownToAdf('**`x`** 와 [`y`](https://a.b)');
    const marks = p!.content!.map((n) => (n.marks ?? []).map((m) => m.type));
    expect(marks.every((m) => !(m.includes('code') && m.includes('strong')))).toBe(true);
  });
});

describe('구역 만들기와 덮어쓰기', () => {
  it('열림 구역에 상태·링크·브랜치·본문이 들어가고 가로줄로 끝난다', () => {
    const block = buildBlock(pr());
    expect(block[0]).toMatchObject({ type: 'heading', attrs: { level: 3 } });
    expect(textOf(block[0]!)).toBe('PR #12 · AHA-40 채용공고·뉴스레터 운영 게시');
    const meta = textOf(block[1]!);
    expect(meta).toContain('상태: 열림');
    expect(meta).toContain('https://github.com/HalamLee/aha/pull/12');
    expect(meta).toContain('dev → main');
    expect(block.at(-1)).toEqual({ type: 'rule' });
  });
  it('병합되면 상태와 병합 커밋이 최종으로 바뀐다', () => {
    const merged = buildBlock(pr({ state: 'closed', merged: true, merged_at: '2026-12-21T07:00:00Z', merged_by: { login: 'HalamLee' }, merge_commit_sha: 'abcdef1234567' }));
    const meta = textOf(merged[1]!);
    expect(meta).toContain('상태: 병합됨');
    expect(meta).toContain('HalamLee');
    expect(meta).toContain('병합 커밋: abcdef1');
    expect(textOf(buildBlock(pr({ state: 'closed', merged: false }))[1]!)).toContain('닫힘 (병합하지 않음)');
  });
  it('사용자 본문은 두고 같은 PR 구역만 갈아 끼우며, 다른 PR 구역은 그대로 둔다', () => {
    const first = applyBlock(doc(userPara), 12, buildBlock(pr()));
    const other = applyBlock(first, 13, buildBlock(pr({ number: 13, title: 'AHA-40 다른 PR', body: '다른 본문' })));
    const updated = applyBlock(other, 12, buildBlock(pr({ title: 'AHA-40 제목 수정', body: '새 본문' })));
    const heads = updated.content.filter((n) => n.type === 'heading' && n.attrs?.level === 3).map(textOf);
    expect(heads).toEqual(['PR #12 · AHA-40 제목 수정', 'PR #13 · AHA-40 다른 PR']);
    expect(updated.content[0]).toEqual(userPara);
    expect(updated.content[1]).toEqual({ type: 'rule' }); // 기존 본문과 PR 구역 사이 구분선
    expect(JSON.stringify(updated)).not.toContain('첫째');
    expect(applyBlock(updated, 12, buildBlock(pr({ title: 'AHA-40 제목 수정', body: '새 본문' })))).toEqual(updated); // 멱등
    expect(applyBlock(null, 5, buildBlock(pr({ number: 5 }))).content[0]).toMatchObject({ type: 'heading' });
  });
  it('본문이 너무 길면 자른다', () => {
    const long = textOf({ type: 'x', content: buildBlock(pr({ body: 'a'.repeat(30_000) })) });
    expect(long.length).toBeLessThan(21_000);
    expect(long).toContain('여기까지만 옮겼어요');
  });
});

describe('Jira 호출', () => {
  const jiraStub = (existing: AdfDoc | null, status = 200) => {
    const calls: { method: string; url: string; body?: { fields: { description: AdfDoc } } }[] = [];
    const fetchImpl = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      calls.push({ method: init?.method ?? 'GET', url, body: init?.body ? JSON.parse(String(init.body)) : undefined });
      if (init?.method === 'PUT') return new Response(null, { status: status === 200 ? 204 : status });
      return new Response(JSON.stringify({ fields: { description: existing } }), { status });
    }) as unknown as typeof fetch;
    return { fetchImpl, calls };
  };
  it('이슈 본문을 읽어 구역을 갱신하고 인증 헤더를 보낸다', async () => {
    const { fetchImpl, calls } = jiraStub(doc(userPara));
    const result = await syncPullRequest(pr(), env, fetchImpl);
    expect(result.updated).toEqual(['AHA-40']);
    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual(['GET https://jira.example/rest/api/3/issue/AHA-40?fields=description', 'PUT https://jira.example/rest/api/3/issue/AHA-40']);
    expect(calls[1]!.body!.fields.description.content[0]).toEqual(userPara);
    expect(calls[1]!.body!.fields.description.content[1]).toEqual({ type: 'rule' });
    expect(textOf(calls[1]!.body!.fields.description.content[2]!)).toContain('PR #12');
    const headers = (fetchImpl as unknown as { mock: { calls: [unknown, RequestInit][] } }).mock.calls[0]![1].headers as Record<string, string>;
    expect(headers.authorization).toBe(`Basic ${Buffer.from('a@b.c:tok').toString('base64')}`);
  });
  it('이슈 번호가 없으면 Jira를 부르지 않는다', async () => {
    const { fetchImpl, calls } = jiraStub(null);
    const result = await syncPullRequest(pr({ title: '번호 없는 PR' }), env, fetchImpl);
    expect(calls).toHaveLength(0);
    expect(result.updated).toEqual([]);
    expect(result.skipped).toHaveLength(1);
  });
  it('이슈를 못 찾으면 건너뛰고, 서버 오류는 던진다', async () => {
    const missing = jiraStub(null, 404);
    expect((await syncPullRequest(pr(), env, missing.fetchImpl)).skipped).toEqual([{ key: 'AHA-40', reason: '이슈를 찾지 못함(404)' }]);
    const denied = jiraStub(null, 401);
    await expect(syncPullRequest(pr(), env, denied.fetchImpl)).rejects.toThrow('Jira 조회 실패 AHA-40: 401');
  });
  it('dry-run은 쓰지 않는다', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const { fetchImpl, calls } = jiraStub(null);
    await syncPullRequest(pr(), { ...env, dryRun: true }, fetchImpl);
    expect(calls.map((c) => c.method)).toEqual(['GET']);
  });
});
