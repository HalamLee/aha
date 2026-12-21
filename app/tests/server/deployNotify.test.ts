import { describe, expect, it, vi } from 'vitest';
import { buildPayload, collectIssues, describeCommit, deployIssueKeys, shouldNotify, targetOf, type DeployEvent, type DeployIssue } from '../../scripts/deployNotify.js';
import type { SyncEnv } from '../../scripts/jiraPrSync.js';

const PROD = 'Vercel \u2013 aha-sesac';
const DEV = 'Vercel \u2013 aha-sesac-dev';
const BASE = 'https://jira.example';
const jiraEnv: SyncEnv = { baseUrl: BASE, email: 'a@b.c', token: 'tok', projects: ['AHA'] };
const event = (message: string, extra: Partial<DeployEvent> = {}): DeployEvent => ({
  context: PROD, state: 'success', sha: 'b90c9c379d081f3e5f3bd9cf91232bc63594f3a8', target_url: 'https://vercel.example/d', description: 'Deployment has completed',
  commit: { commit: { message } }, repository: { full_name: 'HalamLee/aha' }, ...extra,
});
const PR_MERGE = 'Merge pull request #18 from HalamLee/AHA-51\n\nAHA-51 팀 작업 지침 정리';

describe('알림 대상', () => {
  it('운영·개발계의 최종 결과만 보내고 진행 중·취소·다른 프로젝트는 건너뛴다', () => {
    expect(shouldNotify({ context: PROD, state: 'success' })).toBe(true);
    expect(shouldNotify({ context: DEV, state: 'failure' })).toBe(true);
    expect(shouldNotify({ context: DEV, state: 'pending' })).toBe(false);
    expect(shouldNotify({ context: PROD, state: 'success', description: 'Canceled by Ignored Build Step' })).toBe(false);
    expect(shouldNotify({ context: 'Vercel \u2013 aha-prototype', state: 'success' })).toBe(false);
    expect(targetOf(DEV)?.label).toBe('개발계');
    expect(targetOf(PROD)?.label).toBe('운영');
  });
});

describe('커밋 설명', () => {
  it('병합 PR은 둘째 줄을 제목으로, 번호를 PR로 쓴다', () => {
    expect(describeCommit(PR_MERGE)).toEqual({ title: 'AHA-51 팀 작업 지침 정리', prNumber: '18', mainSync: false });
  });
  it('일반 커밋은 첫 줄, main을 dev에 맞춘 병합은 표시한다', () => {
    expect(describeCommit('feat(AHA-1): 기능\n\n본문')).toEqual({ title: 'feat(AHA-1): 기능', mainSync: false });
    expect(describeCommit("Merge branch 'main' into dev")).toMatchObject({ mainSync: true });
    expect(describeCommit("Merge branch 'AHA-52' into dev").mainSync).toBe(false);
  });
});

describe('이슈 번호 찾기', () => {
  it('병합 메시지 앞부분과 들어온 커밋 제목에서 허용한 프로젝트 키만 번호순으로 찾는다', () => {
    expect(deployIssueKeys("Merge branch 'AHA-52' into dev", ['feat(AHA-9): 가', 'fix(AHA-10): 나', 'chore: UTF-8 정리', 'feat(ABC-1): 다른 프로젝트'], ['AHA'])).toEqual(['AHA-9', 'AHA-10', 'AHA-52']);
  });
  it('본문에서 언급한 번호는 보지 않고, main 동기화 병합은 비운다', () => {
    expect(deployIssueKeys('feat: 기능\n\n\n\n본문 AHA-9 언급', [], ['AHA'])).toEqual([]);
    expect(deployIssueKeys("Merge branch 'main' into dev", ['feat(AHA-51): x'], ['AHA'])).toEqual([]);
  });
});

