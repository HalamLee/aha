/**
 * 문의/건의 새 글 → Jira CS 이슈(docs/MONITORING.md). Slack 알림과 같은 때, 같은 정보(작성자·제목·본문·글 링크)로 만든다.
 *
 * - 이메일은 넣지 않는다. 개발계 글은 제목 앞에 [개발계 테스트]를 붙여 운영 이슈와 구분한다.
 * - 보내기는 응답을 돌려준 뒤에 한다(Vercel waitUntil). Jira가 느리거나 실패해도 글 등록 결과는 바뀌지 않는다.
 * - API 토큰은 비밀 값이라 로그·오류에 남기지 않는다. 실패하면 상태 코드만 남긴다.
 */
import { waitUntil } from '@vercel/functions';
import { clip, htmlToText, type AskPost, type Stage } from './alerts.js';
import { errorCode } from './errorCode.js';

export interface JiraConfig {
  /** 예: https://fintech-study.atlassian.net */
  baseUrl: string;
  email: string;
  token: string;
  projectKey: string;
  /** 스크럼 보드 번호. 있으면 진행 중인 스프린트에 넣어 이슈가 백로그가 아니라 보드의 "해야 할 일"에 생기게 한다. */
  boardId?: string;
}

export interface CsIssue {
  summary: string;
  /** 설명(글자만). 줄바꿈은 문단이 된다. */
  text: string;
}

export type JiraCreate = (issue: CsIssue) => Promise<void>;

/** Jira 요약 칸의 한도 */
const SUMMARY_MAX = 255;
const TEST_PREFIX = '[개발계 테스트] ';

export function csIssue(stage: Stage, appUrl: string, post: AskPost): CsIssue {
  const prefix = stage === 'development' ? TEST_PREFIX : '';
  return {
    summary: clip(`${prefix}${post.title}`, SUMMARY_MAX),
    text: `작성자: ${post.authorName}\n글 링크: ${appUrl}/board/${post.id}\n\n${htmlToText(post.body) || '(내용 없음)'}`,
  };
}

/** Jira 설명 칸(Atlassian 문서 형식). 한 줄이 문단 하나이고 빈 줄은 건너뛴다. */
function toDocument(text: string) {
  const paragraphs = text
    .split('\n')
    .filter((line) => line.trim() !== '')
    .map((line) => ({ type: 'paragraph', content: [{ type: 'text', text: line }] }));
  return { type: 'doc', version: 1, content: paragraphs };
}

/** Jira Cloud의 스프린트 칸 */
const SPRINT_FIELD = 'customfield_10020';

export function jiraCreator(config: JiraConfig, fetchImpl: typeof fetch = fetch): JiraCreate {
  const authorization = `Basic ${Buffer.from(`${config.email}:${config.token}`).toString('base64')}`;
  const headers = { Authorization: authorization, 'Content-Type': 'application/json', Accept: 'application/json' };

  /** 진행 중인 스프린트 번호. 없거나 조회가 실패하면 null이라 백로그로 만든다(이슈 만들기는 막지 않는다). */
  const activeSprint = async (): Promise<number | null> => {
    if (!config.boardId) return null;
    try {
      const response = await fetchImpl(`${config.baseUrl}/rest/agile/1.0/board/${encodeURIComponent(config.boardId)}/sprint?state=active`, {
        headers,
        signal: AbortSignal.timeout(5000),
      });
      if (!response.ok) return null;
      const body = (await response.json()) as { values?: { id?: unknown; endDate?: unknown }[] };
      // 진행 중인 스프린트가 여럿이면 끝나는 날이 가장 늦은 것(곧 닫히는 스프린트에 넣지 않으려고). 끝나는 날이 없으면 맨 뒤.
      const end = (sprint: { endDate?: unknown }) => (typeof sprint.endDate === 'string' ? Date.parse(sprint.endDate) || 0 : 0);
      const latest = [...(body.values ?? [])].sort((a, b) => end(b) - end(a))[0];
      return typeof latest?.id === 'number' ? latest.id : null;
    } catch {
      return null;
    }
  };

  return async ({ summary, text }) => {
    const sprint = await activeSprint();
    const response = await fetchImpl(`${config.baseUrl}/rest/api/3/issue`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        fields: {
          project: { key: config.projectKey },
          issuetype: { name: 'CS' },
          summary,
          description: toDocument(text),
          ...(sprint === null ? {} : { [SPRINT_FIELD]: sprint }),
        },
      }),
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) throw Object.assign(new Error('jira rejected'), { code: `jira_${response.status}` });
  };
}

/** 응답 뒤에 이슈를 만든다. 만들기·보내기 어느 쪽이 실패해도 오류 종류만 남기고 넘어간다. */
export function createCsLater(create: JiraCreate | undefined, kind: string, build: () => Promise<CsIssue>): void {
  if (!create) return;
  const job = build()
    .then((issue) => create(issue))
    .catch((error: unknown) => console.error(`jira_failed ${kind} ${errorCode(error)}`));
  waitUntil(job);
}
