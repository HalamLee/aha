-- 게시판 카테고리 '홍보'(promo) 추가(AHA-47). 글 종류 제한만 넓혀요. 기존 글은 그대로예요.
alter table post drop constraint post_category_check;
alter table post add constraint post_category_check check (category in ('free', 'meetup', 'info', 'promo', 'ask', 'notice'));