describe('Slack 메시지', () => {
  const target = targetOf(PROD)!;
  const base = { target, ok: true, sha: 'b90c9c379d', title: '제목', links: '<https://x|PR #18 보기>', mainSync: false };
  const issueBlocks = (p: Record<string, unknown>): string[] => (p.blocks as { text: { text: string } }[]).slice(2, -1).map((b) => b.text.text);
  const issueText = (p: Record<string, unknown>): string => issueBlocks(p).join('\n');
  it('이슈를 번호 링크와 제목의 목록으로 보여 준다', () => {
    const issues: DeployIssue[] = [{ key: 'AHA-51', url: `${BASE}/browse/AHA-51`, summary: '팀 작업 지침 정리' }, { key: 'AHA-53', url: `${BASE}/browse/AHA-53` }];
    const p = buildPayload({ ...base, issues });
    expect(p.text).toBe('[운영] 운영 배포 완료');
    expect(issueText(p)).toBe(`*배포된 Jira 이슈 2개*\n\u2022 <${BASE}/browse/AHA-51|AHA-51> 팀 작업 지침 정리\n\u2022 <${BASE}/browse/AHA-53|AHA-53>`);
  });
  it('제목의 특수문자는 가려서 링크가 깨지지 않게 하고, 이슈가 아무리 많아도 전부 보여 준다', () => {
    const many = Array.from({ length: 17 }, (_, i) => ({ key: `AHA-${i + 1}`, url: `${BASE}/browse/AHA-${i + 1}`, summary: i === 0 ? 'A <b> & C' : '제목' }));
    const text = issueText(buildPayload({ ...base, issues: many }));
    expect(text).toContain('A &lt;b&gt; &amp; C');
    expect(text).toContain('*배포된 Jira 이슈 17개*');
    expect(text.match(/\u2022 </g)).toHaveLength(17);
    expect(text).not.toContain('외 ');
  });
  it('문단 길이 한도(3000자)를 넘으면 여러 문단으로 나눠도 하나도 빠지지 않는다', () => {
    const long = 'ㄱ'.repeat(200);
    const many = Array.from({ length: 60 }, (_, i) => ({ key: `AHA-${i + 1}`, url: `${BASE}/browse/AHA-${i + 1}`, summary: long }));
    const blocks = issueBlocks(buildPayload({ ...base, issues: many }));
    expect(blocks.length).toBeGreaterThan(1);
    expect(blocks.every((t) => t.length <= 3000)).toBe(true);
    expect(blocks.join('\n').match(/\u2022 </g)).toHaveLength(60);
  });
  it('실패·개발계는 이름이 바뀌고, 이슈가 없거나 main 동기화면 이유를 적는다', () => {
    expect(buildPayload({ ...base, target: targetOf(DEV)!, ok: false, issues: [] }).text).toBe('[개발계] 개발계 배포 실패');
    expect(issueText(buildPayload({ ...base, issues: [] }))).toContain('연결된 이슈를 찾지 못했어요');
    expect(issueText(buildPayload({ ...base, issues: [], mainSync: true }))).toContain('새 작업은 없어요');
  });
});

/** 가짜 GitHub·Jira. Jira는 failFor 이슈만 실패한다. */
const stub = (opts: { titles?: string[]; failFor?: string[]; githubOk?: boolean } = {}) => {
  const urls: string[] = [];
  const fetchImpl = vi.fn(async (input: string | URL | Request) => {
    const url = String(input);
    urls.push(url);
    if (url.includes('/compare/')) return new Response(JSON.stringify({ commits: (opts.titles ?? []).map((t) => ({ commit: { message: `${t}\n\n본문` } })) }), { status: 200 });
    if (url.includes('api.github.com') && url.includes('/commits/')) return opts.githubOk === false ? new Response(null, { status: 403 }) : new Response(JSON.stringify({ parents: [{ sha: 'p'.repeat(40) }] }), { status: 200 });
    const key = /issue\/([A-Z]+-\d+)/.exec(url)?.[1] ?? '';
    if (opts.failFor?.includes(key)) return new Response(null, { status: 404 });
    return new Response(JSON.stringify({ fields: { summary: `${key} 제목` } }), { status: 200 });
  }) as unknown as typeof fetch;
  return { fetchImpl, urls };
};

describe('이슈 목록 수집', () => {
  const env = { jira: jiraEnv, githubToken: 't', jiraBaseUrl: BASE, projects: ['AHA'] };
  it('병합으로 들어온 커밋 제목까지 보고 제목을 읽어 목록을 만든다', async () => {
    const { fetchImpl, urls } = stub({ titles: ['feat(AHA-51): 지침', 'fix(AHA-53): 알림'] });
    const issues = await collectIssues(event(PR_MERGE), env, fetchImpl);
    expect(issues).toEqual([
      { key: 'AHA-51', url: `${BASE}/browse/AHA-51`, summary: 'AHA-51 제목' },
      { key: 'AHA-53', url: `${BASE}/browse/AHA-53`, summary: 'AHA-53 제목' },
    ]);
    expect(urls.some((u) => u.includes('/compare/'))).toBe(true);
  });
  it('제목을 못 읽거나 GitHub 조회가 막혀도 번호와 링크는 낸다', async () => {
    const { fetchImpl } = stub({ failFor: ['AHA-51'], githubOk: false });
    expect(await collectIssues(event(PR_MERGE), env, fetchImpl)).toEqual([{ key: 'AHA-51', url: `${BASE}/browse/AHA-51` }]);
    const noJira = await collectIssues(event(PR_MERGE), { ...env, jira: undefined }, stub().fetchImpl);
    expect(noJira).toEqual([{ key: 'AHA-51', url: `${BASE}/browse/AHA-51` }]);
  });
  it('main 동기화 병합은 아무것도 조회하지 않는다', async () => {
    const { fetchImpl, urls } = stub();
    expect(await collectIssues(event("Merge branch 'main' into dev"), env, fetchImpl)).toEqual([]);
    expect(urls).toHaveLength(0);
  });
});
