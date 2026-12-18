/** PostgreSQL이 겹치는 값을 거절했다. */
export const UNIQUE_VIOLATION = '23505';
/** PostgreSQL이 없는 행을 가리키는 값을 거절했다. */
export const FOREIGN_KEY_VIOLATION = '23503';

/** 로그에 남길 오류의 종류. 글(message)에는 접속 주소나 사용자가 보낸 값이 섞일 수 있어 쓰지 않는다. */
export function errorCode(error: unknown): string {
  if (!(error instanceof Error)) return 'unknown';
  return 'code' in error && typeof error.code === 'string' ? error.code : error.name;
}
