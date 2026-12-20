# 긱뉴스 개발계 자동 수집

## 실행

- Vercel Cron이 `GET /api/cron/geeknews`를 매일 `22:00 UTC`(한국 시각 다음 날 07:00)에 호출한다. Vercel 요금제에 따라 정시가 아니라 해당 시간대 안에 실행될 수 있다.
- `aha-sesac-dev`의 Production 환경에 서버 전용 `CRON_SECRET`을 등록한다. Vercel이 `Authorization: Bearer <CRON_SECRET>`을 붙인다. 값을 소스·로그·브라우저에 넣지 않는다.
- `APP_URL`은 `https://aha-sesac-dev.vercel.app`이어야 한다. 요청 origin은 이 개발계 주소 또는 Vercel Production의 `VERCEL_URL`로 주입한 해당 배포 고유 주소만 허용한다. 실제 Vercel Cron은 고유 배포 주소로 요청한다. Preview 환경에서는 고유 주소를 주입하지 않으며 운영·데모에서도 수집하지 않는다. `dev` push로만 개발계에 배포한다.
- 첫 수집을 확인하려면 배포 후 같은 주소에 위 인증 헤더로 GET 요청한다. 관리자 화면에 수동 버튼은 이번 범위에 추가하지 않았다.

## 데이터와 실패 처리

[공식 Atom 피드](https://news.hada.io/rss/news)를 15초·2MiB 한도 내에서 읽는다. 엔트리의 제목(기존 DB 상한 100자), 발행일, 긱뉴스 토픽 URL과 원본 ID만 사용한다. 요약·본문·인사이트는 복제하지 않는다. 플랫폼 `geeknews`, 분류 `dev`, 매체 `GeekNews`로 기존 `news` 표에 저장한다.

모든 항목의 XML·토픽 URL·달력 날짜를 검증한 뒤 트랜잭션으로 저장한다. 잘못된 날짜·빈 피드·깨진 XML·과대 응답·HTTP 오류는 실패이며 지난 글을 유지한다. 외부 엔티티/DOCTYPE는 받지 않는다. 원본 ID나 표준 URL 중복이면 기존 행을 건드리지 않아 숨김 글을 되살리지 않는다. 동시 예약 실행도 DB 유일 제약으로 중복을 막는다.

성공 응답은 `ok`, `received`, `inserted`, `skipped`를 반환한다. Vercel 로그의 `geeknews_collected`에도 같은 개수를 기록한다. 피드 실패는 HTTP 502와 `feed_unavailable`, 로그 `geeknews_collection_failed`로 확인한다. 비밀 누락·틀린 인증은 401이며 피드를 읽지 않는다. 별도 수집 기록 테이블·관리자 상태 UI는 추가하지 않았다.

소식 목록/상세의 기존 7일 보관·관리자 숨김 규칙을 사용한다. SPEC SRC-03의 일일 노출 수 제한과 SRC-04의 관리자 수동 읽기 버튼은 후속 범위이며 이번 변경은 서버 수집과 예약 실행에 한정한다. 공식 피드는 최신 항목만 제공하므로 하루보다 오래 장애가 나면 그 사이의 모든 글을 복구한다고 보장하지 않는다.
