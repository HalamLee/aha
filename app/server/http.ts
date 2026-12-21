/** 모든 주소가 함께 쓰는 응답과 요청의 모양(참고 구현 http.ts) */
import type { Context, Env } from 'hono';
import { routePath } from 'hono/route';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import type { Approval, ErrorCode, Role, UserType } from '../src/live/contract.js';
import { errorCode } from './errorCode.js';
import type { Timing } from './timing.js';

/** 요청한 사람. 세션에서만 온다(요청 본문의 사용자 ID는 받지 않는다). 로그인하지 않았으면 null */
export interface Viewer {
  id: string;
  role: Role;
  type: UserType | null;
  /** 가입 동의(AUTH-02)를 마쳤는지 */
  consented: boolean;
  /** 프로필 등록 상태(LIVE-PLAN 2.4절 끝): 매니저·강사는 profile, 수강생은 profile + student_profile */
  hasProfile: boolean;
  /** 가입 승인(2.6절 변경 상자 9번). approved가 아니면 비로그인과 같은 범위 + 내 프로필 저장만 */
  approval: Approval;
}

/** 등록 회원 권한(글쓰기·댓글·좋아요·스크랩·수강생·채용)이 있는지: 동의 + 승인 + 프로필 등록 */
export const isFullMember = (viewer: Viewer | null): boolean =>
  !!viewer && viewer.consented && viewer.approval === 'approved' && viewer.hasProfile;

export interface AppEnv extends Env {
  Variables: { viewer: Viewer | null; timing: Timing };
}

/** 모든 오류의 모양. 화면은 code로 판단하고 message는 개발자가 읽는다. extra에는 field(입력 칸)나 id(겹친 글)를 담는다. */
export const fail = (
  c: Context,
  status: ContentfulStatusCode,
  code: ErrorCode,
  message: string,
  extra: { field?: string; id?: string } = {},
) => c.json({ error: { code, message, ...extra } }, status);

/** 주소의 종류, 상태 코드, 오류 종류만 남긴다. 실제 주소에는 사용자의 값이 들 수 있다. */
export const logError = (c: Context, status: number, error: unknown) =>
  console.error(`${c.req.method} ${routePath(c)} ${status} ${errorCode(error)}`);

/** 예상하지 못한 서버 오류를 오류 수집 도구(server/sentry.ts)로 보낸다. 주소는 경로 패턴만 넘긴다(실제 주소에는 사용자의 값이 들 수 있다). */
export interface Monitor {
  captureError(error: unknown, where: { method: string; route: string }): void;
  /** 오래 걸린 요청. 경로 패턴·걸린 시간·단계별 시간만 넘긴다. */
  captureSlow?(where: { method: string; route: string; totalMs: number; steps: Record<string, number> }): void;
}

/** JSON 객체인 본문. 깨졌거나 객체가 아니면 null */
export async function readBody(c: Context): Promise<Record<string, unknown> | null> {
  const body: unknown = await c.req.json().catch(() => null);
  return typeof body === 'object' && body !== null && !Array.isArray(body)
    ? (body as Record<string, unknown>)
    : null;
}

export const badBody = (c: Context) => fail(c, 400, 'bad_request', 'body must be a JSON object');

/** 프로필 사진만 쓰는 캐시 머리글(LIVE-PLAN 7절). app.ts는 이 값이 아니면 모두 no-store로 바꾼다. */
export const PHOTO_CACHE = 'private, max-age=604800';
