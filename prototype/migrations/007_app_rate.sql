-- 앱 안 횟수 제한(SECURITY-REVIEW M3·L3, LIVE-PLAN 4.6절). 표 하나를 더하기만 해요.
-- - 키 모양: guest:<IP>(로그인 없이 부르는 읽기, 1분), profile:<회원 ID>(프로필 저장, 1시간)
-- - 정해진 길이(window)의 고정 구간마다 센다. 구간이 지나면 다음 요청에서 1로 다시 시작해요.
-- - 로그인 횟수는 여기가 아니라 Better Auth의 "rateLimit" 표가 세요.
create table app_rate (
  key          text not null primary key check (char_length(key) between 1 and 200),
  window_start timestamptz not null default now(),
  count        integer not null default 1 check (count >= 1)
);

-- 오래된 행 지우기(server/rateLimit.ts)
create index app_rate_window_idx on app_rate (window_start);
