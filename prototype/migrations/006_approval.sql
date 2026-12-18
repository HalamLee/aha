-- 회원 구분 선택과 강사·매니저 가입 승인(LIVE-PLAN 2.6절 변경 상자 9번). 2번(관리자가 이메일 미리 등록)을 대체해요.
-- - 회원 구분(type)은 가입 동의 화면에서 본인이 골라요. 고르기 전(동의 전)에는 null이에요.
-- - 수강생은 바로 approved, 강사·매니저는 pending(승인 대기)으로 시작해요. 관리자가 승인·수강생으로 바꿔 승인·거절해요.
-- - 이미 있는 회원은 모두 approved예요(지금까지의 유형은 관리자가 정한 것이라 승인된 것으로 봐요).
-- 표·칼럼은 더하기만 하는 원칙(3.1절)의 예외로 staff_email 표를 지워요: 기능 자체를 없앤 사용자 결정이고, 그 표를 읽는 코드도 함께 없앴어요.

alter table member
  add column approval text not null default 'approved' check (approval in ('approved', 'pending', 'rejected')),
  -- 가입 때 본인이 고른 구분. 관리자가 [수강생으로 바꿔 승인]하면 type만 STUDENT로 바뀌고 이 값은 남아 안내에 써요.
  add column requested_type text check (requested_type in ('MANAGER', 'INSTRUCTOR', 'STUDENT')),
  -- 신청 시각(강사·매니저를 골라 승인 대기가 된 시각). 관리자 가입 승인 목록의 정렬과 표시에 써요.
  add column requested_at timestamptz;

-- 승인 대기·거절은 강사·매니저만이에요. 수강생은 언제나 approved예요.
alter table member
  add constraint member_student_approved check (approval = 'approved' or coalesce(type in ('MANAGER', 'INSTRUCTOR'), false));

-- 관리자 가입 승인 목록(대기만)
create index member_pending_idx on member (requested_at) where approval = 'pending';

drop table if exists staff_email;
