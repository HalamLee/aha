# 아하 실제 버전 보안 검토 (SECURITY-REVIEW)

## 재검증 — 수정 커밋 9개 (2026-12-19 04:00 KST)

대상: `44690b7`(M2) · `ca0d631`(M3) · `b32769c`(L1) · `38b3e5a`(L3) · `c2c4b7d`(L4) · `290cd02`(L5) · `607d9bd`(L6) · `caf204c`(L7) · `098767a`(L2). 검증할 때 HEAD는 `8abc1e9`였어요. `098767a` 뒤로는 디자인 시안만 바뀌었고 `server/`·`api/`·`migrations/`·`src/`·`vercel.json`은 그대로예요(`git diff --stat 098767a HEAD`).
방법: 저장소 밖 임시 vitest(`app.request`, 메모리 PGlite), 운영 조건(`NODE_ENV=production`)으로 `getIP` 직접 호출, CSP를 붙인 데모 빌드를 ego 브라우저로 열어 보기. 코드는 고치지 않았어요.

### R0. 결론

**9개 가운데 7개는 막혔고, 2개(M3·L4)는 부분만 막혔어요. 새 Critical·High는 없어요.** CSP는 화면 기능을 깨지 않았어요(위반 0건).

파급: 그대로 공개하면 두 가지가 남아요.
- **M3:** 로그인 없는 반복 호출은 막혔어요. 하지만 **아무 구글 계정으로 로그인만 하면(가입 동의 전이어도) `GET /api/bootstrap`을 제한 없이** 부를 수 있어요. 원래 걱정한 Neon 사용량 소진은 구글 계정 하나면 아직 가능해요(R-1).
- **L4:** "관리자" 사칭은 그대로는 막혔어요. 하지만 **보이지 않는 한글 채움 문자(U+3164) 등을 뒤에 붙이면 "관리자ㅤ"가 저장**돼서 화면에는 "관리자"로 보여요(R-2).

권고: 공개 전에 R-1(로그인한 사람도 사람마다 세기, 몇 줄)과 R-2(이름 규칙에 `\p{Default_Ignorable_Code_Point}` 더하기, 한 줄)를 고치고, Vercel 방화벽 규칙(LIVE-PLAN 4.6절, `/api` IP당 1분 300번)도 함께 만들어 주세요.

### R1. 항목별 판정

| ID | 판정 | 재현 결과(지금 코드) | 남은 것 |
|---|---|---|---|
| M2 로그인 시작 횟수 | **막힘** | 같은 IP에서 60번 모두 200, 61·62번째 429. 처음 검토의 재현(6번 중 4번째부터 429)은 이제 6번 모두 200 | 없음. Vercel이 `X-Forwarded-For`를 덮어써서 IP를 읽을 수 있음(R4-1, 아래 처음 검토의 P1) |
| M3 비로그인 읽기 횟수 | **부분** | 비로그인 같은 IP 121번째 429, 가짜 세션 쿠키도 비로그인으로 세짐(429), IPv6는 /64로 묶임. **동의 전 세션으로 300번 → 429 0번** | R-1 고침(ca0a944) |
| L1 동의 전 계정 데이터 | **막힘** | 동의 전 `bootstrap`의 `db`가 비로그인과 글자 하나까지 같음. `me`는 본인 칸만. 동의 전이 부를 수 있는 주소는 `bootstrap`·`news/:id`·동의뿐(사진 403, 채용 403, 관리자 404, `HEAD /api/bootstrap`도 같은 처리) | 없음 |
| L2 CSP | **막힘, 화면 정상** | 아래 R2 | 실제 배포에서 GA4·Amplitude 수집을 한 번 확인 |
| L3 프로필 저장 횟수 | **막힘** | 20번째까지 200, 21·22번째 429, 저장된 이름은 20번째 값 그대로 | 없음 |
| L4 이름 사칭·숨은 글자 | **부분** | "관리자"·U+202E 이름 400. **"관리자"+U+3164·U+034F는 서버 200** | R-2 고침(cc7ff3a), R-3 고침(97f6857) |
| L5 관리자 명단 | **막힘** | 일반 회원 응답에 남의 `isAdmin` 모두 false, 응답 어디에도 `"ADMIN"` 글자 없음, 카드 칸은 `id,isAdmin,type,tone,profile`뿐(정렬·`tone`도 역할과 무관) | 없음 |
| L6 내려간 관리자의 삭제 | **막힘** | 내려간 사람의 관리자 모드 공지 삭제 403, 자기 이름 일반 글 삭제 204, 다른 ADMIN의 삭제 204 | 화면은 아래 R4-3 |
| L7 사진 메타데이터 | **막힘** | APP1(GPS)·COM·APP14가 빠지고 스캔 데이터는 그대로, 다시 읽어도 같은 바이트 | I-1(APP0 내용) |

### R2. CSP가 화면을 깨는지 (L2)

- **빌드 결과:** 데모·실제 빌드 모두 `index.html`에 인라인 스크립트·스타일이 없어요. JS에 `new Function`·`eval`도 없어요. 실제 빌드에 들어 있는 바깥 주소는 `www.googletagmanager.com`(스크립트), `*.amplitude.com`(수집 api2·설정 sr-client-cfg·진단 diagnostics 등은 `connect-src`의 `https://*.amplitude.com` 안), 글꼴 `cdn.jsdelivr.net`뿐이에요. Amplitude 번들의 `cdn.amplitude.com/libs/background-capture…`·`visual-tagging-selector…`는 스크립트라 막히지만, Amplitude 관리 화면의 시각 태깅 도구를 이 사이트에 붙일 때만 불러요. 사용자 화면과 수집에는 영향이 없어요. 화면의 `<img>`는 본인 사진(`/api/photos`)과 `data:`·`blob:`뿐이고, iframe·worker·`<form action>`은 없어요.
- **ego 브라우저:** `vercel.json` 머리글을 그대로 붙인 임시 서버(127.0.0.1:4175)로 데모 빌드를 열었어요. 홈·게시판·수강생·채용·소식·마이페이지·글쓰기·프로필 수정 8곳에서 **위반 0건**이었고, 깨진 이미지도 없었어요. Pretendard 글꼴을 불러왔고, 글쓰기 편집기에서 입력·굵게(`<strong>`)가 되고, 프로필 사진 올리기(PNG → 256×256 JPEG data URL)도 됐어요. 일부러 넣은 인라인 스크립트와 허용 밖 주소의 스크립트는 막혔어요(위반 2건, 실행 안 됨).
- **확인하지 못한 것:** 실제 빌드의 GA4·Amplitude 전송은 가짜 ID로 바깥에 요청이 나가서 열지 않았어요. 수정 워커의 ego 브라우저 확인(위반 0건, 수집 통과)과 위 정적 분석으로 판단했어요. GA4 속성에서 Google 신호·광고 연결을 켜면 `www.google.com`·`doubleclick.net`으로 가는 요청이 막혀요. 화면은 그대로고 그 데이터만 빠져요(참고).

### R3. 새로 찾은 것

