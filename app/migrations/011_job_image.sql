-- 본문이 그림뿐인 공고는 이미지 파일을 저장하지 않고 원본 이미지 주소만 담아요(SPEC ADMIN-01·JOB-05).
-- 주소의 https·허용 호스트 검사는 서버가 해요(src/lib/imageUrls.ts).
alter table job add column image_urls text[] not null default '{}' check (cardinality(image_urls) <= 10);
