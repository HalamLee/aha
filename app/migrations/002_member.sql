-- 회원(LIVE-PLAN 3.2절). 역할(role)과 유형(type)은 따로예요(2.5·2.6절).
-- 처음 관리자는 가입한 뒤 개발자가 직접 바꿔요(2.6절 변경 상자 7번):
--   update member set role = 'ADMIN' where user_id = (select id from "user" where email = $1);

create table member (
  user_id       text primary key references "user" (id) on delete cascade,
  role          text not null default 'MEMBER' check (role in ('MEMBER', 'ADMIN')),
  -- 프로필을 만들기 전에는 null일 수 있어요. 정하는 곳은 staff_email(아래)이고, 등록되지 않은 이메일은 STUDENT예요.
  type          text check (type in ('MANAGER', 'INSTRUCTOR', 'STUDENT')),
  status        text not null default 'active' check (status in ('active', 'suspended')),
  -- null이면 가입 동의(AUTH-02) 전이에요.
  consented_at  timestamptz,
  terms_version text check (char_length(terms_version) <= 20),
  -- 사진이 없을 때 아바타 바탕
  tone          smallint not null default 1 check (tone between 1 and 5),
  joined_at     timestamptz not null default now()
);

create index member_type_idx on member (type) where status = 'active';

-- 관리자가 미리 등록한 강사·매니저 이메일(2.6절 변경 상자 2번). 이 표의 이메일은 관리자 화면에서만 보여요.
-- 이메일은 소문자로만 저장해요(citext 대신. 로컬 PGlite에 확장을 따로 넣지 않으려고).
create table staff_email (
  email      text primary key check (email = lower(email) and char_length(email) between 3 and 254 and email like '%_@_%'),
  type       text not null check (type in ('MANAGER', 'INSTRUCTOR')),
  created_by text references member (user_id) on delete set null,
  created_at timestamptz not null default now()
);

-- 모든 유형의 공통 프로필. 매니저·강사는 이 행이 있으면 "프로필 등록" 상태예요.
create table profile (
  user_id       text primary key references member (user_id) on delete cascade,
  name          text not null check (char_length(name) between 1 and 20),
  status_msg    text not null default '' check (char_length(status_msg) <= 50),
  registered_at timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

-- 수강생 항목. 수강생은 profile과 이 행이 모두 있어야 "프로필 등록" 상태예요.
-- 코드 값이 목록(src/mock/codes.ts)에 있는지는 서버의 zod가 확인해요.
create table student_profile (
  user_id         text primary key references profile (user_id) on delete cascade,
  goal            text not null check (goal in ('edu', 'job', 'both')),
  prev_jobs       text[] not null check (cardinality(prev_jobs) >= 1),
  prev_job_etc    text check (char_length(prev_job_etc) <= 20),
  prev_domains    text[] not null default '{}',
  prev_domain_etc text check (char_length(prev_domain_etc) <= 20),
  want_jobs       text[] not null check (cardinality(want_jobs) >= 1),
  want_job_etc    text check (char_length(want_job_etc) <= 20),
  want_domains    text[] not null default '{}',
  want_domain_etc text check (char_length(want_domain_etc) <= 20),
  sido            text not null,
  sigungu         text not null,
  gender          text not null check (gender in ('f', 'm')),
  updated_at      timestamptz not null default now()
);

-- 프로필 사진(7절). 256×256 JPEG·WebP, 200KB 이하
create table profile_photo (
  user_id      text primary key references member (user_id) on delete cascade,
  bytes        bytea not null check (octet_length(bytes) <= 204800),
  content_type text not null check (content_type in ('image/jpeg', 'image/webp')),
  updated_at   timestamptz not null default now()
);
