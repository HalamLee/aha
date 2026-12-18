# QA-C 결과: 관리자 · 권한 우회 · 보안 · 분석 · 오류

> **작성 중** — 영역이 끝날 때마다 채워요. 맨 위 요약은 마지막에 확정해요.

환경: 데모 `http://[::1]:4173` · 로컬 실제 `http://localhost:5192`(가짜 구글 로그인, PGlite). 계정은 모두 `qa-c-` 접두어예요.

## BYPASS (권한 우회 시도)

3.2절 `call()` 대신 같은 요청을 Node 스크립트(가짜 로그인 쿠키)로 보냈어요.

#### QA-BYPASS-01 남의 글·댓글을 API로 수정·삭제
- 결과: 통과 · 환경: 로컬 · 계정: S1, S2, AD
- 메모: S1의 S2 글 수정·삭제, 댓글 수정 모두 403. 관리자의 남의 일반 글·댓글 수정도 403. 글 내용 그대로.

#### QA-BYPASS-02 일반 회원의 `asAdmin`과 공지 카테고리
- 결과: 통과 · 환경: 로컬 · 계정: S1, A1, AD
- 메모: `asAdmin` 글·댓글, `category: notice` 모두 403. 관리자도 `asAdmin` 없이 공지를 만들면 403.

#### QA-BYPASS-03 관리자 API 직접 호출
- 결과: 통과 · 환경: 로컬 · 계정: S1, G, MP(대기 매니저)
- 메모: `/api/admin/*`(조회·역할 변경·승인·채용 등록·삭제·없는 경로) 모두 404 `not_found`. 역할·대기 상태 변화 없음.

#### QA-BYPASS-04 미등록·동의 전의 쓰기 요청
- 결과: 통과 · 환경: 로컬 · 계정: S0, C, G
- 메모: S0는 글·좋아요·스크랩 403 `needs_profile`, C는 403 `needs_consent`(프로필 저장 포함), G는 401 `signed_out`.

#### QA-BYPASS-05 정지된 회원의 남은 세션
- 결과: 확인 필요(접근은 막힘, 안내가 문서와 다름) · 환경: 로컬 · 계정: SU, AD
- 메모: 정지하는 순간 서버가 세션을 지워요. 그래서 남은 탭의 bootstrap은 403이 아니라 200 + `me: null`, 글 등록은 401 `signed_out`이에요. 아무것도 못 하는 것은 맞지만, 기대한 403 `suspended`가 아니라서 화면 안내가 "정지"가 아닌 "로그인이 끝났어요"가 될 수 있어요. 다시 로그인하면 `/?error=suspended`로 정지 안내가 나와요. (낮음)

#### QA-BYPASS-06 남의 프로필·구분·역할을 API로 바꾸기
- 결과: 통과 · 환경: 로컬 · 계정: S1, S2
- 메모: `userId`·`role` 칸은 400, 다른 구분은 409 `type_locked`, `X-User-Id` 불일치 409. S2 이름·S1 역할 그대로.

#### QA-BYPASS-07 다른 사이트에서 보낸 요청(CSRF)과 형식
- 결과: 통과 · 환경: 로컬 · 계정: S1
- 메모: 다른 Origin·Origin 없음 403 `bad_origin`, `text/plain` 403 `bad_content_type`, 200KB 413 `too_long`. `/api` 응답에 `Cache-Control: no-store`.

## SEC (보안)

#### QA-SEC-01 게시글 본문의 스크립트·위험 링크
- 결과: 통과(데모) · 환경: 데모 · 계정: S1(데모 수강생)
- 메모: `img onerror`·`javascript:` 링크·`style`·`class`·`script`가 든 HTML을 붙여 넣으면 편집기부터 `<p>앞</p><p>눌러</p><p>끝</p>`만 남아요. 저장 뒤 상세도 같고 경고창 0번. 로컬 실제는 SEC-02(서버 정리)로 확인했어요.

#### QA-SEC-02 API로 직접 넣은 위험 HTML도 서버가 정리
- 결과: 통과 · 환경: 로컬 · 계정: S1
- 메모: `script`·`style`·`iframe`·`img`·`svg`·`onclick`·`data:`·`javascript:`·`//` 링크가 지워지고 `a`에 `target`/`rel`이 붙어요. 정리하면 0자인 본문은 400 `field: body`.

#### QA-SEC-03 댓글·상태 메시지·채용 본문은 글자로만
- 결과: 통과 · 환경: 데모(댓글·상태 메시지·채용 본문) · 로컬(댓글 저장값) · 계정: S1, AD
- 메모: 셋 다 태그 글자가 그대로 보이고 실행·서식 적용이 없어요. 댓글의 `https://` 주소만 링크.

#### QA-SEC-04 다른 사람 사진 주소
- 결과: 통과 · 환경: 로컬 · 계정: G, S0, C, S1, AD
- 메모: G 401, S0 403 `needs_profile`, C 403 `needs_consent`, S1 200(`private`, `nosniff`). 정지된 회원 사진은 S1 404, 관리자 200.

#### QA-SEC-05 비로그인 bootstrap 응답에 개인정보가 없음
- 결과: 통과 · 환경: 로컬 · 계정: G
- 메모: `users`·`jobs`·`scraps` 비어 있고, 글은 본문·작성자 없음, 댓글은 개수용 껍데기만. `@`·이름·본문 단어 없음.

#### QA-SEC-06 관리자 글의 실제 작성자는 남에게 숨김
- 결과: 통과 · 환경: 로컬 · 계정: S1, AD, AD2
- 메모: 공지·관리자 댓글의 `authorId`는 쓴 관리자에게만, S1과 다른 관리자에게는 `null`.

#### QA-SEC-07 검색 엔진 차단
- 결과: 통과(로컬) · 배포 응답 헤더는 확인 필요 · 환경: 로컬
- 메모: `<meta name="robots" content="noindex, nofollow">`, `/robots.txt`는 `Disallow: /`. `X-Robots-Tag`는 `prototype/vercel.json`에만 있어 배포에서 확인해야 해요.
