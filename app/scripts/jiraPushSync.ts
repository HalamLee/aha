/**
 * push → Jira 이슈 기록. GitHub Actions(.github/workflows/jira-push-sync.yml)가 push마다 실행한다. AI를 쓰지 않는다.
 * - 이슈 번호(AHA-40)가 브랜치 이름에 있는 브랜치에 push하면: 그 이슈의 댓글 하나에 커밋 목록을 남긴다(push 한 번에 하나).
 *   같은 push 끝 커밋(after)이 이미 댓글에 있으면 다시 달지 않는다(재실행 중복 방지).
 * - dev 브랜치에 push하면: 병합된 작업 브랜치의 이슈 본문 끝 "개발계 반영" 구역을 넣거나 갱신한다(이슈마다 하나).
 *   이슈 번호는 dev 병합 커밋 메시지("Merge branch 'AHA-44' into dev" 등)와 push된 커밋 제목에서 찾는다.
 *   이 구역은 "PR #N · " 구역과 별개라 서로 덮어쓰지 않는다. 구역은 제목부터 다음 가로줄까지다.
 * - main 브랜치에 push하면(PR 병합): 같은 방식으로 "운영 반영" 구역을 넣거나 갱신한다(이슈마다 하나).
 * 공통 함수는 jiraPrSync.ts에서 가져온다. 설치 없이 node로 바로 돈다(Node 24).
 */
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { issueKeys, jiraRequest, kst, link, para, replaceSection, text, type AdfDoc, type AdfNode, type SyncEnv, type SyncResult } from './jiraPrSync.ts';

export interface PushCommit { id: string; message: string; url?: string; timestamp?: string; author?: { name?: string; username?: string } }
export interface PushEvent {
  ref: string;
  before?: string;
  after: string;
  deleted?: boolean;
  compare?: string;
  commits?: PushCommit[];
  head_commit?: PushCommit | null;
  pusher?: { name?: string };
  repository: { html_url: string };
}

const DEV_BRANCH = 'dev';
const DEV_URL = 'https://aha-sesac-dev.vercel.app';
const COMMENT_MAX = 20;
const DEV_COMMITS_MAX = 10;
const ZERO = /^0+$/;
const HEADING_DEV = '개발계 반영';
const PROD_BRANCH = 'main';
const PROD_URL = 'https://aha-sesac.vercel.app';
const HEADING_PROD = '운영 반영';

/** 배포 구역 하나의 이름표. 개발계(dev)와 운영(main)이 같은 틀을 쓴다. */
interface DeployTarget { heading: string; branch: string; siteLabel: string; siteUrl: string }
const DEV_TARGET: DeployTarget = { heading: HEADING_DEV, branch: DEV_BRANCH, siteLabel: '개발계', siteUrl: DEV_URL };
const PROD_TARGET: DeployTarget = { heading: HEADING_PROD, branch: PROD_BRANCH, siteLabel: '운영', siteUrl: PROD_URL };

const bold = (t: string): AdfNode => text(t, [{ type: 'strong' }]);
const title = (c: PushCommit): string => c.message.split('\n')[0]!.trim();
const who = (c: PushCommit): string => c.author?.username || c.author?.name || '알 수 없음';
const commitUrl = (event: PushEvent, c: PushCommit): string => c.url || `${event.repository.html_url}/commit/${c.id}`;
const commitLink = (event: PushEvent, c: PushCommit): AdfNode => text(c.id.slice(0, 7), [link(commitUrl(event, c))]);
const commitItem = (event: PushEvent, c: PushCommit): AdfNode => ({
  type: 'listItem',
  content: [para([commitLink(event, c), text(` ${title(c)} · ${who(c)}`)])],
});

// ── A) 브랜치 push → 댓글 ───────────────────────────────

const compareUrl = (event: PushEvent): string => {
  const base = event.repository.html_url;
  return !event.before || ZERO.test(event.before) ? `${base}/commit/${event.after}` : `${base}/compare/${event.before}...${event.after}`;
};

