-- 게시판(LIVE-PLAN 3.2절). 글과 댓글은 지우지 않고 deleted_at만 채워요.
-- as_admin: 관리자 모드로 쓴 것(2.5절). author_id는 실제로 쓴 ADMIN을 항상 남겨요(감사용).
-- notice(공지)는 관리자 모드 글만 될 수 있어요(2.6절 변경 상자 8번).

create table post (
  id         uuid primary key default gen_random_uuid(),
  author_id  text references member (user_id) on delete set null,
  as_admin   boolean not null default false,
  category   text not null check (category in ('free', 'meetup', 'info', 'ask', 'notice')),
  title      text not null check (char_length(title) between 2 and 100),
  -- 서버가 정리한 HTML
  body       text not null check (char_length(body) <= 30000),
  -- 태그를 뺀 글자 수
  body_len   int not null check (body_len between 1 and 5000),
  -- 공지 고정(2.6절 변경 상자 8번). 공지(notice)만 고정할 수 있어요.
  pinned     boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz,
  deleted_at timestamptz,
  deleted_by text check (deleted_by in ('author', 'admin')),
  constraint post_notice_is_admin check (category <> 'notice' or as_admin),
  constraint post_pinned_is_notice check (pinned = false or category = 'notice')
);

create index post_created_idx on post (created_at desc) where deleted_at is null;
create index post_author_idx on post (author_id);

-- 조회수(BOARD-03): 사람마다 한 번, 작성자는 세지 않아요. 조회수는 이 표의 행 개수예요.
create table post_view (
  post_id   uuid not null references post (id) on delete cascade,
  user_id   text not null references member (user_id) on delete cascade,
  viewed_at timestamptz not null default now(),
  primary key (post_id, user_id)
);

create table comment (
  id         uuid primary key default gen_random_uuid(),
  post_id    uuid not null references post (id),
  -- 대댓글은 한 단계만. 답글의 답글은 서버가 부모 댓글로 붙여요.
  parent_id  uuid references comment (id),
  author_id  text references member (user_id) on delete set null,
  as_admin   boolean not null default false,
  body       text not null check (char_length(body) between 1 and 1000),
  created_at timestamptz not null default now(),
  updated_at timestamptz,
  deleted_at timestamptz,
  deleted_by text check (deleted_by in ('author', 'admin'))
);

create index comment_post_idx on comment (post_id, created_at);
create index comment_parent_idx on comment (parent_id);
create index comment_author_idx on comment (author_id);

-- 좋아요(BOARD-09)
create table heart (
  user_id     text not null references member (user_id) on delete cascade,
  target_type text not null check (target_type in ('post', 'comment')),
  target_id   uuid not null,
  created_at  timestamptz not null default now(),
  primary key (user_id, target_type, target_id)
);

create index heart_target_idx on heart (target_type, target_id);
