/**
 * Slack 알림(docs/MONITORING.md). 문의/건의 새 글과 Sentry 오류 알림을 Slack 수신 웹훅 하나로 보낸다.
 *
 * - 사용자가 쓴 글자(작성자 이름·제목·본문·오류 문구)는 plain_text 블록에만 넣는다. plain_text는 Slack이 멘션(<!channel>)·링크·굵게 같은
 *   서식을 해석하지 않아서 주입이 되지 않는다. 알림 미리보기 글(text)은 사용자 글자 없이 고정 문구만 쓴다.
 * - 보내기는 응답을 돌려준 뒤에 한다(Vercel waitUntil). Slack이 느리거나 실패해도 요청 결과는 바뀌지 않는다.
 * - 웹훅 주소는 비밀 값이라 로그에 남기지 않는다. 실패하면 상태 코드만 남긴다.
 */
import { waitUntil } from '@vercel/functions';
import sanitizeHtml from 'sanitize-html';
import { errorCode } from './errorCode.js';

/** 어느 배포에서 보낸 알림인지 */
export type Stage = 'production' | 'development' | 'local';
const STAGE_NAME: Record<Stage, string> = { production: '운영', development: '개발계', local: '로컬' };

/** VITE_APP_ENV(production·preview·local) → 알림에 적을 배포 */
export const stageOf = (appEnv: string | undefined): Stage =>
  appEnv === 'production' ? 'production' : appEnv === 'preview' ? 'development' : 'local';

const stageFromEnvironment = (environment: unknown): Stage =>
  environment === 'production' ? 'production' : environment === 'development' ? 'development' : 'local';

interface PlainText {
  type: 'plain_text';
  text: string;
  emoji?: boolean;
}
interface Mrkdwn {
  type: 'mrkdwn';
  text: string;
}
export type SlackBlock = { type: 'header'; text: PlainText } | { type: 'section'; text: PlainText | Mrkdwn };
export interface SlackMessage {
  /** 알림 미리보기 글. 사용자 글자를 넣지 않는다. */
  text: string;
  blocks: SlackBlock[];
}

/** Slack 블록 길이 제한: header 150자, section 3,000자. 여유를 두고 자른다. */
export const HEADER_MAX = 150;
export const BODY_MAX = 2500;
export const LINE_MAX = 300;

/** 글자 수(그림 문자 포함)로 잘라 넘치면 …을 붙인다. */
export function clip(text: string, max: number): string {
  const chars = Array.from(text);
  return chars.length <= max ? text : `${chars.slice(0, max - 1).join('')}…`;
}

const plain = (text: string): PlainText => ({ type: 'plain_text', text, emoji: false });

/**
 * 링크 블록(mrkdwn). 주소는 우리가 만든 것이거나 서명을 확인한 Sentry 주소만 넣지만,
 * 서식을 깨는 글자(<, >, |, 공백)가 있으면 링크를 만들지 않는다.
 */
function linkBlock(url: string, label: string): SlackBlock | null {
  if (!URL.canParse(url) || new URL(url).protocol !== 'https:' || /[<>|\s]/.test(url)) return null;
  return { type: 'section', text: { type: 'mrkdwn', text: `<${url}|${label}>` } };
}

const BLOCK_TAGS = /<\/(p|h2|h3|li|blockquote|pre)>|<br\s*\/?>|<hr\s*\/?>/gi;

