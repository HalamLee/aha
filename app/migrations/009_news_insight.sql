-- 관리자가 직접 작성하는 소식 상세의 선택 항목. 기존 소식은 비워 둬요.
alter table news add column insight text check (char_length(insight) <= 1500);
