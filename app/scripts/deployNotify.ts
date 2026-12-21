/**
 * 배포 결과 → Slack 알림. GitHub Actions(.github/workflows/notify-deploy.yml)가 Vercel 배포 상태(status 이벤트)마다 실행한다. AI를 쓰지 않는다.
 * - 운영(aha-sesac)과 개발계(aha-sesac-dev)의 최종 결과(성공·실패)만 알린다. 진행 중·취소(Ignored Build Step)는 건너뛴다.
 * - 이번 배포에 담긴 Jira 이슈(번호·제목·링크)를 목록으로 함께 보낸다. 이슈 번호는 병합 커밋 메시지 앞부분과
 *   병합으로 들어온 커밋 제목에서 찾고(브랜치 이름·PR 제목 포함), 제목은 Jira에서 읽는다. 읽지 못하면 번호와 링크만 보낸다.
 * - 이슈 목록을 만들다 실패해도 알림 자체는 보낸다. 설치 없이 node로 바로 돈다(Node 24).
 */
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { issueKeys, jiraRequest, type SyncEnv } from './jiraPrSync.ts';

export interface DeployEvent {
  context: string;
  state: string;
  description?: string | null;
  sha: string;
  target_url?: string | null;
  commit: { commit: { message: string } };
  repository: { full_name: string };
}
export interface DeployIssue { key: string; url: string; summary?: string }
interface Target { label: string; site: string }

// Vercel이 남기는 커밋 상태 이름(가운데 기호는 en dash)
const TARGETS: Record<string, Target> = {
  'Vercel \u2013 aha-sesac': { label: '운영', site: 'https://aha-sesac.vercel.app' },
  'Vercel \u2013 aha-sesac-dev': { label: '개발계', site: 'https://aha-sesac-dev.vercel.app' },
};
// Slack 문단 하나는 3000자까지라 이슈가 많으면 여러 문단으로 나눠 모두 보여 준다
const SECTION_MAX = 2800;
const TITLE_MAX = 120;

export const targetOf = (context: string): Target | null => TARGETS[context] ?? null;

/** 운영·개발계의 최종 결과만 알린다. 진행 중과 취소(다른 브랜치라 건너뛴 빌드)는 제외한다. */
export const shouldNotify = (e: Pick<DeployEvent, 'context' | 'state' | 'description'>): boolean =>
  targetOf(e.context) !== null && e.state !== 'pending' && !(e.description ?? '').startsWith('Canceled');

export interface CommitInfo { title: string; prNumber?: string; mainSync: boolean }

/** 커밋 메시지에서 알림에 보일 제목을 뽑는다. 병합 PR이면 둘째 줄(PR 제목)과 PR 번호를 쓴다. */
export function describeCommit(message: string): CommitInfo {
  const lines = message.split('\n').filter((l) => l.trim());
  const first = lines[0] ?? '';
  const mainSync = /^Merge (remote-tracking )?branch '(origin\/)?main'/.test(first);
  const pr = /^Merge pull request #(\d+) /.exec(first);
  const title = pr ? (lines[1] ?? first) : first;
  return { title: title.slice(0, TITLE_MAX), ...(pr ? { prNumber: pr[1]! } : {}), mainSync };
}

const keyOrder = (a: string, b: string): number => Number(a.split('-')[1]) - Number(b.split('-')[1]);

/**
 * 이번 배포에 담긴 이슈 번호. 병합 커밋이면 메시지 앞 3줄, 아니면 첫 줄과 병합으로 들어온 커밋의 제목(첫 줄)에서 찾는다.
 * `main`을 `dev`에 맞추는 병합은 새 작업이 아니라서 비운다.
 */
export function deployIssueKeys(message: string, commitTitles: string[], projects: string[]): string[] {
  if (describeCommit(message).mainSync) return [];
  const lines = message.split('\n').filter((l) => l.trim());
  const head = (lines[0] ?? '').startsWith('Merge') ? lines.slice(0, 3).join('\n') : (lines[0] ?? '');
  return issueKeys({ title: `${head}\n${commitTitles.join('\n')}`, head: { ref: '' } }, projects).sort(keyOrder);
}

const esc = (t: string): string => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** 줄 단위로 SECTION_MAX자를 넘지 않게 묶는다. */
function chunkLines(lines: string[]): string[] {
  const chunks: string[] = [];
  let cur = '';
  for (const line of lines) {
    if (cur && cur.length + line.length + 1 > SECTION_MAX) { chunks.push(cur); cur = ''; }
    cur = cur ? `${cur}\n${line}` : line;
  }
  return cur ? [...chunks, cur] : chunks;
}

export interface PayloadInput {
  target: Target;
  ok: boolean;
  sha: string;
  title: string;
  links: string;
  issues: DeployIssue[];
  mainSync: boolean;
}

/** Slack 메시지(블록). 이슈가 여럿이면 빠짐없이 목록으로, 번호는 링크로, 제목을 함께 보여 준다. */
export function buildPayload(i: PayloadInput): Record<string, unknown> {
  const head = `[${i.target.label}] ${i.target.label} ${i.ok ? '배포 완료' : '배포 실패'}`;
  const lines = i.issues.map((x) => `\u2022 <${x.url}|${x.key}>${x.summary ? ` ${esc(x.summary)}` : ''}`);
  const issueTexts = i.mainSync
    ? ['*Jira 이슈*\n`main` 변경분을 `dev`에 맞춘 병합이라 새 작업은 없어요.']
    : lines.length
      ? chunkLines(lines).map((chunk, n) => (n === 0 ? `*배포된 Jira 이슈 ${lines.length}개*\n${chunk}` : chunk))
      : ['*Jira 이슈*\n연결된 이슈를 찾지 못했어요(커밋·브랜치 이름에 이슈 번호가 없어요).'];
  return {
    text: head,
    blocks: [
      { type: 'header', text: { type: 'plain_text', text: head } },
      { type: 'section', text: { type: 'plain_text', text: `커밋 ${i.sha.slice(0, 7)}: ${i.title}` } },
      ...issueTexts.map((t) => ({ type: 'section', text: { type: 'mrkdwn', text: t } })),
      { type: 'section', text: { type: 'mrkdwn', text: i.links } },
    ],
  };
}

