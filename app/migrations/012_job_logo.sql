-- 회사 로고도 파일은 저장하지 않고 원본 주소만 담아요(SPEC ADMIN-01). 없으면 비워 두고 화면은 회사명 첫 글자를 보여 줘요.
-- 주소의 https·허용 호스트 검사는 서버가 해요(src/lib/imageUrls.ts).
alter table job add column logo_url text check (char_length(logo_url) <= 500);
