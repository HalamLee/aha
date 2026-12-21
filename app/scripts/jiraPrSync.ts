/**
 * PR → Jira 이슈 본문 동기화. GitHub Actions(.github/workflows/jira-pr-sync.yml)가 PR이 열리거나 고쳐지거나 병합될 때마다 실행한다.
 * AI를 쓰지 않는다. PR 제목·브랜치에서 이슈 번호(AHA-40)를 찾고, PR 링크·상태·본문을 Jira 이슈 본문(description) 끝의
 * "PR #N · 제목" 구역에 넣는다. 같은 PR은 같은 구역을 다시 덮어써서(멱등) 병합되면 상태와 최종 본문으로 바뀐다.
 * 구역은 "PR #N · " 로 시작하는 제목부터 다음 가로줄(rule)까지다. 이 밖의 본문은 건드리지 않는다.
 * 설치 없이 node로 바로 돈다(외부 패키지·타입 이외의 import 없음). Node 24(타입 제거 기본 지원).
 */
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

// ── Atlassian Document Format(ADF) ───────────────────────

export interface Mark { type: string; attrs?: Record<string, unknown> }
export interface AdfNode { type: string; attrs?: Record<string, unknown>; content?: AdfNode[]; text?: string; marks?: Mark[] }
export interface AdfDoc { type: 'doc'; version: 1; content: AdfNode[] }

const BODY_MAX = 20_000; // Jira 본문 한도(약 32KB)를 넘지 않게 PR 본문을 자른다

export const text = (t: string, marks: Mark[] = []): AdfNode => ({ type: 'text', text: t, ...(marks.length ? { marks } : {}) });
export const para = (content: AdfNode[]): AdfNode => ({ type: 'paragraph', content });
export const link = (href: string): Mark => ({ type: 'link', attrs: { href } });