// ── 이슈 목록 수집 ──────────────────────────────────────

export interface CollectEnv { jira?: SyncEnv; githubToken?: string; jiraBaseUrl: string; projects: string[] }

/** 이 배포 커밋이 병합으로 들여온 커밋들의 제목(첫 줄). 첫 부모부터 이 커밋까지를 비교한다. 못 읽으면 빈 목록. */
async function mergedCommitTitles(event: DeployEvent, token: string | undefined, fetchImpl: typeof fetch): Promise<string[]> {
  const headers = { accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28', ...(token ? { authorization: `Bearer ${token}` } : {}) };
  const repo = event.repository.full_name;
  const one = await fetchImpl(`https://api.github.com/repos/${repo}/commits/${event.sha}`, { headers });
  if (!one.ok) return [];
  const parent = ((await one.json()) as { parents?: { sha: string }[] }).parents?.[0]?.sha;
  if (!parent) return [];
  const cmp = await fetchImpl(`https://api.github.com/repos/${repo}/compare/${parent}...${event.sha}`, { headers });
  if (!cmp.ok) return [];
  const commits = ((await cmp.json()) as { commits?: { commit: { message: string } }[] }).commits ?? [];
  return commits.map((c) => c.commit.message.split('\n')[0]!);
}

async function issueSummary(env: SyncEnv, key: string, fetchImpl: typeof fetch): Promise<string | undefined> {
  const res = await jiraRequest(env, fetchImpl, 'GET', `issue/${key}?fields=summary`);
  if (!res.ok) return undefined;
  const summary = ((await res.json()) as { fields?: { summary?: string } }).fields?.summary?.trim();
  return summary || undefined;
}

/** 이번 배포의 이슈 목록(번호·링크·제목). 어느 단계가 실패해도 가능한 만큼만 돌려주고 던지지 않는다. */
export async function collectIssues(event: DeployEvent, env: CollectEnv, fetchImpl: typeof fetch = fetch): Promise<DeployIssue[]> {
  const message = event.commit.commit.message;
  let titles: string[] = [];
  if (!describeCommit(message).mainSync) {
    try { titles = await mergedCommitTitles(event, env.githubToken, fetchImpl); } catch { titles = []; }
  }
  const keys = deployIssueKeys(message, titles, env.projects);
  return Promise.all(keys.map(async (key) => {
    let summary: string | undefined;
    if (env.jira) { try { summary = await issueSummary(env.jira, key, fetchImpl); } catch { summary = undefined; } }
    return { key, url: `${env.jiraBaseUrl}/browse/${key}`, ...(summary ? { summary } : {}) };
  }));
}

// ── 실행(GitHub Actions) ────────────────────────────────

async function main(): Promise<void> {
  const { SLACK_WEBHOOK_URL, GITHUB_EVENT_PATH, JIRA_BASE_URL, JIRA_EMAIL, JIRA_API_TOKEN, JIRA_PROJECT_KEYS, GITHUB_TOKEN } = process.env;
  if (!GITHUB_EVENT_PATH) throw new Error('GITHUB_EVENT_PATH가 없어요(Actions 안에서 실행해야 해요)');
  const event = JSON.parse(readFileSync(GITHUB_EVENT_PATH, 'utf8')) as DeployEvent;
  if (!shouldNotify(event)) { console.log(`::notice::알림 대상이 아니라 건너뜀(${event.context} ${event.state})`); return; }
  if (!SLACK_WEBHOOK_URL) { console.log('::notice::SLACK_WEBHOOK_URL이 없어 알림을 건너뜀'); return; }
  const target = targetOf(event.context)!;
  const info = describeCommit(event.commit.commit.message);
  const baseUrl = (JIRA_BASE_URL || 'https://fintech-study.atlassian.net').replace(/\/+$/, '');
  const projects = (JIRA_PROJECT_KEYS || 'AHA').split(',').map((s) => s.trim()).filter(Boolean);
  const jira: SyncEnv | undefined = JIRA_EMAIL && JIRA_API_TOKEN ? { baseUrl, email: JIRA_EMAIL, token: JIRA_API_TOKEN, projects } : undefined;
  let issues: DeployIssue[] = [];
  try { issues = await collectIssues(event, { jira, githubToken: GITHUB_TOKEN, jiraBaseUrl: baseUrl, projects }); } catch { console.log('::warning::이슈 목록을 만들지 못해 이슈 없이 알림'); }
  const prLink = info.prNumber ? `<https://github.com/${event.repository.full_name}/pull/${info.prNumber}|PR #${info.prNumber} 보기> \u00b7 ` : '';
  const links = `${prLink}${event.target_url ? `<${event.target_url}|Vercel 배포 보기> \u00b7 ` : ''}${target.site}`;
  const payload = buildPayload({ target, ok: event.state === 'success', sha: event.sha, title: info.title, links, issues, mainSync: info.mainSync });
  const res = await fetch(SLACK_WEBHOOK_URL, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload), signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw new Error(`Slack 전송 실패: ${res.status}`);
  console.log(`Slack 알림 전송: ${target.label} ${event.state} 이슈 ${issues.map((x) => x.key).join(', ') || '없음'}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error: unknown) => { console.error(`::error::${error instanceof Error ? error.message : 'deploy notify failed'}`); process.exit(1); });
}