/** 저장된 글 본문(정리된 HTML) → 읽기 쉬운 글자. 문단은 줄바꿈, 목록은 •, 태그는 지운다. */
export function htmlToText(html: string): string {
  const marked = html.replace(/<(td|th)(?:\s[^>]*)?>([\s\S]*?)<\/\1>/gi, (_cell, tag: string, contents: string) =>
    `<${tag}>${contents.replace(BLOCK_TAGS, ' ').trim()}</${tag}>`,
  ).replace(/<\/(?:td|th)>\s*<(?:td|th)>/gi, ' | ')
    .replace(/<\/tr>|<div class="callout[^"]*">|<\/div>/gi, '\n')
    .replace(/<li[^>]*>/gi, '• ').replace(BLOCK_TAGS, '\n');
  const text = sanitizeHtml(marked, { allowedTags: [], allowedAttributes: {} })
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&#39;', "'")
    .replaceAll('&nbsp;', ' ')
    .replaceAll('&amp;', '&');
  return text
    .split('\n')
    .map((line) => line.trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export interface AskPost {
  id: string;
  title: string;
  /** 저장된 HTML */
  body: string;
  /** 화면에 보이는 작성자 이름(관리자 모드 글이면 "관리자") */
  authorName: string;
}

/** 문의/건의 새 글 알림: 작성자, 제목, 본문(글자), 링크, 배포. 이메일 등 다른 정보는 넣지 않는다. */
export function askMessage(stage: Stage, appUrl: string, post: AskPost): SlackMessage {
  const heading = `[${STAGE_NAME[stage]}] 문의/건의 새 글`;
  const link = linkBlock(`${appUrl}/board/${post.id}`, '글 보러 가기');
  const blocks: SlackBlock[] = [
    { type: 'header', text: plain(heading) },
    { type: 'section', text: plain(clip(`작성자: ${post.authorName}\n제목: ${post.title}`, LINE_MAX * 2)) },
    { type: 'section', text: plain(clip(htmlToText(post.body) || '(내용 없음)', BODY_MAX)) },
  ];
  return { text: heading, blocks: link ? [...blocks, link] : blocks };
}

export interface Signup {
  /** 가입할 때 적은 실명 */
  name: string;
  email: string;
  type: 'STUDENT' | 'INSTRUCTOR' | 'MANAGER';
}

/** 가입 알림: 이름, 이메일, 구분, 링크. 강사·매니저는 승인 화면, 수강생은 바로 가입이라 회원 관리로 보낸다. */
export function signupMessage(stage: Stage, appUrl: string, signup: Signup): SlackMessage {
  const student = signup.type === 'STUDENT';
  const heading = `[${STAGE_NAME[stage]}] ${student ? '수강생 가입' : '강사·매니저 가입 신청'}`;
  const link = student ? linkBlock(`${appUrl}/admin/users`, '회원 관리 보기') : linkBlock(`${appUrl}/admin/approvals`, '승인하러 가기');
  const type = { STUDENT: '수강생', INSTRUCTOR: '강사', MANAGER: '매니저' }[signup.type];
  const blocks: SlackBlock[] = [
    { type: 'header', text: plain(heading) },
    { type: 'section', text: plain(clip(`이름: ${signup.name}\n이메일: ${signup.email}\n구분: ${type}`, LINE_MAX * 2)) },
  ];
  return { text: heading, blocks: link ? [...blocks, link] : blocks };
}

/** Sentry 알림 웹훅(event_alert)에서 쓰는 칸만 */
export interface SentryAlertEvent {
  title?: unknown;
  culprit?: unknown;
  environment?: unknown;
  platform?: unknown;
  level?: unknown;
  web_url?: unknown;
}

const text = (value: unknown): string => (typeof value === 'string' ? value : '');

/** Sentry 오류 알림. 오류 문구는 Sentry로 보내기 전에 이미 개인정보를 지웠다(monitoringPrivacy.ts). */
export function sentryMessage(event: SentryAlertEvent): SlackMessage {
  const where = event.platform === 'javascript' ? '화면' : '서버';
  const slow = text(event.title).startsWith('느린 요청');
  const heading = `[${STAGE_NAME[stageFromEnvironment(event.environment)]}] ${slow ? '서버 느림' : `${where} 오류`}`;
  const detail = [clip(text(event.title) || '(제목 없음)', LINE_MAX), text(event.culprit) && `위치: ${clip(text(event.culprit), LINE_MAX)}`]
    .filter(Boolean)
    .join('\n');
  const link = linkBlock(text(event.web_url), 'Sentry에서 보기');
  const blocks: SlackBlock[] = [
    { type: 'header', text: plain(clip(heading, HEADER_MAX)) },
    { type: 'section', text: plain(detail) },
  ];
  return { text: heading, blocks: link ? [...blocks, link] : blocks };
}

export type SlackSend = (message: SlackMessage) => Promise<void>;

/** 수신 웹훅으로 보낸다. 5초 안에 답이 없으면 끊는다. */
export function slackSender(webhookUrl: string, fetchImpl: typeof fetch = fetch): SlackSend {
  return async (message) => {
    const response = await fetchImpl(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(message),
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) throw Object.assign(new Error('slack rejected'), { code: `slack_${response.status}` });
  };
}

/**
 * 응답 뒤에 알림을 만들어 보낸다. Vercel은 waitUntil로 받은 일이 끝날 때까지 함수를 멈추지 않는다.
 * 만들기·보내기 어느 쪽이 실패해도 오류 종류만 남기고 넘어간다.
 */
export function notifyLater(send: SlackSend | undefined, kind: string, build: () => Promise<SlackMessage | null>): void {
  if (!send) return;
  const job = build()
    .then((message) => (message ? send(message) : undefined))
    .catch((error: unknown) => console.error(`slack_failed ${kind} ${errorCode(error)}`));
  waitUntil(job);
}
