-- 강사·매니저는 profile 행만 있어도 등록 상태가 되므로 가입 실명은 회원에 따로 둬요.
-- 기존 회원과 동의 전 회원의 실명은 비워 둬요.
alter table member add column real_name text check (char_length(real_name) between 1 and 20);
