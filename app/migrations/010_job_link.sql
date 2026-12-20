-- 같은 공고가 여러 채용 플랫폼에 올라오면 공고는 하나만 두고 원문 링크만 더해요(SPEC SRC-02·ADMIN-01).
-- 대표 링크는 지금처럼 job.url·job.url_key에 두고(스크랩 saved.url·job_click이 그대로 써요), 추가 링크만 이 표에 둬요.
-- url_key는 이 표 안에서 unique이고, job.url_key와 겹치는지는 서버가 저장할 때 같은 잠금 안에서 확인해요.
-- 공고는 지우지 않고 deleted_at만 채우므로, 지운 공고의 추가 링크도 남아 다시 등록을 막아요.

create table job_link (
  job_id       uuid not null references job (id) on delete cascade,
  position     smallint not null check (position between 1 and 7),
  platform     text not null check (platform in ('wanted', 'saramin', 'jobkorea', 'remember', 'rocketpunch', 'jumpit', 'company', 'etc')),
  platform_etc text check (char_length(platform_etc) <= 20),
  url          text not null check (char_length(url) <= 500 and url ~ '^https?://'),
  url_key      text not null unique,
  created_at   timestamptz not null default now(),
  primary key (job_id, position)
);

-- 원문 게시일(플랫폼에 공고가 올라온 날). 모르면 비워요. posted_at(아하 등록 시각)과 달라요.
alter table job add column posted_on date;