**R-1. M3 우회: 로그인한 세션은 세지 않음 (Medium, 쉬움)**
- 위치: `server/app.ts:151` — `c.get('viewer') !== null`이면 바로 통과해요. 가입 동의 전 세션도 viewer가 있어서 세지 않아요.
- 재현: 동의하지 않은 새 구글 계정 세션으로 같은 IP에서 `GET /api/bootstrap` 300번 → 모두 200(429 0번). 수정 워커의 테스트 "로그인한 사람은 같은 IP여도 세지 않는다"가 이 동작을 정해 두었어요.
- 영향: 로그인 없는 공격은 막혔지만, 구글 계정 하나면 요청마다 글·댓글·좋아요·소식 표를 읽게 할 수 있어요(L1 뒤로는 비로그인 범위만 읽지만 조회는 그대로). Vercel 방화벽 규칙이 아직 없어서 막을 곳이 없어요.
- 고치는 방법: 로그인한 요청은 IP 대신 사람마다 세요. 예: `viewer`가 있으면 `user:<viewer.id>`로 1분 60번. 화면은 1분마다 한 번(`src/live/LiveStore.tsx:26`, `REFRESH_MS`)과 창이 다시 보일 때, 저장한 뒤에만 부르니 넉넉해요. 동의 전 세션만이라도 비로그인처럼 IP로 세면 가장 작게 고칠 수 있어요. 공개 전에 Vercel 방화벽 규칙도 함께 만들어 주세요.

**R-2. L4 우회: Cc·Cf가 아닌 보이지 않는 글자 (Low, 쉬움)**
- 위치: `src/lib/textRules.ts:7`(`squash`), `:11`(`CONTROL_OR_FORMAT`), `:27`(`hasHiddenChar`)
- 재현: `nameProblem`이 아래를 모두 통과시켰어요. U+3164(한글 채움), U+3164 하나만 쓴 이름(빈 이름처럼 보임), U+FFA0, U+115F, U+1160, U+034F(결합 자소 잇기), U+FE0F, U+180B, U+17B4, U+2800(점자 빈칸). 서버에서도 `PUT /api/me/profile {"name":"관리자\u3164"}`와 `"관리자\u034f"`가 200이었어요. U+200B·U+00AD·태그 문자처럼 Cf인 글자는 막혀요. 제목도 U+3164 두 개("ㅤㅤ", 빈 제목처럼 보임)가 통과해요.
- 고치는 방법: 이름에는 `\p{Default_Ignorable_Code_Point}`와 U+2800을 더 막아요(`/[\p{Cc}\p{Cf}\p{Default_Ignorable_Code_Point}\u2800]/u`, node에서 U+3164·U+034F·U+FE0F가 걸리는 것 확인함). 예약어 비교 전에 결합 부호(`\p{M}`)도 빼고, 이름에 글자·숫자(`\p{L}\p{N}`, 채움 문자 제외)가 하나는 있어야 한다는 검사를 더하면 빈 이름도 막혀요. 제목·댓글은 이모지를 위해 ZWJ(U+200D)와 U+FE0F만 남기고 같은 규칙을 쓰면 돼요.

**R-3. 상태 메시지·'기타' 직접 입력에는 숨은 글자 검사가 없음 (Low)**
- 위치: `server/routes/me.ts:64-67`(상태 메시지), `:51`(`etcText`)
- 재현: 상태 메시지 `"\u202e요세하녕안"` 저장 200.
- 영향: 카드에 보이는 글의 방향을 뒤집을 수 있어요. 이름·제목처럼 사칭에 쓰이는 칸은 아니라 낮아요.
- 고치는 방법: 두 칸에 `hasHiddenChar`를 더해요(R-2를 고친 규칙으로).

**참고**
- **I-1. APP0 구역 내용은 그대로 남음:** L7은 APP1~15·COM을 빼지만 APP0(JFIF)의 내용은 검사하지 않아요. API를 직접 부르면 APP0에 아무 글자나 넣어 저장할 수 있어요(재현: `GPSLatitude=…`·`<script>` 글자가 남음). 기기가 자동으로 넣는 위치 정보(EXIF)는 APP1이라 지워지고, `image/jpeg`+`nosniff`로 내보내서 실행되지 않아요. 남는 것은 올린 사람이 일부러 넣은 글자뿐이라 고치지 않아도 돼요. 꼭 막으려면 APP0도 표준 JFIF 16바이트만 남겨요.
- **I-2. 프로필 저장 트랜잭션 안의 청소:** `hitLimit`이 새 구간을 시작할 때 2시간 지난 행을 `delete`하는데, 프로필 저장에서는 이 일이 트랜잭션 안에서 일어나요(`server/routes/me.ts` → `server/rateLimit.ts`). 두 사람이 동시에 새 구간을 시작하면 지울 행을 두고 드물게 교착이 생겨 한쪽이 500을 받을 수 있어요(이론상, 재현 안 함). 청소를 트랜잭션 밖(`pool`)에서 하면 없어져요.
- **I-3. 429 응답도 DB 쓰기 1번:** 비로그인 제한은 요청마다 `app_rate`에 upsert해요. 막힌 요청도 쓰기 한 번은 들어가요. 무거운 읽기 4개보다는 훨씬 가벼워서 괜찮지만, 큰 공격은 결국 Vercel 방화벽이 막아야 해요.

### R4. 수정 워커 판단에 대한 의견

