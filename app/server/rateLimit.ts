/**
 * 앱 안 횟수 제한(SECURITY-REVIEW M3·L3, LIVE-PLAN 4.6절). 서버 함수끼리 메모리를 나누지 않아서 app_rate 표(007)에 센다.
 * 고정 구간: 한 키의 첫 요청부터 windowSeconds 동안 max번까지. 세기와 판단은 upsert 한 번이라 동시 요청에도 어긋나지 않는다.
 */
import type { BetterAuthOptions } from 'better-auth';
import { getIP } from 'better-auth/api';
import type { Queryable } from './load/types.js';

/** 가장 긴 구간(프로필 저장 1시간)보다 오래된 행은 지운다. */
const KEEP = "interval '2 hours'";

/** 2시간 지난 행을 지운다. 트랜잭션 안에서 부르지 않는다(SECURITY-REVIEW I-2). */
export const purgeOldRates = (db: Queryable) => db.query(`delete from app_rate where window_start < now() - ${KEEP}`);

/**
 * 한 번 센다. 이번 요청까지 max번 이하면 true, 넘었으면 false.
 * 구간이 새로 시작되면 옛 행을 청소한다. 트랜잭션 안에서 세는 호출은 onNewWindow를 넘겨, 청소를 트랜잭션이 끝난 뒤에 직접 하게 한다.
 * (안에서 지우면 동시에 새 구간을 연 두 트랜잭션이 지울 행을 두고 교착할 수 있고, 같은 키의 낡은 행은 자기 잠금에 걸린다.)
 */
export async function hitLimit(
  db: Queryable,
  key: string,
  max: number,
  windowSeconds: number,
  onNewWindow?: () => void,
): Promise<boolean> {
  const { rows } = await db.query<{ count: number }>(
    `insert into app_rate as r (key) values ($1)
     on conflict (key) do update set
       count = case when r.window_start <= now() - make_interval(secs => $2) then 1 else r.count + 1 end,
       window_start = case when r.window_start <= now() - make_interval(secs => $2) then now() else r.window_start end
     returning count`,
    [key, windowSeconds],
  );
  const count = rows[0]!.count;
  // 구간이 새로 시작될 때만 청소해서 요청마다 지우지 않는다.
  if (count === 1) {
    if (onNewWindow) onNewWindow();
    else await purgeOldRates(db);
  }
  return count <= max;
}

/** 한 키의 현재 구간이 시작된 시각. 구간이 끝났거나 행이 없으면 null(지금 쓸 수 있다). */
export async function windowStart(db: Queryable, key: string, windowSeconds: number): Promise<Date | null> {
  const { rows } = await db.query<{ window_start: Date }>(
    `select window_start from app_rate where key = $1 and window_start > now() - make_interval(secs => $2)`,
    [key, windowSeconds],
  );
  return rows[0]?.window_start ?? null;
}

/**
 * 요청한 사람의 IP. Better Auth의 로그인 횟수 제한과 같은 방식(같은 머리글·같은 설정)으로 읽는다.
 * 믿을 만한 IP를 못 읽으면 null이다(값이 여러 개인 X-Forwarded-For 등, SECURITY-REVIEW P1).
 */
export const clientIp = (request: Request, options: BetterAuthOptions): string | null => getIP(request, options);
