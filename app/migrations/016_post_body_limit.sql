-- 게시판 글 본문 상한 확대(AHA-57). 글자 수(태그 제외) 5,000 → 10,000, 저장 HTML 전체 길이 30,000 → 60,000.
-- 제한만 넓혀요. 기존 글은 그대로예요.
alter table post drop constraint post_body_len_check;
alter table post add constraint post_body_len_check check (body_len between 1 and 10000);
alter table post drop constraint post_body_check;
alter table post add constraint post_body_check check (char_length(body) <= 60000);
