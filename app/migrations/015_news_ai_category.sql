-- 소식에 AI 분류를 추가한다(AHA-44). 핀테크·PM·개발에 더해 ai를 받는다.
alter table news drop constraint news_category_check;
alter table news add constraint news_category_check check (category in ('fintech', 'pm', 'dev', 'ai'));