/** push 하나의 댓글 본문(ADF). 커밋이 많으면 최근 20개만 쓰고 "외 N개". */
export function buildComment(event: PushEvent, branch: string): AdfDoc {
  const commits = event.commits ?? [];
  const shown = commits.slice(-COMMENT_MAX);
  const more = commits.length - shown.length;
  // GitHub는 push 이벤트에 커밋을 최대 20개까지만 실어 주므로, 꽉 찼으면 더 있을 수 있다
  const count = commits.length >= COMMENT_MAX ? `${commits.length}개 이상` : `${commits.length}개`;
  const compare = compareUrl(event);
  return {
    type: 'doc', version: 1, content: [
      para([bold('브랜치 push'), text(' '), text(branch, [{ type: 'code' }]), text(` · 커밋 ${count}${event.pusher?.name ? ` · ${event.pusher.name}` : ''}`)]),
      { type: 'bulletList', content: shown.map((c) => commitItem(event, c)) },
      ...(more > 0 ? [para([text(`외 ${more}개`)])] : []),
      para([text('변경 비교: '), text(compare, [link(compare)])]),
    ],
  };
}

async function commentExists(env: SyncEnv, fetchImpl: typeof fetch, key: string, after: string): Promise<boolean> {
  for (let startAt = 0, page = 0; page < 10; page++) {
    const res = await jiraRequest(env, fetchImpl, 'GET', `issue/${key}/comment?orderBy=-created&maxResults=100&startAt=${startAt}`);
    if (!res.ok) throw new Error(`Jira 댓글 조회 실패 ${key}: ${res.status}`);
    const data = (await res.json()) as { comments?: unknown[]; total?: number };
    const comments = data.comments ?? [];
    if (comments.some((c) => JSON.stringify(c).includes(after))) return true;
    startAt += comments.length;
    if (!comments.length || startAt >= (data.total ?? 0)) return false;
  }
  return false;
}