// 코드·굵게·기울임·링크·그림·맨주소. 그림은 이미지를 올리지 않고 대체 글자에 링크만 건다.
const INLINE = /`([^`\n]+)`|\*\*([^*\n]+?)\*\*|__([^_\n]+?)__|!\[([^\]]*)\]\((https?:\/\/[^\s)]+)\)|\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)|(https?:\/\/[^\s<>)\]]+)|(?<![\w*])\*([^*\s][^*\n]*?)\*(?![\w*])|(?<!\w)_([^_\s][^_\n]*?)_(?!\w)/g;

function inline(source: string, marks: Mark[] = []): AdfNode[] {
  const out: AdfNode[] = [];
  const add = (t: string, m: Mark[]) => { if (t) out.push(text(t, m)); };
  const withMark = (m: Mark) => (marks.some((x) => x.type === m.type) ? marks : [...marks, m]);
  let last = 0;
  for (const m of source.matchAll(INLINE)) {
    add(source.slice(last, m.index), marks);
    last = (m.index ?? 0) + m[0].length;
    if (m[1] !== undefined) add(m[1], [...marks.filter((x) => x.type === 'link'), { type: 'code' }]); // 코드는 링크 말고 다른 표시와 못 섞인다
    else if (m[2] !== undefined || m[3] !== undefined) out.push(...inline((m[2] ?? m[3])!, withMark({ type: 'strong' })));
    else if (m[5] !== undefined) add(m[4] || m[5], [...marks, link(m[5])]);
    else if (m[7] !== undefined) out.push(...inline(m[6]!, [...marks.filter((x) => x.type !== 'link'), link(m[7])]));
    else if (m[8] !== undefined) add(m[8], [...marks.filter((x) => x.type !== 'link'), link(m[8])]);
    else out.push(...inline((m[9] ?? m[10])!, withMark({ type: 'em' })));
  }
  add(source.slice(last), marks);
  return out;
}

const hardBreakBetween = (lines: string[]): AdfNode[] => lines.flatMap((l, i) => (i ? [{ type: 'hardBreak' }, ...inline(l)] : inline(l)));

interface Item { indent: number; ordered: boolean; text: string }
const LIST_LINE = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/;

function buildList(items: Item[], from: number): { node: AdfNode; next: number } {
  const indent = items[from]!.indent;
  const ordered = items[from]!.ordered;
  const content: AdfNode[] = [];
  let i = from;
  while (i < items.length && items[i]!.indent >= indent && items[i]!.ordered === ordered && (items[i]!.indent === indent || content.length === 0)) {
    const item = items[i]!;
    const box = item.text.replace(/^\[( |x|X)\]\s+/, (_m, c: string) => (c === ' ' ? '☐ ' : '☑ '));
    const children: AdfNode[] = [para(inline(box))];
    i++;
    while (i < items.length && items[i]!.indent > item.indent) {
      const nested = buildList(items, i);
      children.push(nested.node);
      i = nested.next;
    }
    content.push({ type: 'listItem', content: children });
  }
  return { node: { type: ordered ? 'orderedList' : 'bulletList', content }, next: i };
}

const cells = (row: string): string[] => row.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());
const SEPARATOR = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/;

/** 마크다운을 ADF 본문 노드로 바꾼다. 쓰는 것만 지원한다(제목·목록·표·코드·인용·링크·굵게·기울임). */
export function markdownToAdf(markdown: string): AdfNode[] {
  const lines = markdown.replace(/<!--[\s\S]*?-->/g, '').replace(/\r\n?/g, '\n').split('\n');
  const out: AdfNode[] = [];
  let i = 0;
  const special = (l: string) => /^\s*(```|~~~)/.test(l) || /^#{1,6}\s/.test(l) || LIST_LINE.test(l) || /^\s*>/.test(l) || /^\s*\|/.test(l) || /^\s*([-*_])(\s*\1){2,}\s*$/.test(l);
  while (i < lines.length) {
    const line = lines[i]!;
    if (!line.trim()) { i++; continue; }
    const fence = /^\s*(```|~~~)\s*([\w+-]*)\s*$/.exec(line);
    if (fence) {
      const body: string[] = [];
      i++;
      while (i < lines.length && !new RegExp(`^\\s*${fence[1]}\\s*$`).test(lines[i]!)) body.push(lines[i++]!);
      i++;
      const code = body.join('\n');
      out.push({ type: 'codeBlock', ...(fence[2] ? { attrs: { language: fence[2] } } : {}), ...(code ? { content: [text(code)] } : {}) });
      continue;
    }
    const heading = /^(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line);
    if (heading) { out.push({ type: 'heading', attrs: { level: heading[1]!.length <= 2 ? 4 : 5 }, content: inline(heading[2]!) }); i++; continue; }
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) { i++; continue; } // 본문의 가로줄은 구역 끝 표시와 헷갈리지 않게 뺀다
    if (/^\s*\|/.test(line) && i + 1 < lines.length && SEPARATOR.test(lines[i + 1]!)) {
      const rows: AdfNode[] = [{ type: 'tableRow', content: cells(line).map((c) => ({ type: 'tableHeader', attrs: {}, content: [para(inline(c))] })) }];
      i += 2;
      while (i < lines.length && /^\s*\|/.test(lines[i]!)) rows.push({ type: 'tableRow', content: cells(lines[i++]!).map((c) => ({ type: 'tableCell', attrs: {}, content: [para(inline(c))] })) });
      out.push({ type: 'table', attrs: { isNumberColumnEnabled: false, layout: 'default' }, content: rows });
      continue;
    }
    if (LIST_LINE.test(line)) {
      const items: Item[] = [];
      while (i < lines.length && (LIST_LINE.test(lines[i]!) || (!lines[i]!.trim() && i + 1 < lines.length && LIST_LINE.test(lines[i + 1]!)))) {
        const m = LIST_LINE.exec(lines[i]!);
        if (m) items.push({ indent: m[1]!.replace(/\t/g, '    ').length, ordered: /\d/.test(m[2]!), text: m[3]! });
        i++;
      }
      for (let at = 0; at < items.length;) { const built = buildList(items, at); out.push(built.node); at = built.next; }
      continue;
    }
    if (/^\s*>/.test(line)) {
      const quoted: string[] = [];
      while (i < lines.length && /^\s*>/.test(lines[i]!)) quoted.push(lines[i++]!.replace(/^\s*>\s?/, ''));
      const inner = markdownToAdf(quoted.join('\n')).filter((n) => ['paragraph', 'bulletList', 'orderedList', 'codeBlock'].includes(n.type));
      if (inner.length) out.push({ type: 'blockquote', content: inner });
      continue;
    }
    const block: string[] = [];
    while (i < lines.length && lines[i]!.trim() && (block.length === 0 || !special(lines[i]!))) block.push(lines[i++]!.trim());
    out.push(para(hardBreakBetween(block)));
  }
  return out;
}

// ── PR → 구역 ───────────────────────────────────────────

export interface PullRequestEvent {
  number: number;
  title: string;
  body: string | null;
  html_url: string;
  state: string;
  draft?: boolean;
  merged?: boolean;
  merged_at?: string | null;
  merge_commit_sha?: string | null;
  merged_by?: { login: string } | null;
  head: { ref: string };
  base: { ref: string };
}

/** 제목·브랜치 이름에서 이슈 번호를 모두 찾는다. 허용한 프로젝트 키만 인정한다. 본문의 언급은 일부러 보지 않는다. */
export function issueKeys(pr: Pick<PullRequestEvent, 'title' | 'head'>, projects: string[]): string[] {
  const allowed = new Set(projects.map((p) => p.toUpperCase()));
  const found = `${pr.title}\n${pr.head.ref}`.match(/\b[A-Za-z][A-Za-z0-9]+-\d+\b/g) ?? [];
  return [...new Set(found.map((k) => k.toUpperCase()).filter((k) => allowed.has(k.split('-')[0]!)))];
}

export const kst = (iso: string): string => new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso));

function statusLine(pr: PullRequestEvent): string {
  if (pr.merged) return `병합됨 · ${pr.merged_at ? kst(pr.merged_at) : ''}${pr.merged_by ? ` · ${pr.merged_by.login}` : ''}`.replace(/ · $/, '');
  if (pr.state === 'closed') return '닫힘 (병합하지 않음)';
  return pr.draft ? '초안(리뷰 전)' : '열림(리뷰·병합 대기)';
}

export const headingText = (n: AdfNode): string => (n.content ?? []).map((c) => c.text ?? '').join('');
const HEAD = (number: number) => `PR #${number} · `;

/** 이 PR의 구역(제목 + 상태·링크 + 본문 + 끝 가로줄). */
export function buildBlock(pr: PullRequestEvent): AdfNode[] {
  const raw = (pr.body ?? '').trim();
  const body = raw.length > BODY_MAX ? `${raw.slice(0, BODY_MAX)}\n\n…(본문이 길어 여기까지만 옮겼어요. 전체는 PR에서 보세요)` : raw;
  const meta: AdfNode[] = [
    text('상태: ', [{ type: 'strong' }]), text(statusLine(pr)), { type: 'hardBreak' },
    text('링크: ', [{ type: 'strong' }]), text(pr.html_url, [link(pr.html_url)]), { type: 'hardBreak' },
    text('브랜치: ', [{ type: 'strong' }]), text(`${pr.head.ref} → ${pr.base.ref}`),
  ];
  if (pr.merged && pr.merge_commit_sha) {
    const url = pr.html_url.replace(/\/pull\/\d+$/, `/commit/${pr.merge_commit_sha}`);
    meta.push({ type: 'hardBreak' }, text('병합 커밋: ', [{ type: 'strong' }]), text(pr.merge_commit_sha.slice(0, 7), [link(url)]));
  }
  return [
    { type: 'heading', attrs: { level: 3 }, content: [text(`${HEAD(pr.number)}${pr.title}`)] },
    para(meta),
    ...(body ? markdownToAdf(body) : [para([text('(PR 본문 없음)')])]),
    { type: 'rule' },
  ];
}

/** 본문(doc)에서 제목이 prefix로 시작하는 옛 구역(제목~끝 가로줄)을 새 구역으로 바꾼다. 없으면 기존 본문 뒤에 가로줄을 두고 맨 끝에 붙인다. 다른 내용은 그대로 둔다. */
export function replaceSection(doc: AdfDoc | null, prefix: string, block: AdfNode[]): AdfDoc {
  const content = [...(doc?.content ?? [])];
  const start = content.findIndex((n) => n.type === 'heading' && headingText(n).startsWith(prefix));
  if (start < 0) {
    // 새로 붙일 때는 기존 본문과 구분되도록 가로줄을 하나 두고 그 아래에 붙인다(이미 가로줄로 끝나면 그대로)
    const needsRule = content.length > 0 && content[content.length - 1]!.type !== 'rule';
    return { type: 'doc', version: 1, content: [...content, ...(needsRule ? [{ type: 'rule' } as AdfNode] : []), ...block] };
  }
  const rule = content.findIndex((n, i) => i > start && n.type === 'rule');
  const end = rule < 0 ? content.length : rule + 1;
  return { type: 'doc', version: 1, content: [...content.slice(0, start), ...block, ...content.slice(end)] };
}

/** 본문(doc)에서 같은 PR의 옛 구역을 새 구역으로 바꾼다. */
export const applyBlock = (doc: AdfDoc | null, number: number, block: AdfNode[]): AdfDoc => replaceSection(doc, HEAD(number), block);

// ── Jira 호출 ───────────────────────────────────────────

export interface SyncEnv { baseUrl: string; email: string; token: string; projects: string[]; dryRun?: boolean }
export interface SyncResult { updated: string[]; skipped: { key: string; reason: string }[] }

/** Jira REST 호출. 429·5xx는 최대 3번까지 다시 시도한다. path는 /rest/api/3/ 뒤쪽이다. */
export async function jiraRequest(env: SyncEnv, fetchImpl: typeof fetch, method: 'GET' | 'PUT' | 'POST', path: string, body?: unknown): Promise<Response> {
  const auth = Buffer.from(`${env.email}:${env.token}`).toString('base64');
  let response!: Response;
  for (let attempt = 0; attempt < 3; attempt++) {
    response = await fetchImpl(`${env.baseUrl}/rest/api/3/${path}`, {
      method,
      headers: { authorization: `Basic ${auth}`, accept: 'application/json', ...(body ? { 'content-type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (response.status !== 429 && response.status < 500) break;
    await new Promise((r) => setTimeout(r, 1000 * (attempt + 1)));
  }
  return response;
}

const jira = (env: SyncEnv, fetchImpl: typeof fetch, method: 'GET' | 'PUT', key: string, body?: unknown): Promise<Response> =>
  jiraRequest(env, fetchImpl, method, `issue/${key}${method === 'GET' ? '?fields=description' : ''}`, body);

/** PR 하나를 이슈 본문에 반영한다. 이슈가 없거나 권한이 없으면 건너뛰고(skipped), 그 밖의 오류는 던진다. */
export async function syncPullRequest(pr: PullRequestEvent, env: SyncEnv, fetchImpl: typeof fetch = fetch): Promise<SyncResult> {
  const result: SyncResult = { updated: [], skipped: [] };
  const keys = issueKeys(pr, env.projects);
  if (!keys.length) { result.skipped.push({ key: '-', reason: '제목·브랜치에 이슈 번호가 없음' }); return result; }
  const block = buildBlock(pr);
  for (const key of keys) {
    const got = await jira(env, fetchImpl, 'GET', key);
    if (got.status === 404 || got.status === 400) { result.skipped.push({ key, reason: `이슈를 찾지 못함(${got.status})` }); continue; }
    if (!got.ok) throw new Error(`Jira 조회 실패 ${key}: ${got.status}`);
    const current = ((await got.json()) as { fields?: { description?: AdfDoc | null } }).fields?.description ?? null;
    const next = applyBlock(current, pr.number, block);
    if (env.dryRun) { console.log(JSON.stringify({ key, description: next }, null, 2)); result.updated.push(key); continue; }
    const put = await jira(env, fetchImpl, 'PUT', key, { fields: { description: next } });
    if (!put.ok) throw new Error(`Jira 수정 실패 ${key}: ${put.status}`);
    result.updated.push(key);
  }
  return result;
}

// ── 실행(GitHub Actions) ────────────────────────────────

async function main(): Promise<void> {
  const { JIRA_BASE_URL, JIRA_EMAIL, JIRA_API_TOKEN, JIRA_PROJECT_KEYS, JIRA_DRY_RUN, GITHUB_EVENT_PATH } = process.env;
  if (!JIRA_BASE_URL || !JIRA_EMAIL || !JIRA_API_TOKEN) { console.log('::notice::Jira 연결 정보(JIRA_BASE_URL·JIRA_EMAIL·JIRA_API_TOKEN)가 없어 건너뜀'); return; }
  if (!GITHUB_EVENT_PATH) throw new Error('GITHUB_EVENT_PATH가 없어요(Actions 안에서 실행해야 해요)');
  const pr = (JSON.parse(readFileSync(GITHUB_EVENT_PATH, 'utf8')) as { pull_request?: PullRequestEvent }).pull_request;
  if (!pr) { console.log('::notice::PR 이벤트가 아니라 건너뜀'); return; }
  const env: SyncEnv = { baseUrl: JIRA_BASE_URL.replace(/\/+$/, ''), email: JIRA_EMAIL, token: JIRA_API_TOKEN, projects: (JIRA_PROJECT_KEYS || 'AHA').split(',').map((s) => s.trim()).filter(Boolean), dryRun: JIRA_DRY_RUN === '1' };
  const r = await syncPullRequest(pr, env);
  for (const s of r.skipped) console.log(`::notice::건너뜀 ${s.key}: ${s.reason}`);
  console.log(`Jira 본문 반영: ${r.updated.length ? r.updated.join(', ') : '없음'} (PR #${pr.number})`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error: unknown) => { console.error(`::error::${error instanceof Error ? error.message : 'jira sync failed'}`); process.exit(1); });
}
