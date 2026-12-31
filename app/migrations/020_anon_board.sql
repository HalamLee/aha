-- 익명 게시판(AHA-76). 익명(anon) 카테고리를 더하고, 새로 쓰는 익명·문의/건의 글을 익명으로 표시해요.
-- anonymous: 이 값이 true인 글만 작성자를 가려요. 기존 글은 false라 문의/건의도 지금처럼 실명이에요.
-- anon_no: 익명 글의 댓글 번호(0 = 글쓴이 "익명", 1부터 "익1"). 탈퇴·삭제가 있어도 안 바뀌게 쓸 때 저장해요.
alter table post drop constraint post_category_check;
alter table post add constraint post_category_check check (category in ('free', 'meetup', 'info', 'promo', 'anon', 'ask', 'notice'));
alter table post add column anonymous boolean not null default false;
alter table comment add column anon_no int check (anon_no >= 0);