/** 브랜치 push를 이슈 댓글로 남긴다. 이슈 번호가 없는 브랜치·삭제·커밋 0개는 건너뛴다. */
export async function syncBranchPush(event: PushEvent, env: SyncEnv, fetchImpl: typeof fetch = fetch): Promise<SyncResult> {
  const result: SyncResult = { updated: [], skipped: [] };
  const branch = event.ref.replace(/^refs\/heads\//, '');
  if (event.deleted) { result.skipped.push({ key: '-', reason: '브랜치 삭제' }); return result; }
  if (!(event.commits ?? []).length) { result.skipped.push({ key: '-', reason: '새 커밋이 없는 push' }); return result; }
  const keys = issueKeys({ title: '', head: { ref: branch } }, env.projects);
  if (!keys.length) { result.skipped.push({ key: '-', reason: `브랜치 이름(${branch})에 이슈 번호가 없음` }); return result; }
  const comment = buildComment(event, branch);
  for (const key of keys) {
    const found = await jiraRequest(env, fetchImpl, 'GET', `issue/${key}?fields=summary`);
    if (found.status === 404 || found.status === 400) { result.skipped.push({ key, reason: `이슈를 찾지 못함(${found.status})` }); continue; }
    if (!found.ok) throw new Error(`Jira 조회 실패 ${key}: ${found.status}`);
    if (await commentExists(env, fetchImpl, key, event.after)) { result.skipped.push({ key, reason: '이 push의 댓글이 이미 있음' }); continue; }
    if (env.dryRun) { console.log(JSON.stringify({ key, comment }, null, 2)); result.updated.push(key); continue; }
    const posted = await jiraRequest(env, fetchImpl, 'POST', `issue/${key}/comment`, { body: comment });
    if (posted.status === 404 || posted.status === 400) { result.skipped.push({ key, reason: `댓글을 달지 못함(${posted.status})` }); continue; }
    if (!posted.ok) throw new Error(`Jira 댓글 실패 ${key}: ${posted.status}`);
    result.updated.push(key);
  }
  return result;
}

// ── B) dev push → 이슈 본문 "개발계 반영" 구역 ──────────

/** dev push에서 이슈 번호를 찾는다: 대표 커밋 메시지(병합 커밋은 앞 3줄)와 push된 커밋들의 제목. */
export function devIssueKeys(event: PushEvent, projects: string[]): string[] {
  const head = event.head_commit?.message ?? '';
  const headText = head.startsWith('Merge') ? head.split('\n').slice(0, 3).join('\n') : head.split('\n')[0]!;
  const titles = (event.commits ?? []).map(title).join('\n');
  return issueKeys({ title: `${headText}\n${titles}`, head: { ref: '' } }, projects).sort();
}

/** 병합 커밋 메시지에서 이 이슈의 브랜치 이름을 찾는다. */
function mergedBranches(event: PushEvent, key: string): string[] {
  const messages = [event.head_commit?.message ?? '', ...(event.commits ?? []).map((c) => c.message)];
  const names = messages.flatMap((m) => [...m.matchAll(/Merge branch '([^']+)'|Merge pull request #\d+ from [^/\s]+\/(\S+)/g)].map((x) => x[1] ?? x[2]!));
  return [...new Set(names.filter((n) => issueKeys({ title: '', head: { ref: n } }, [key.split('-')[0]!]).includes(key)))];
}

/** 이 이슈의 배포 구역("개발계 반영"·"운영 반영"). */
function buildDeployBlock(event: PushEvent, key: string, target: DeployTarget): AdfNode[] {
  const all = event.commits ?? [];
  const related = all.filter((c) => title(c).toUpperCase().includes(key));
  const recent = (related.length ? related : all).slice(-DEV_COMMITS_MAX);
  const head = event.head_commit ?? all.at(-1);
  const when = head?.timestamp ?? new Date().toISOString();
  const branches = mergedBranches(event, key);
  const meta: AdfNode[] = [
    bold('반영 시각: '), text(kst(when)), { type: 'hardBreak' },
    bold(`${target.branch} 커밋: `), head ? commitLink(event, head) : text(event.after.slice(0, 7), [link(`${event.repository.html_url}/commit/${event.after}`)]), { type: 'hardBreak' },
    bold('병합된 브랜치: '), text(branches.length ? branches.join(', ') : '(병합 커밋 메시지에서 찾지 못함)'), { type: 'hardBreak' },
    bold(`${target.siteLabel}: `), text(target.siteUrl, [link(target.siteUrl)]),
  ];
  return [
    { type: 'heading', attrs: { level: 3 }, content: [text(target.heading)] },
    para(meta),
    para([text('배포는 빌드 후 몇 분 걸려요(성공 여부는 GitHub·Vercel에서 확인).', [{ type: 'em' }])]),
    ...(recent.length ? [para([bold(`최근 커밋 ${recent.length}개`)]), { type: 'bulletList', content: recent.map((c) => commitItem(event, c)) }] : []),
    { type: 'rule' },
  ];
}

/** 이 이슈의 "개발계 반영" 구역. */
export const buildDevBlock = (event: PushEvent, key: string): AdfNode[] => buildDeployBlock(event, key, DEV_TARGET);

/** 이 이슈의 "운영 반영" 구역. */
export const buildProdBlock = (event: PushEvent, key: string): AdfNode[] => buildDeployBlock(event, key, PROD_TARGET);

/** dev·main push를 이슈 본문 구역에 반영한다. 이슈가 없거나 권한이 없으면 건너뛰고, 그 밖의 오류는 던진다. */
async function syncDeployPush(event: PushEvent, env: SyncEnv, fetchImpl: typeof fetch, target: DeployTarget): Promise<SyncResult> {
  const result: SyncResult = { updated: [], skipped: [] };
  if (event.deleted) { result.skipped.push({ key: '-', reason: '브랜치 삭제' }); return result; }
  const keys = devIssueKeys(event, env.projects);
  if (!keys.length) { result.skipped.push({ key: '-', reason: `${target.branch} 병합 메시지·커밋 제목에 이슈 번호가 없음` }); return result; }
  for (const key of keys) {
    const got = await jiraRequest(env, fetchImpl, 'GET', `issue/${key}?fields=description`);
    if (got.status === 404 || got.status === 400) { result.skipped.push({ key, reason: `이슈를 찾지 못함(${got.status})` }); continue; }
    if (!got.ok) throw new Error(`Jira 조회 실패 ${key}: ${got.status}`);
    const current = ((await got.json()) as { fields?: { description?: AdfDoc | null } }).fields?.description ?? null;
    const next = replaceSection(current, target.heading, buildDeployBlock(event, key, target));
    if (env.dryRun) { console.log(JSON.stringify({ key, description: next }, null, 2)); result.updated.push(key); continue; }
    const put = await jiraRequest(env, fetchImpl, 'PUT', `issue/${key}`, { fields: { description: next } });
    if (put.status === 404 || put.status === 400) { result.skipped.push({ key, reason: `본문을 고치지 못함(${put.status})` }); continue; }
    if (!put.ok) throw new Error(`Jira 수정 실패 ${key}: ${put.status}`);
    result.updated.push(key);
  }
  return result;
}

export const syncDevPush = (event: PushEvent, env: SyncEnv, fetchImpl: typeof fetch = fetch): Promise<SyncResult> => syncDeployPush(event, env, fetchImpl, DEV_TARGET);
export const syncProdPush = (event: PushEvent, env: SyncEnv, fetchImpl: typeof fetch = fetch): Promise<SyncResult> => syncDeployPush(event, env, fetchImpl, PROD_TARGET);

/** push 이벤트 하나를 처리한다. dev는 "개발계 반영", main은 "운영 반영" 본문 구역, 이슈 번호 브랜치는 댓글, 그 밖은 건너뛴다. */
export async function syncPush(event: PushEvent, env: SyncEnv, fetchImpl: typeof fetch = fetch): Promise<SyncResult & { kind: 'dev' | 'prod' | 'branch' | 'none' }> {
  const branch = event.ref.replace(/^refs\/heads\//, '');
  if (!event.ref.startsWith('refs/heads/')) return { kind: 'none', updated: [], skipped: [{ key: '-', reason: `${event.ref}는 기록 대상이 아님` }] };
  if (branch === PROD_BRANCH) return { kind: 'prod', ...(await syncProdPush(event, env, fetchImpl)) };
  if (branch === DEV_BRANCH) return { kind: 'dev', ...(await syncDevPush(event, env, fetchImpl)) };
  return { kind: 'branch', ...(await syncBranchPush(event, env, fetchImpl)) };
}

// ── 실행(GitHub Actions) ────────────────────────────────

async function main(): Promise<void> {
  const { JIRA_BASE_URL, JIRA_EMAIL, JIRA_API_TOKEN, JIRA_PROJECT_KEYS, JIRA_DRY_RUN, GITHUB_EVENT_PATH } = process.env;
  if (!JIRA_BASE_URL || !JIRA_EMAIL || !JIRA_API_TOKEN) { console.log('::notice::Jira 연결 정보(JIRA_BASE_URL·JIRA_EMAIL·JIRA_API_TOKEN)가 없어 건너뜀'); return; }
  if (!GITHUB_EVENT_PATH) throw new Error('GITHUB_EVENT_PATH가 없어요(Actions 안에서 실행해야 해요)');
  const event = JSON.parse(readFileSync(GITHUB_EVENT_PATH, 'utf8')) as PushEvent;
  if (!event.ref || !event.after) { console.log('::notice::push 이벤트가 아니라 건너뜀'); return; }
  const env: SyncEnv = { baseUrl: JIRA_BASE_URL.replace(/\/+$/, ''), email: JIRA_EMAIL, token: JIRA_API_TOKEN, projects: (JIRA_PROJECT_KEYS || 'AHA').split(',').map((s) => s.trim()).filter(Boolean), dryRun: JIRA_DRY_RUN === '1' };
  const r = await syncPush(event, env);
  for (const s of r.skipped) console.log(`::notice::건너뜀 ${s.key}: ${s.reason}`);
  console.log(`Jira ${r.kind === 'dev' ? '본문 "개발계 반영"' : r.kind === 'prod' ? '본문 "운영 반영"' : '댓글'} 반영: ${r.updated.length ? r.updated.join(', ') : '없음'} (${event.ref})`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error: unknown) => { console.error(`::error::${error instanceof Error ? error.message : 'jira push sync failed'}`); process.exit(1); });
}