1. **"M3는 IP를 못 읽으면 세지 않음" — 동의해요.** 모두를 한 통에 넣으면 한 사람이 비로그인 전체를 막을 수 있어요. Vercel 문서는 `X-Forwarded-For`를 TCP 연결의 IP로 채우고 들어온 값은 덮어써서 위조를 막는다고 해요([Vercel Request headers](https://vercel.com/docs/headers/request-headers)). 그래서 기본 배치에서는 IP를 못 읽는 일이 거의 없고, 머리글을 바꿔 보내는 우회(값 두 개·바꿔 보내기)도 통하지 않아요. 운영 조건에서 `getIP`는 값이 하나면 그 IP, 값이 둘·없음·이상한 글자면 `null`이었어요. 다만 앞에 Cloudflare 같은 프록시를 두면 이 머리글이 프록시 IP가 돼서 비로그인 전체가 한 통을 쓰게 돼요([Vercel: 프록시 앞단](https://vercel.com/kb/guide/can-i-use-a-proxy-on-top-of-my-vercel-deployment)). 그러면 이 판단을 다시 봐야 해요. `null`일 때 경고 로그를 한 줄 남기면 운영 중에 알아챌 수 있어요.
2. **"이름에서는 ZWJ 금지, 제목·댓글에서는 허용" — 동의해요.** 이름은 신원이라 막고, 제목·댓글은 이모지(👩‍💻)를 위해 열어 두는 것이 맞아요. ZWJ를 남겨서 생기는 위험은 찾지 못했어요. 다만 두 규칙 모두 Cf가 아닌 보이지 않는 글자를 놓쳐요(R-2).
3. **"내려간 관리자 화면에 삭제 버튼이 남고 403 토스트" — 괜찮아요.** 서버가 막으니 보안 문제는 아니에요. 코드상 버튼 조건은 `canEdit`(관리자 모드 글이면 `me.isAdmin`)이나 `state === 'admin'`이라, 다음 `bootstrap`(1분 안 또는 창이 다시 보일 때) 뒤에는 버튼이 사라져요. 남는 것은 내려가기 전에 열어 둔 탭뿐이에요. 그 탭에서 누르면 `src/pages/Post.tsx:79`가 결과를 기다리지 않고 "삭제했어요"를 띄우고 게시판으로 가요. 그 뒤 403이 오면 글이 되돌아오고 "권한이 없어서 하지 못했어요"로 바뀌어요. 드문 경우라 그대로 둬도 되고, 고친다면 403 때 `bootstrap`을 다시 받게 하면 돼요.
4. **"예약어 이름 저장 때 토스트가 두 개 뜰 수 있음" — 문제없어요.** 코드상 예약어 이름은 화면 검사(`ProfileForm.tsx:114`)에서 멈춰 서버로 가지 않아요. 토스트 "빠진 항목이 있어요. 표시된 곳을 확인해 주세요" 하나와 칸 아래 빨간 문구 "이 이름은 쓸 수 없어요."가 나와요. 토스트는 한 칸이라(`src/components/Ui.tsx:43`) 두 개가 겹쳐 뜨지 않아요. 다만 토스트 문구의 "빠진 항목"이 예약어 상황과 맞지 않아요. 바꾸면 좋지만 급하지 않아요.

### R5. 검증 명령과 결과

| 명령 | 결과 |
|---|---|
| `pnpm test` (HEAD `8abc1e9`) | 13개 파일, 279개 통과, exit 0 |
| 재검증 임시 테스트 `re.test.ts` 13개 | 12개가 위 판정대로 통과. 실패 1개는 "값 둘인 X-Forwarded-For"인데, 테스트 환경에서는 Better Auth가 127.0.0.1로 대신 읽어서 생긴 차이예요. 운영 조건은 아래 줄로 따로 확인했어요 |
| `NODE_ENV=production node -e "getIP(...)"` | 값 하나 → 그 IP, 값 둘·없음·이상한 글자·`x-real-ip`만 → `null` |
| 처음 검토 때의 재현 테스트 다시 실행 | 취약한 동작을 기대값으로 적은 테스트 5개(M2·L1·L3·L4·L6)가 이제 실패해요. 그 구멍이 막혔다는 뜻이에요. L5(관리자 0명 보임)·L7(GPS·주석 없음)은 로그로 막힌 것을 확인했어요. R1(이모지 제목)은 원래부터 반증된 가설이에요 |
| `vite build` 데모·실제(가짜 분석 ID) → 임시 폴더 | 둘 다 exit 0. 인라인 스크립트·`eval` 없음, 바깥 주소는 위 R2 |
| ego 브라우저 + 127.0.0.1:4175 임시 서버 | 위 R2. 끝난 뒤 작업 공간을 닫고 서버를 PID로 껐어요(4174는 다른 사람이 쓰고 있어 건드리지 않음) |

남은 결정: M1(누구나 수강생 가입)은 사용자 결정을 기다리고 있어요. P1은 Vercel 문서상 해결된 것으로 보지만, 공개 직후 두 네트워크로 로그인 시작을 해서 서로 영향이 없는지 한 번 보면 확실해져요.

---

아래는 처음 검토(03:30) 내용 그대로예요.

작성: 2026-12-19(토) 03:30 KST · 검토 방식: 코드 읽기 + 임시 테스트로 공격 요청 재현(읽기 전용, 코드는 고치지 않았어요)
기준: 서버·설정·DB는 커밋 `81b6ce2`, 화면 이용 통계는 검토 중에 들어온 `878502c`를 기준으로 봤어요. `878502c`는 화면 파일 24개만 바꿨고 `server/`, `api/`, `migrations/`, `vercel.json`, `lib/richtext.ts`는 그대로예요(`git diff --stat 81b6ce2 HEAD`로 확인). 마지막 재현과 서버 테스트는 `878502c`에서 다시 돌렸어요.
대상: `prototype/`의 `server/`, `api/`, `migrations/`, `scripts/`, `src/live/`, `vite.config.ts`, `vercel.json`, `index.html`, `.env.example`, HTML을 그리는 화면 코드(`Post.tsx`의 `dangerouslySetInnerHTML`, `lib/richtext.ts`, `RichEditor.tsx`, `Linkify`), `src/lib/analytics.ts`
설계 근거: [LIVE-PLAN.md](LIVE-PLAN.md) 2.3~2.6절(2.6절 변경 상자 1~10번 우선), 4절, 6절, 7절과 [SPEC.md](SPEC.md) 2.2절 권한 표

---

## 0. 결론

**Critical 0건, High 0건이에요.** 권한, 관리자 모드, 승인 대기, CSRF, XSS, SQL 인젝션, 이메일 노출, 사진 IDOR 같은 핵심 방어는 설계대로 작동해요. 아래 발견은 모두 공개 전에 고치면 좋거나, 운영하면서 지켜보면 되는 수준이에요.

파급: 그대로 공개하면 아래 두 가지가 생길 수 있어요.
- **월요일 09:00 공개 때 같은 교실 와이파이(공인 IP 하나)에서 여러 명이 동시에 [Google로 계속하기]를 누르면 10초에 3명만 넘어가요(M2).** 나머지는 "짧은 시간에 너무 많이 보냈어요"를 보고 다시 눌러야 해요. 공개 첫인상이 나빠질 수 있어요.
- **주소를 아는 사람은 구글 계정 하나로 수강생 가입을 마치고 수강생 카드 전체(성별·거주 지역·직무)를 볼 수 있어요(M1).** PRD 12절 10번에서 고른 "승인 없음" 결정의 결과라 버그는 아니에요. 다만 운영자가 이 위험을 알고 있어야 해요.

권고: 공개 전에 M2(로그인 시작 횟수 규칙 한 줄)와 M3(Vercel 방화벽 규칙)를 처리하고, M1은 "새 가입자 알림 + 정지" 운영 절차로 받아들일지 정해 주세요.

| 심각도 | 개수 | 항목 |
|---|---|---|
| Critical | 0 | — |
| High | 0 | — |
| Medium | 3 | M1(설계 수용 위험), M2, M3 |
| Low | 7 | L1~L7 |
| 참고 | 8 | I1~I8 |
| 가능성(확인 필요) | 4 | P1~P4 |

---

## 1. 요약 표

| ID | 심각도 | 악용 가능성 | 한 줄 요약 | 위치 | 재현 |
|---|---|---|---|---|---|
| M1 | Medium (설계 수용 위험) | 쉬움: 주소 + 구글 계정 | 누구나 수강생으로 가입해 수강생 카드 전체(성별·거주 지역·직무)를 볼 수 있음 | `server/routes/me.ts:125-127`, `server/load/members.ts:196-198` | 코드 + 기존 테스트 |
| M2 | Medium | 높음: 교실 동시 접속이면 저절로 생김 | 로그인 시작이 같은 IP 기준 10초에 3번이라 공개 당일 교실에서 429가 쏟아짐 | `server/auth.ts:43`, Better Auth 기본 규칙 | 재현함(`200,200,200,429,429,429`) |
| M3 | Medium | 쉬움 | 로그인 없이 부를 수 있는 `GET /api/bootstrap`·`/api/news/:id`에 IP별 제한이 없고, Vercel 방화벽 규칙은 아직 확인 전 | `server/routes/bootstrap.ts:12`, LIVE-PLAN 4.6절 | 코드 |
| L1 | Low | 쉬움 | 가입 동의 전 계정도 회원 이름·글 본문·댓글 전부를 받음 | `server/app.ts:44`, `server/load/board.ts:75,94`, `server/load/members.ts:200` | 재현함 |
| L2 | Low | 낮음(XSS가 먼저 있어야 함) | CSP에 `script-src`·`object-src`·`base-uri`가 없어 방어층이 한 겹 비어 있음 | `vercel.json:15` | 코드 |
| L3 | Low | 쉬움 | 프로필 저장 1시간 20번 제한(LIVE-PLAN 4.6)이 없고, 좋아요·스크랩·수정·알림 읽음도 제한 없음 | `server/routes/me.ts:240`, `server/routes/reactions.ts:19,50` | 재현함(25번째도 200) |
| L4 | Low | 쉬움 | 이름을 "관리자"로 짓거나 글자 방향 제어 문자(U+202E)를 넣어 사칭할 수 있음 | `server/routes/me.ts:56-59` | 재현함 |
| L5 | Low | 보통 | `users[].isAdmin`으로 관리자 명단이 보여서, 관리자가 1명이면 관리자 모드 글을 누가 썼는지 알 수 있음 | `server/load/members.ts:152,200` | 재현함 |
| L6 | Low | 낮음 | 관리자에서 내려간 사람도 예전에 관리자 모드로 쓴 공지·댓글을 지울 수 있음(수정은 막힘) | `server/routes/posts.ts:159-160`, `server/routes/comments.ts:129-130` | 글은 재현함(수정 403, 삭제 204), 댓글은 같은 코드 |
| L7 | Low | 낮음(API 직접 호출) | 사진의 EXIF(APP1)·주석(COM) 바이트를 그대로 저장해 모두에게 내보냄 | `server/photo.ts:122` | 재현함 |

---

## 2. 발견 상세

### M1. 누구나 수강생으로 가입해 수강생 카드 전체를 볼 수 있어요 (설계 수용 위험)

- **심각도 × 악용 가능성:** Medium × 쉬움(사이트 주소 + 아무 구글 계정)
- **위치:** `server/routes/me.ts:125-127`(수강생을 고르면 바로 `approved`), `server/load/members.ts:196-198`(등록 회원에게 수강생 항목 전체)
- **무엇이 문제인가:** 강사·매니저 승인은 "강사·매니저 표시"만 지켜요. 가입 동의 화면에서 **수강생**을 고르면 승인 없이 바로 등록 회원이 되고, 프로필만 저장하면 `bootstrap`의 `users`로 모든 수강생의 이름·사진·성별·시도/시군구·이전·희망 직무와 도메인을 받아요. PRD 12절 10번 (가) "승인 없음 + 주소는 단체방에만 + 관리자가 정지·삭제"를 따른 결과라 코드 버그는 아니에요.
- **재현:** 기존 테스트 `tests/server/admin.test.ts`의 "[거절]하면 … 수강생은 바로" 항목과 `server/routes/me.ts`의 `CHOOSE_TYPE_SET`이 그대로 보여 줘요. 외부 구글 계정으로 로그인 → `POST /api/me/consent {"termsVersion":"…","type":"STUDENT"}` → `PUT /api/me/profile`(사진·수강생 항목) → `GET /api/bootstrap`의 `db.users`.
- **고치는 방법(고를 것):**
  1. (가장 작음) 지금 결정을 유지하고 **운영으로 막기**: 관리자 화면 첫 화면에 "최근 7일 새 가입자" 목록(이름·사진·가입 시각)을 보여 주고, 모르는 사람이면 바로 정지. 서버 변경 없이 `bootstrap`(ADMIN 보기)의 `joinedAt`으로 계산할 수 있어요.
  2. (중간) 수강생도 승인 대기로 시작하게 하기: `CHOOSE_TYPE_SET`의 `case when $2 = 'STUDENT' then 'approved'`를 없애고 `member_student_approved` 제약을 고쳐요. 기획 변경이라 사용자 결정이 필요해요.
  3. (중간) PRD 12절 10번 (나) 초대 코드를 가입 동의 화면에 더하기(PRD가 "외부인 가입이 생기면 그때"로 남겨 둔 안).

### M2. 로그인 시작이 같은 IP 기준 10초에 3번이에요 (공개 당일 위험)

- **심각도 × 악용 가능성:** Medium(가용성) × 높음(공격자가 없어도 교실에서 저절로 생겨요)
- **위치:** `server/auth.ts:43`(`rateLimit: { enabled: true, storage: 'database' }`), Better Auth 1.7.30 `api/rate-limiter`의 기본 특별 규칙(`/sign-in*`은 10초 3번)
- **무엇이 문제인가:** Better Auth는 `x-forwarded-for` IP와 경로를 묶어 횟수를 세요. 같은 교실 와이파이처럼 공인 IP 하나를 함께 쓰는 수강생 20명이 09:00에 동시에 [Google로 계속하기]를 누르면, 10초마다 3명만 구글로 넘어가고 나머지는 429 `too_many`("짧은 시간에 너무 많이 보냈어요")를 받아요. 다시 누르면 결국 들어가지만 첫인상이 나빠져요.
- **재현:** 같은 `X-Forwarded-For: 203.0.113.7`로 `POST /api/auth/sign-in/social`을 6번 연달아 보냄 → 상태 코드 `200, 200, 200, 429, 429, 429`(임시 테스트 `sec-rate.test.ts`, 5절).
- **고치는 방법:** `authOptions`의 `rateLimit`에 `customRules: { '/sign-in/social': { window: 60, max: 60 } }`처럼 로그인 시작만 넉넉하게 풀어요. 로그인 시작 자체는 구글로 보내는 주소를 만들 뿐이라 넉넉해도 위험이 작아요(무차별 대입할 비밀번호가 없어요). 바꾼 뒤 같은 IP 20번이 통과하는지 테스트를 더해요. 아래 P1(IP를 못 읽는 경우)도 함께 확인해 주세요.

### M3. 로그인 없이 부르는 주소에 IP별 제한이 없어요

- **심각도 × 악용 가능성:** Medium(가용성·비용) × 쉬움
- **위치:** `server/routes/bootstrap.ts:12`(`GET /api/bootstrap`), `server/routes/feeds.ts:25`(`GET /api/news/:id`), LIVE-PLAN 4.6절 "`/api` 전체 IP마다 1분 300번 — Vercel 방화벽 규칙(Hobby 요금제에서 되는지 **확인 필요**)"
- **무엇이 문제인가:** `bootstrap`은 비로그인 요청마다 글·댓글·좋아요·소식 표를 모두 읽어요. 앱 안에는 IP별 제한이 없고, 계획서가 기대는 Vercel 방화벽 규칙은 아직 만들지 않았어요. 누군가 반복 호출하면 Neon 무료 사용량(계산 시간)과 Vercel 함수 호출이 빠르게 소모돼 서비스가 멈출 수 있어요.
- **재현:** 코드로 확인(서버 함수에 제한 코드가 없음). 실제 부하 시험은 하지 않았어요.
- **고치는 방법:** 공개 전에 Vercel 프로젝트 `aha-sesac`의 Firewall에서 `/api/*` IP당 1분 300번 규칙을 만들고(계정 작업, 코디네이터 담당), Hobby에서 안 되면 앱 안에서 IP별 간단한 제한(예: Better Auth와 같은 `rateLimit` 표를 쓰는 미들웨어)을 비로그인 `GET /api/bootstrap`에만 걸어요.

### L1. 가입 동의 전 계정도 회원 이름·글 본문·댓글을 받아요

- **심각도 × 악용 가능성:** Low × 쉬움
- **위치:** `server/app.ts:44`(`BEFORE_CONSENT`에 `GET /api/bootstrap`), `server/load/board.ts:75`(`seer !== null`이면 본문), `server/load/board.ts:94`(댓글 전체), `server/load/members.ts:200`(미등록·동의 전에게 이름)
- **무엇이 문제인가:** 2.6절 변경 상자 10번 ①은 "동의 전에는 가입 동의 화면으로" 보내지만, 서버는 동의 전 계정을 "로그인·미등록"으로 보고 글 본문·모든 댓글·등록 회원 이름을 내려줘요. 약관·개인정보 동의 전인 사람에게 다른 회원의 이름과 글이 가요. 동의 버튼 하나만 누르면 어차피 보이므로 위험은 작아요.
- **재현:** 가상 작성자가 글·댓글을 쓴 뒤, 새 구글 계정(동의 전)으로 `GET /api/bootstrap` → `me.consentedAt: null`인데 `posts[0].body`에 본문, `comments[0].body`에 댓글, `users`에 `{"name":"가상작성자"}`가 있음(`sec.test.ts` R4).
- **고치는 방법:** `loadBoard`·`loadUsers`에서 `seer && !seer.consented`면 비로그인(`null`)과 같게 다뤄요. `seer`를 넘기기 전에 `const visible = seer?.consented ? seer : null`처럼 한 곳에서 바꾸면 돼요(`routes/bootstrap.ts`). 화면은 동의 전이면 어차피 가입 동의 화면만 보여 줘서 바뀌는 것이 없어요.

### L2. CSP 방어층이 한 겹 비어 있어요

- **심각도 × 악용 가능성:** Low × 낮음(XSS가 먼저 있어야 해요. 지금은 XSS 경로를 찾지 못했어요)
- **위치:** `vercel.json:15` — `Content-Security-Policy: frame-ancestors 'none'; img-src 'self' data: blob:`
- **무엇이 문제인가:** `script-src`·`object-src`·`base-uri`·`form-action`이 없어서, 혹시 정리 규칙을 뚫는 XSS가 생기면 바깥 스크립트를 그대로 불러올 수 있어요. 또 `img-src`가 GA4 도메인을 막아 이미지 비컨으로 보내는 GA4 요청이 빠질 수 있어요(LIVE-PLAN 6절이 "확인 필요"로 남긴 것).
- **고치는 방법:** 먼저 `Content-Security-Policy-Report-Only`로 아래 값을 올려 ego 브라우저 콘솔에서 막히는 것이 없는지 본 뒤 바꿔요.
  `default-src 'self'; script-src 'self' https://www.googletagmanager.com; connect-src 'self' https://*.google-analytics.com https://*.analytics.google.com https://*.googletagmanager.com https://*.amplitude.com; img-src 'self' data: blob: https://*.google-analytics.com https://*.googletagmanager.com; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'`
  (Amplitude 수집 주소는 설치한 SDK 설정으로 다시 확인해요. TipTap이 인라인 스타일을 쓰면 `style-src`의 `'unsafe-inline'`이 필요해요.)

### L3. 쓰기 횟수 제한이 일부 빠졌어요

- **심각도 × 악용 가능성:** Low × 쉬움(등록 회원이어야 해요)
- **위치:** `server/routes/me.ts:240`(`PUT /api/me/profile`), `server/routes/reactions.ts:19,50`(좋아요·스크랩), `server/routes/posts.ts`의 `PUT /posts/:id`, `server/routes/comments.ts`의 `PUT /comments/:id`, `server/routes/notifications.ts`
- **무엇이 문제인가:** LIVE-PLAN 4.6절의 "프로필 저장 한 사람 1시간 20번"이 구현되지 않았어요. 프로필 저장은 사진(최대 200KB)을 매번 덮어써서 반복하면 DB 쓰기 부담이 커요. 글(20/시간)·댓글(60/시간)은 구현돼 있어요.
- **재현:** 강사 계정으로 `PUT /api/me/profile`을 25번 연달아 보냄 → 25번째도 200(`sec.test.ts` R2).
- **고치는 방법:** `saveProfile` 트랜잭션 안에서 `profile.updated_at`과 별도 기록(예: 최근 1시간 저장 횟수를 세는 작은 표, 또는 `member`에 `profile_saves`·`profile_window_at` 칸 추가 — 표·칼럼 더하기 원칙)으로 20번을 넘으면 429 `too_many`. 좋아요·스크랩은 멱등이라 급하지 않아요.

### L4. 이름으로 관리자를 사칭할 수 있어요

- **심각도 × 악용 가능성:** Low × 쉬움
- **위치:** `server/routes/me.ts:56-59`(이름은 1~20자·줄바꿈 금지만 검사)
- **무엇이 문제인가:** 일반 회원(강사·매니저·수강생 모두)이 이름을 "관리자"로 저장할 수 있어요. 관리자 모드 글은 굵은 "관리자" + 관리자 아바타로 보이고 사칭 글은 사진·카드가 있어서 구분은 되지만, 처음 보는 수강생은 헷갈릴 수 있어요. 글자 방향을 뒤집는 제어 문자(U+202E)나 폭이 없는 글자도 이름·제목·댓글에 들어가요.
- **재현:** `PUT /api/me/profile {"name":"관리자"}` → 200, `{"name":"\u202e자리관"}` → 200(`sec.test.ts` R3).
- **고치는 방법:** 이름 검사에 예약어(`관리자`, `운영자`, `탈퇴한 수강생`, `알 수 없는 회원`, 공백·대소문자 정규화 후 비교)와 제어·서식 문자(`\p{Cc}`, `\p{Cf}`) 금지를 더해요. 같은 `\p{Cf}` 금지를 글 제목에도 걸면 좋아요.

### L5. 관리자 명단이 보여서 관리자 모드 글의 작성자를 알 수 있어요

- **심각도 × 악용 가능성:** Low × 보통
- **위치:** `server/load/members.ts:152`(`cardOf`의 `isAdmin`), `:200`(미등록에게도 `isAdmin`)
- **무엇이 문제인가:** 관리자 모드 글·댓글의 `authorId`는 설계대로 가려져요(재현함). 하지만 모든 로그인 회원이 `users[].isAdmin`으로 관리자가 누구인지 알 수 있어서, 관리자가 1명(처음 관리자는 수강생 본인)이면 "관리자" 공지를 누가 썼는지 바로 알아요. PRD 12절 14번은 운영진 배지를 두지 않기로 했고, 화면이 **남의** `isAdmin`을 읽는 곳은 관리자 화면 회원 관리(`src/pages/Admin.tsx:309-315`, ADMIN만 받는 응답)와 데이터 변환(`src/live/adapter.ts:35`)뿐이에요(grep으로 확인).
- **재현:** ADMIN 2명 중 1명이 관리자 모드로 공지·댓글을 씀 → 다른 ADMIN·일반 회원·비로그인 모두 `authorId: null`, 그러나 일반 회원의 `users`에서 `isAdmin: true` 2명이 보임(`sec.test.ts` R5).
- **고치는 방법:** ADMIN이 아닌 사람이 받는 `users`의 `isAdmin`은 본인 것만 채우고 남에게는 `false`로 보내요(`server/load/members.ts`의 `cardOf`·200줄). 위 두 곳은 ADMIN 응답이라 영향이 없어요. 처음부터 관리자를 2명 이상 두는 운영도 도움이 돼요.

### L6. 관리자에서 내려간 사람도 예전 관리자 모드 글·댓글을 지울 수 있어요

- **심각도 × 악용 가능성:** Low × 낮음
- **위치:** `server/routes/posts.ts:159-160`, `server/routes/comments.ts:129-130`(`isAuthor`면 역할과 상관없이 삭제)
- **무엇이 문제인가:** LIVE-PLAN 2.5절 표는 관리자 모드 글의 수정·삭제를 "쓴 ADMIN + 다른 ADMIN"으로 정했어요. 수정은 지금 역할로 막히지만, 삭제는 `author_id`만 보므로 MEMBER로 내려간 사람도 자기가 관리자로 썼던 공지를 지울 수 있어요. 댓글 삭제도 같은 모양의 코드예요.
- **재현:** ADMIN A가 관리자 모드 공지를 씀 → ADMIN B가 A를 MEMBER로 내림 → A의 수정 403, 삭제 204(`sec.test.ts` R6). 댓글은 재현하지 않고 코드로 확인했어요.
- **고치는 방법:** 삭제 검사에서 `as_admin`이면 `viewer.role === 'ADMIN'`만 허용해요. 글은 `select author_id, as_admin, …`로 `as_admin`을 함께 읽고 `const allowed = post.as_admin ? viewer.role === 'ADMIN' : isAuthor || viewer.role === 'ADMIN'`, 댓글도 같아요.

### L7. 사진의 EXIF·주석 바이트를 그대로 저장해요

- **심각도 × 악용 가능성:** Low × 낮음(화면을 거치지 않고 API를 직접 불러야 해요)
- **위치:** `server/photo.ts:122`(`isPlain`이 APP0~15·COM 구역을 받음), `readPhoto`는 바이트를 다시 만들지 않고 그대로 저장
- **무엇이 문제인가:** 화면(`lib/photo.ts`)은 canvas로 다시 그려 JPEG를 만들어서 EXIF가 지워져요. 하지만 API를 직접 부르면 위치(GPS) 같은 EXIF나 임의의 글자를 주석 구역에 넣은 "구조만 맞는" JPEG가 그대로 저장되고 모든 회원에게 나가요. `image/jpeg` + `nosniff`로 내보내서 HTML로 실행되지는 않아요(확인함).
- **재현:** SOI·COM(`<script>…`)·APP1(`Exif…GPSLatitude…`)·SOF0(256×256)·SOS·EOI로 만든 바이트를 `readPhoto`에 넣음 → 받아들이고 저장 바이트에 두 문자열이 그대로 있음(`sec-photo.test.ts`).
- **고치는 방법:** 저장 전에 JPEG의 APP1~APP15·COM 구역을 빼고 다시 이어 붙여요(APP0 JFIF만 남김). 이미 구역을 하나씩 읽고 있어서 몇 줄이면 돼요. WebP는 지금도 EXIF·XMP 표시를 받지 않아요.

---

## 3. 참고와 가능성

### 참고(I, 고치지 않아도 되지만 알아 두면 좋은 것)

| ID | 내용 | 위치 |
|---|---|---|
| I1 | Better Auth 로그가 경고·오류의 글을 버리고 종류만 남겨서, M2·P1의 "클라이언트 IP를 정할 수 없어요" 경고가 `auth warn unknown`으로만 보여요. 공개 직후 Vercel 로그에서 이 줄이 보이면 P1을 의심하세요 | `server/auth.ts:81-84` |
| I2 | ADMIN 응답(`bootstrap`의 `users`, `/api/admin/approvals`, `PUT /api/admin/users/:id`)에 회원의 **구글 계정 이름**(`googleName`)이 들어가요. LIVE-PLAN 4.3절 ADMIN 칸 목록에는 없지만 이메일은 아니고 승인 때 누구인지 알아보는 데 도움이 돼요. 처리방침에 "구글 이름을 관리자가 볼 수 있음"이 들어가 있는지 확인 | `server/load/members.ts:167`, `server/routes/admin.ts:209` |
| I3 | 지운 글·댓글도 `authorId`는 남아요(제목·본문은 지움). 누가 지웠는지 정도만 알 수 있어요 | `server/load/board.ts:71,97` |
| I4 | 약관 버전(`termsVersion`)을 화면이 보낸 값 그대로 저장해요(1~20자만 검사). 동의 기록의 증거력을 높이려면 서버가 현재 버전 상수와 같은지 확인 | `server/routes/me.ts:118` |
| I5 | 화면 정리(DOMPurify)는 `mailto:` 링크를 허용하지만 서버는 지워요. 화면에서 넣은 메일 링크가 저장 뒤 사라지는 불일치(보안 문제 아님, LIVE-PLAN 6절 "화면의 mailto 허용은 빼요" 미반영) | `src/lib/richtext.ts:11` |
| I6 | 데모 빌드 결과물에 분석 코드가 쓰이지 않는 코드로 남아요. 켜기 값이 상수 `false`(`fe=!1`)라 gtag.js·Amplitude를 부르지 않는 것은 확인했어요 | 빌드 결과 `assets/index-*.js` |
| I7 | Better Auth가 세션 표에 로그인한 IP와 브라우저 정보(User-Agent)를 30일 저장해요. 처리방침의 수집 항목에 들어가 있는지 확인 | Better Auth `internal-adapter`, `server/routes/auth.ts:12` |
| I8 | 프로필 사진은 `private, max-age=604800`(7일)이라 공용 PC에서 로그아웃해도 브라우저 캐시에 남아요(설계 7절대로) | `server/http.ts:53` |

### 가능성(P, 근거는 있으나 실제 배포에서 확인해야 하는 것)

| ID | 내용 | 확인 방법 |
|---|---|---|
| P1 | Better Auth는 `x-forwarded-for`가 **값 하나**일 때만 IP로 믿어요(1.7.30 `getIPFromHeader`). Vercel이 이 머리글을 클라이언트 IP 하나로 덮어쓴다는 가정이에요. 만약 여러 값이 오면 IP를 못 읽어 **모든 사람이 한 통**을 함께 써서 로그인 시작이 전 세계 10초 3번이 돼요(M2보다 훨씬 심함) | 공개 전 실제 배포에서 서로 다른 두 네트워크(와이파이·휴대폰 데이터)로 각각 4번 로그인 시작 → 한쪽이 429여도 다른 쪽은 200인지. 문제가 있으면 `advanced.ipAddress.ipAddressHeaders: ['x-real-ip', 'x-vercel-forwarded-for']` 같은 설정 검토 |
| P2 | GA4가 자동으로 붙이는 `page_location`에 해시(`#/members?focus=<회원ID>`)가 들어가는지. 들어가도 내부 회원 ID와 코드 값뿐이라 이름·이메일은 아니에요(화면 주소의 쿼리 키는 `as·c·category·error·focus·next·page`뿐, 자유 입력 없음) | 실제 배포에서 GA4 DebugView로 `page_location` 값 확인 |
| P3 | 계획대로 `aha-sesac`의 미리보기(Preview) 환경에 실제 값을 넣지 않아야 해요. 넣으면 아무 브랜치의 미리보기가 운영 DB에 붙어요(마이그레이션은 production만 돌지만 앱은 붙음) | Vercel 환경 변수 화면에서 Production에만 체크됐는지 |
| P4 | 처음 관리자를 SQL로 지정하기 전까지 관리자가 0명이라 신고·정지를 못 해요 | LIVE-PLAN 10절 순서대로 공개 전에 지정 |

---

## 4. 확인함 목록 (문제 없음)

### A01 접근 통제
- 모든 조회·저장의 사용자 ID는 세션에서만 와요. 요청 본문의 작성자 ID는 버려요(기존 테스트 "요청 본문의 작성자는 받지 않고").
- 남의 글·댓글 수정 403, 삭제는 본인 + ADMIN, ADMIN도 남의 일반 글은 수정 못 함(기존 테스트).
- 관리자 모드 위조: 일반 회원의 `asAdmin:true` 글 403, `notice` 403, 남의 공지 `PUT`(`pinned`) 403, `PATCH /pin` 403(재현 R5). 공지↔일반 카테고리 바꾸기 400, 수정으로 `as_admin` 안 바뀜(기존 테스트). DB 제약 `post_notice_is_admin`·`post_pinned_is_notice`도 있어요.
- 관리자 주소 `/api/admin/*`: 비로그인·미등록·일반·승인 대기 모두 404(기존 테스트 + 재현 R7).
- 회원 구분 자기 변경: 동의 두 번째 409, `/api/me/type`은 거절 상태만(대기 409), 프로필 저장의 다른 `type` 409 `type_locked`(재현 R7).
- 승인 대기·거절: 쓰기 403 `needs_approval`, 채용 목록·상세 막힘, 다른 회원의 `users`·사진에서 빠짐, 자기 사진만 볼 수 있음(코드 + 기존 테스트 + 재현 R10).
- 관리자 0명 방지: 본인 내리기 409, 마지막 관리자 내리기 409, 두 관리자가 동시에 서로 내리기도 행 잠금으로 막힘, ADMIN 정지 불가(기존 테스트).
- 정지: 세션 삭제 + 403 `suspended`, 다시 로그인 거절, 쿠키 캐시를 켜지 않아 바로 먹힘(기존 테스트).
- 사진 IDOR: 미등록·승인 대기는 남의 사진 403, 정지된 회원 사진은 일반 회원에게 404(재현 R10).
- 스크랩·알림 읽음·좋아요는 세션의 사람 것만 읽고 써요. 다른 글의 댓글을 부모로 줄 수 없어요(기존 테스트).
- 화면 쪽 돌아갈 주소(`next`)는 `/`로 시작하고 `//`가 아닌 해시 경로만 받아요. 이동은 모두 `location.hash`라 바깥 주소로 가지 않아요(`src/live/next.ts`, `src/lib/router.ts`).

### A02 세션·암호
- 세션 쿠키 HttpOnly·Secure·SameSite=Lax·30일(기존 테스트), 하루 한 번 연장, 다른 사이트에서 온 조회로는 연장 안 함(`disableRefresh`).
- 구글 토큰(access·refresh·id)과 구글 사진 주소는 저장하지 않아요(기존 테스트). `BETTER_AUTH_SECRET`은 32자 이상만 받아요.
- HSTS는 Vercel이 기본으로 붙여요(`max-age=63072000; includeSubDomains; preload`, 지금 데모 배포 응답에서 확인).

### A03 인젝션
- **SQL:** 모든 값은 `$1` 자리표로 넘겨요. 문자열에 끼워 넣는 것은 코드 안의 상수(`table`·`set`·`KEEP_PER_USER`·열 목록)뿐이에요(전수 검색). 따옴표·주석을 넣은 주소·본문은 값으로만 처리됐어요(재현 R11).
- **XSS(게시글 본문):** 서버 `sanitize-html`과 화면 DOMPurify 두 겹 모두, 공격 문자열 21개(`javascript:` 변형·엔티티·탭, `data:`, `vbscript:`, `//` 주소, `on*` 속성, `img`·`svg`·`iframe srcdoc`·`math`/`style` mXSS, `noscript` 탈출, `template`, `base`, `meta refresh`, `style` 속성)를 막았어요(`sec-xss.test.ts`). 링크에는 서버가 `target="_blank" rel="noopener noreferrer nofollow"`를 직접 붙여요.
- **XSS(그 밖):** 댓글·이름·상태 메시지·채용/소식 원문은 React 글자로만 그려요. 브라우저 탭 제목도 고정 문구예요. `Linkify`는 `http(s)://`만 링크로 만들어요. `dangerouslySetInnerHTML`은 게시글 본문(`Post.tsx:94`)과 정적 아이콘(`Icon.tsx:46`, 코드 안 상수) 두 곳뿐이에요. 예전 일반 텍스트 글 경로도 따옴표로 속성을 깨지 못해요(재현). 편집기는 링크 주소를 http(s)·mailto로 제한하고 붙여 넣은 HTML을 정리해요.
- 채용·소식 링크는 관리자 입력에서 `^https?://` + URL 해석으로 검사하고 DB 제약도 같아요.

### A04·A05 설계와 설정
- 글 1시간 20개, 댓글 60개 제한과 10초 안 중복 제출 방지(기존 테스트).
- 모든 `/api` 응답 `no-store`(사진만 예외), `X-Content-Type-Options: nosniff`, `frame-ancestors 'none'`, `X-Robots-Tag: noindex`, `robots.txt` 수집 거부, `index.html` noindex.
- 본문 크기 64KB·128KB·256KB(413). 예상하지 못한 오류는 500 + 일반 문구, 내부 정보 없음(기존 테스트). zod 오류는 `field` 이름만 돌려줘요.
- CORS 머리글을 붙이는 코드가 없어(`server/`·`api/` 검색 0건) 다른 사이트가 응답을 읽을 수 없어요. Better Auth 주소는 세 개만 열고 나머지 `/api/auth/*`는 404(기존 테스트).

### A06 의존성
- `pnpm audit`(운영·개발 모두): 알려진 취약점 0건.

### A07 인증
- 구글 하나만, 구글이 확인한 이메일만, 계정 연결 끔, ID 토큰 로그인 끔.
- OAuth `state`는 서명 쿠키에 묶여 로그인 CSRF가 막혀요(Better Auth `state.mjs`). 콜백 주소·실패 주소는 서버가 고정하고, 주소창에 남기는 오류 코드는 아는 네 가지뿐이라 열린 리디렉션이 없어요.

### A08 무결성과 빌드
- 데모 빌드 결과물에 서버 코드·`better-auth`·`pg`·`/api/bootstrap`·`X-User-Id`가 없어요. 실제 빌드에도 서버 코드·비밀 이름이 없어요(두 모드를 임시 폴더에 빌드해 검색).
- 서버 함수 입구(`api/index.ts`)는 데모면 설정을 읽지 않고 모든 `/api`에 404, 가짜 구글·로컬 DB 코드는 불러오지 않아요.
- 배포 때 마이그레이션은 `VERCEL_ENV=production` + `live`일 때만 돌아요.

### A09 로그
- 서버 로그에는 메서드·주소 패턴·상태 코드·오류 종류만 남아요. 이메일·이름·본문·쿠키·DB 오류 글은 남지 않아요(`server/http.ts:40`, `server/db.ts:8`, `server/auth.ts:52,83`).
- 로컬 전용 `scripts/setRole.ts:28`은 개발자가 넣은 이메일을 자기 터미널에 다시 보여 줘요. 로컬 DB에만 붙는 도구라 운영 로그와는 상관없어요.
- 입력 오류 응답의 문구는 코드에 적힌 고정 글(`invalid input` 등)과 칸 이름(`field`)뿐이고 보낸 값을 다시 돌려주지 않아요.

### A10 SSRF
- 서버가 바깥 주소를 부르는 곳은 구글 토큰 교환(Better Auth)뿐이에요. 채용·소식 링크는 저장만 하고 서버가 열지 않아요.

### CSRF
- 쓰기 요청은 `Origin`이 `APP_URL`과 글자 그대로 같아야 하고 본문은 `application/json`이어야 해요. `Origin: null`, 다른 사이트, `Origin` 없음, `APP_URL.evil.com`, `text/plain`, 폼 전송이 모두 403이고 로그아웃도 같아요(재현 R9).

### 정보 노출
- 이메일은 관리자·일반·동의 전·비로그인 어느 `bootstrap`에도 없어요(재현 R8, 회원 SQL이 `"user".email`을 아예 읽지 않음).
- 관리자 모드 글·댓글의 `authorId`는 쓴 사람 본인 말고는 모두 `null`이에요(재현 R5, 기존 테스트).
- 정지·승인 대기·거절 회원은 일반 회원의 `users`와 사진에서 빠지고, 정지 회원의 글은 남아요(설계 ⑥대로).
- 비로그인에게 채용 없음, 글 본문·작성자 없음, 댓글은 개수 계산용 껍데기만.

### 사진 업로드
- dataURL 글자가 아니라 바이트로 JPEG·WebP를 판별하고, 256×256·200KB 이하만 받아요. PNG·GIF·HTML·SVG를 JPEG/WebP라고 속이면 거절, 255×256도 거절(재현). 움직이는 WebP·EXIF 표시가 있는 WebP 거절. 내보낼 때 저장한 종류 + `nosniff` + `private` 캐시.

### 비밀 값
- 저장소와 git 히스토리 전체에서 구글 비밀 키·DB 주소·인증 비밀·토큰 모양을 검색해 0건이에요. `@example.com`이 아닌 이메일도 0건이에요.
- `.env*`·`.vercel`·`.local-data`·`dist`는 git이 무시해요(`.env.example`만 추적, 이름만 있음). `VITE_`로 시작하는 값은 공개 값(GA4 ID, Amplitude API Key)뿐이에요.

### 분석 도구(`src/lib/analytics.ts`)
- 속성 이름 허용 목록 밖은 버리고, 값은 길이를 자르고 이메일 모양 글자는 버려요. 사용자 ID는 내부 회원 ID예요. 사용자 속성에는 이름·이메일·성별·거주지·사진·상태 메시지가 없고, 수강생이면 직무·도메인 코드·학습 목적·기수만 들어가요(ANALYTICS 5절 설계대로). Amplitude는 IP 수집을 끄고 자동 수집은 세션만 켜요.
- 탭 제목은 경로마다 고정 문구("게시글 | 아하" 등, `src/App.tsx:31-55`)라 글 제목·이름이 `page_title`에 들어가지 않아요.
- 검토 중 들어온 `878502c`도 코드 값 속성(`user_type`, `requested_type`, `card_kind`, `as_admin` 등)만 더했고, 이름·이메일을 넣으면 버리는 테스트(`src/lib/analytics.test.ts`)가 있어요.

### 로컬 개발 도구
- 로컬 서버(8797)와 로컬 DB(8798) 모두 `127.0.0.1`에만 열려요. `set-role`은 로컬 DB에만 붙어요. 로컬 인증 비밀 파일은 권한 600이에요.

---

## 5. 재현 방법

저장소에는 아무것도 남기지 않았어요. 아래 파일은 세션 임시 폴더에 만들어 실행했어요(`tests/server/helpers.ts`의 `openApp`·`join`을 그대로 써서 메모리 PGlite + 실제 `createApp`에 요청을 보냄). 로컬 서버(8797)는 띄우지 않았어요.

```sh
# 임시 설정: root를 임시 폴더로, globals: true, environment: node
cd prototype
npx vitest run --config <임시폴더>/vitest.sec.config.mjs --silent=false
```

| 파일 | 내용 | 결과 |
|---|---|---|
| `sec.test.ts` | R1 이모지 제목, R2 프로필 저장 25번, R3 이름 사칭, R4 동의 전 bootstrap, R5 관리자 모드 작성자·위조, R6 내려간 관리자, R7 승인 우회·googleName, R8 이메일, R9 CSRF(2개), R10 사진 IDOR, R11 SQL | 12개 중 11개가 발견대로 통과. R1은 "이모지 하나 제목이 500"이라는 **가설을 기대값으로 적은 테스트라 실패**했고, 실제는 400이에요(zod 4도 코드 포인트로 세서 DB와 같음, 문제 없음) |
| `sec-xss.test.ts` | 게시글 본문 공격 문자열 21개 × 서버·화면 정리 | 4개 통과 |
| `sec-photo.test.ts` | 사진 형식 위장, EXIF·주석 보존 | 3개 통과 |
| `sec-rate.test.ts` | 같은 IP 로그인 시작 6번 | `200,200,200,429,429,429` |
| 합계(`878502c`에서 다시 실행) | 위 네 파일 | 20개 중 19개 통과, 1개는 위 R1(가설 반증) |
| 기존 `npx vitest run --project server` | 서버 테스트 전체(`878502c`) | 10개 파일, 240개 통과, exit 0 |
| 빌드 | `vite build`(데모) / `VITE_APP_MODE=live vite build`를 임시 폴더로 | 둘 다 성공, 결과물 문자열 검색 |
| `pnpm audit` | 의존성 | 0건 |
| `curl -I https://aha-prototype-zeta.vercel.app/` | 지금 데모 배포의 머리글(읽기만) | HSTS 있음. `vercel.json` 머리글은 아직 배포 전 버전이라 없음 |

---

## 6. 공개 전 확인 순서 (권고)

1. M2: `rateLimit.customRules`로 `/sign-in/social`을 넉넉하게(예: 60초 60번) + 같은 IP 20번 테스트.
2. M3: Vercel Firewall `/api/*` IP당 1분 300번(코디네이터 계정 작업). 안 되면 비로그인 `bootstrap`에 앱 안 제한.
3. P1: 실제 배포에서 두 네트워크로 로그인 시작 4번씩 → 서로 영향이 없는지. Vercel 로그에 `auth warn unknown`이 쌓이는지.
4. L1·L6: 각각 몇 줄짜리 서버 수정 + 테스트.
5. L2: CSP를 Report-Only로 먼저 올리고 ego 브라우저 콘솔 확인 뒤 적용.
6. M1: "새 가입자 확인 → 정지" 운영 절차를 받아들일지, 수강생도 승인하게 바꿀지 사용자 결정.
7. P3·P4: Production에만 환경 변수, 공개 전 처음 관리자 지정(가능하면 2명).
