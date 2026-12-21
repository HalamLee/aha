-- 요즘IT를 자동 수집 출처로 추가한다(AHA-44). GeekNews처럼 개발계에서 읽어 와 운영으로 게시한다.
alter table news drop constraint news_platform_check;
alter table news add constraint news_platform_check check (platform in ('email', 'web', 'geeknews', 'yozm', 'etc'));
