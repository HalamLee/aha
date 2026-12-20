-- 고용형태(예: 정규직, 계약직 1년). 원문에 적힌 말을 짧게 담고, 모르면 비워 둬요(SPEC ADMIN-01).
alter table job add column employment text not null default '' check (char_length(employment) <= 30);
