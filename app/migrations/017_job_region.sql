-- 공고 지역(목록 필터용). 서울 전 지역(seoul) / 경기 판교(gyeonggi). 이미 있던 공고는 모두 서울이에요. 근무지(location) 글은 그대로 둬요(SPEC JOB-04, ADMIN-01).
alter table job add column region text not null default 'seoul' check (region in ('seoul', 'gyeonggi'));
