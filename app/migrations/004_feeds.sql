-- 채용·소식·스크랩(LIVE-PLAN 3.2절). 지우지 않고 deleted_at만 채워요.
-- url_key는 원문 링크의 표준 모양(server/urlKey.ts). 숨김·삭제한 것과도 겹치면 안 돼서 그냥 unique예요.

create table job (
  id             uuid primary key default gen_random_uuid(),
  platform       text not null check (platform in ('wanted', 'saramin', 'jobkorea', 'remember', 'rocketpunch', 'jumpit', 'company', 'etc')),
  platform_etc   text check (char_length(platform_etc) <= 20),
  company        text not null check (char_length(company) between 1 and 40),
  title          text not null check (char_length(title) between 2 and 100),
  url            text not null check (char_length(url) <= 500 and url ~ '^https?://'),
  url_key        text not null unique,
  role           text not null default '',
  career         text not null default '',
  domain         text not null default '',
  location       text not null default '' check (char_length(location) <= 30),
  -- null이면 상시
  deadline       date,
  recruit_closed boolean not null default false,
  content        text not null default '' check (char_length(content) <= 20000),
  hidden         boolean not null default false,
  posted_at      timestamptz not null default now(),
  collected_at   timestamptz not null default now(),
  created_by     text references member (user_id) on delete set null,
  updated_at     timestamptz,
  deleted_at     timestamptz
);

create index job_deadline_idx on job (deadline) where deleted_at is null and not hidden;
create index job_platform_idx on job (platform, collected_at);

create table news (
  id           uuid primary key default gen_random_uuid(),
  platform     text not null check (platform in ('email', 'web', 'geeknews', 'etc')),
  platform_etc text check (char_length(platform_etc) <= 20),
  category     text not null check (category in ('fintech', 'pm', 'dev')),
  outlet       text not null check (char_length(outlet) between 1 and 30),
  title        text not null check (char_length(title) between 2 and 100),
  summary      text check (char_length(summary) <= 120),
  url          text not null check (char_length(url) <= 500 and url ~ '^https?://'),
  url_key      text not null unique,
  content      text not null default '' check (char_length(content) <= 20000),
  published_at timestamptz not null,
  collected_at timestamptz not null default now(),
  hidden       boolean not null default false,
  -- 긱뉴스 원본 ID(P1)
  external_id  text unique,
  created_by   text references member (user_id) on delete set null,
  updated_at   timestamptz,
  deleted_at   timestamptz
);

create index news_published_idx on news (published_at desc) where deleted_at is null and not hidden;

-- saved: 채용·소식을 스크랩할 때의 회사·제목·마감일·링크·매체 이름·분류·발행일(내려가도 마이페이지에 남아요)
create table scrap (
  user_id     text not null references member (user_id) on delete cascade,
  target_type text not null check (target_type in ('post', 'job', 'news')),
  target_id   uuid not null,
  created_at  timestamptz not null default now(),
  saved       jsonb,
  primary key (user_id, target_type, target_id)
);
