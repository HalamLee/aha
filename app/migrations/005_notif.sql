-- 알림 읽음(NOTI-03). 알림 자체는 저장하지 않고 화면이 계산해요. 키 모양: comment:<id>, job:<id>:<단계>
create table notif_read (
  user_id text not null references member (user_id) on delete cascade,
  key     text not null check (char_length(key) between 1 and 80),
  read_at timestamptz not null default now(),
  primary key (user_id, key)
);
