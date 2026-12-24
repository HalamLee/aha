> **2026-12-19 환경 분리:** 운영 `aha-sesac`과 개발계 `aha-sesac-dev`는 별도 Vercel 프로젝트·Neon DB·OAuth 클라이언트·인증 비밀 키를 사용해요. 개발계는 전용 수집처(GA4 `아하 개발계`·Amplitude `aha-dev`)로 분석·운영 키 없음, `VITE_APP_ENV=preview`로 개발계 띠 표시. 각 프로젝트 Production 슬롯에만 해당 DB 연결. 기존 운영 개발계 쿼리는 새 개발계 주소로 이동. 아래의 과거 "개발계 URL도 운영 DB 공유" 설명은 이 결정으로 대체해요.

> **2026-12-19 사용자 결정 변경:** 채용공고 홈 카드·목록·상세는 비로그인과 승인 대기도 열람할 수 있어요. 숨김·삭제 공고는 공개하지 않으며 스크랩은 기존 로그인·프로필·승인 권한을 유지해요. 아래의 과거 채용 잠금 규칙보다 이 결정이 우선해요.

STATUS: APPROVED (2026-12-19 02:10, 사용자 승인 — 11.3절 남은 결정 2·3·4·5·10번은 추천안으로 확정. 9·10번은 2.6절 맨 위 변경 상자로 대체: 메뉴 "수강생" 유지, 유형은 관리자가 미리 등록한 이메일로 정함)

# 아하 실제 버전(구글 로그인 + PostgreSQL) 구현 계획서

작성: 2026-12-19(토) 02:00 KST, 같은 날 사용자 결정 반영(관리자 표시·회원 유형·프로젝트 이름·커밋·분석 도구) · 공개 목표: **2026-12-21(월) 09:00 KST** (남은 시간 약 55시간) · 대상: `app/` 코드

관련 문서: 무엇을 왜 만드는지 [PRD.md](PRD.md), 기능 규칙 [SPEC.md](SPEC.md), 화면·주소 [IA.md](IA.md), 분석 [ANALYTICS.md](ANALYTICS.md), 채용·소식 등록 [CONTENT-SOURCES.md](CONTENT-SOURCES.md), 디자인 [../DESIGN.md](../DESIGN.md). 정본은 이 문서들과 프로토타입 동작이에요. 이 계획서는 **어떻게 만들지**를 정해요. 다만 2026-12-19 사용자 결정으로 화면 규칙이 두 가지 새로 생겼어요: **관리자 모드로 쓰기**(2.5절)와 **회원 유형**(2.6절). 이 두 가지 때문에 PRD·SPEC·IA·ANALYTICS에 고칠 곳은 11.4절 "문서 반영 필요"에 모아 뒀어요(이 계획서에서는 다른 문서를 고치지 않아요).

참고 구현: 같은 사용자의 `fintech-study` 프로젝트(읽기만 해요). Vite 앱 + Vercel 서버 함수 하나 + Better Auth 구글 로그인 + Neon PostgreSQL + 키 없이 켜지는 로컬 서버(PGlite) 구성을 **거의 그대로** 가져와요. 이미 실제로 배포해 검증한 구성이라 위험이 낮아요. 이 문서에서 "참고 구현"은 그 프로젝트를 말해요.

---

## 1. 한눈에 보기

**쉬운 말로 (비개발자용)**

1. 지금 프로토타입은 "모형 집"이에요. 가구(화면)는 다 있지만 수도·전기(서버·DB)가 없어서, 내가 바꾼 것은 내 브라우저에만 남아요.
2. 이번에 같은 집에 수도·전기를 연결해요. 구글로 로그인하고, 쓴 글·댓글·프로필이 서버의 DB(PostgreSQL)에 저장돼 모두에게 보여요.
3. 화면 코드는 그대로 쓰고, "데이터를 어디서 가져오고 어디에 저장하나"만 바꿔요. 그래서 이틀 안에 할 수 있어요.
4. **같은 코드로 두 번 배포해요.** 하나는 지금의 데모(가짜 데이터, 상태 전환 버튼 있음, 이용 통계 꺼짐), 하나는 실제 서비스 `aha-sesac`(구글 로그인, DB, 전환 버튼 없음, GA4·Amplitude 이용 통계 켜짐 — 이름·이메일은 보내지 않음)예요. 빌드할 때 스위치 하나(`VITE_APP_MODE`)로 갈라요. [사용자 결정, 2026-12-19]
5. 회원에게는 **유형**(매니저·강사·수강생)과 **역할**(일반·관리자)이 따로 있어요. 유형은 가입할 때 본인이 고르고, 관리자는 역할이라 어떤 유형이든 관리자가 될 수 있어요. [사용자 결정, 2026-12-19]
6. 매니저·강사는 사진·이름·상태 메시지만 적으면 되고, 수강생은 지금 프로필 그대로예요. 회원 목록 화면은 위에 "매니저·강사", 아래 "수강생"으로 나눠 보여 줘요. [사용자 결정, 2026-12-19]
7. 관리자도 실제 사람이라 글을 **내 이름으로** 쓸 수도, 관리자 모드에서 **"관리자"라는 이름으로** 쓸 수도 있어요. 댓글도 마찬가지예요. [사용자 결정, 2026-12-19]
8. 프로필 사진은 DB에 작게(256px) 저장하고, 로그인해 프로필을 등록한 회원에게만 보여 줘요.
9. 일정: 토요일에 서버와 화면 연결을 만들고 내 컴퓨터에서 확인 → 일요일 오전에 실제 배포 → 일요일 오후 점검·초기 글 → 월요일 09:00 공개.
10. 사용자(또는 코디네이터)가 직접 할 계정 작업은 10절 체크리스트에 순서대로 있어요. 값(비밀 키)은 문서에 쓰지 않아요.

**두 배포 그림**

```text
                 같은 저장소의 app/ 폴더 (화면 + 서버 코드)
                                  │
              ┌───────────────────┴────────────────────┐
     빌드 변수 VITE_APP_MODE=demo (또는 비움)      빌드 변수 VITE_APP_MODE=live
              │                                        │
   Vercel 프로젝트 aha-prototype (지금 것)        Vercel 프로젝트 aha-sesac (새로, 이름 확정)
   https://aha-prototype-zeta.vercel.app          https://aha-sesac.vercel.app
              │                                        │
   화면 ── localStorage(가짜 데이터)               화면 ── /api (서버 함수 1개, sin1)
   데모 띠·상태 전환 버튼 있음                       │      │          │
   /api는 모두 404(서버 꺼짐)                        │  Better Auth   Neon PostgreSQL
   이용 통계 꺼짐                                    │  (구글 로그인)  (싱가포르)
                                                     └─ GA4 · Amplitude (이용 통계, 실제 배포에서만)
```

- 데모 프로젝트에는 서버용 환경 변수를 하나도 넣지 않아요. 서버 함수는 `VITE_APP_MODE`가 `live`가 아니면 아무 설정도 읽지 않고 모든 `/api` 요청에 404 JSON을 돌려줘요. 그래서 데모는 지금처럼 키 없이 돌아요.
- 실제 프로젝트의 미리보기(Preview) 배포에는 값을 넣지 않아요. 미리보기는 자동으로 데모 모드로 빌드돼 실제 DB를 건드리지 않아요(참고 구현과 같은 원칙).

---

## 2. 구성

### 2.1 폴더와 서버 함수 구조

앱 뿌리는 `app/`이에요. 초기 `prototype/` 이름은 운영 서비스에 맞게 바꿨어요. 세 Vercel 프로젝트의 Root Directory도 `app`으로 함께 변경했고, main push로 자동 배포해요.

```text
app/
  api/index.ts            Vercel 입구. 이 파일 하나 = 서버 함수 하나. 모드를 보고 실제 앱 또는 404 앱을 내보냄
  server/
    app.ts                Hono 앱 조립. 검사 순서(2.4절)를 한곳에서만 정함
    auth.ts               Better Auth 설정(구글 하나)
    env.ts                환경 변수 읽기·검사(이름만 오류에 남김)
    db.ts                 pg Pool(@vercel/functions attachDatabasePool)
    localDb.ts            로컬·테스트용 PGlite + pglite-socket
    fakeGoogle.ts         가짜 구글(로컬·테스트 전용)
    dev.ts                로컬 서버(pnpm dev:server). api/index.ts는 이 파일을 불러오지 않음
    http.ts guards.ts     응답 모양(fail), 권한 검사(needLogin·needConsent·needProfile·needAdmin)
    sanitize.ts           게시글 HTML 정리(서버)
    photo.ts              사진 바이트 검사(참고 구현 readImage.ts를 복사해 256px 규칙만 더함)
    urlKey.ts             채용·소식 원문 링크 표준 모양(중복 키, CONTENT-SOURCES 2.4)
    load/                 bootstrap이 부르는 조회 함수: members.ts · board.ts · feeds.ts
    routes/               auth.ts · bootstrap.ts · me.ts · photos.ts · posts.ts · comments.ts
                          reactions.ts(좋아요·스크랩·조회) · feeds.ts · notifications.ts · admin.ts
  migrations/             001~005 .sql (3절)
  scripts/                migrate.ts · runMigrations.ts (참고 구현 그대로)
  src/                    지금 화면 코드 + src/live/ (5절) + src/lib/analytics.ts (5.5절)
  tests/server/           서버 API 테스트(8절)
  vercel.json             지역 sin1, /api/(.*) → /api, 응답 헤더
```

- 주소는 모두 서버 함수 하나(`api/index.ts`)로 모아요(`vercel.json`의 rewrite). 참고 구현과 같아요.
- 화면 주소는 경로 라우팅(`/board/...`)을 써요(2026-12-21 사용자 지시로 해시 라우팅에서 바꿈). 새로고침은 `app/vercel.json`의 rewrites가 `index.html`로 받고, 예전에 공유한 `#/...` 주소는 `app/src/lib/router.ts`가 새 주소로 바꿔요. 이 문서의 다른 곳에 남은 `#/...` 표기는 같은 경로를 뜻해요.
- 로컬 포트(다른 작업과 겹치지 않게): 화면 **5192**, 서버 **8797**, 로컬 DB **8798**. 5432·5180·8787·8788·8090·5191은 쓰지 않아요.

### 2.2 쓰는 패키지와 버전 (근거: 참고 구현의 `package.json`·`pnpm-lock.yaml`)

| 패키지 | 참고 구현에서 실제 설치된 버전 | 용도 |
|---|---|---|
| `better-auth` | 1.7.30 | 구글 로그인·세션 |
| `hono` | 5.0.3 | 서버 라우터 |
| `pg` / `@types/pg` | 8.23.1 | PostgreSQL 연결 |
| `@vercel/functions` | 4.0.3 | 연결 정리(attachDatabasePool) |
| `zod` | 4.6.7 (`^4.6.6`, overrides로 고정) | 입력 검증 |
| `@electric-sql/pglite` / `pglite-socket` | 0.6.3 / 0.3.4 (dev) | 로컬·테스트 DB |
| `@hono/node-server` | 2.1.13 (dev) | 로컬 서버 |
| `tsx` / `vitest` | ^4.23.16 / ^5.1.2 (dev) | 로컬 실행·테스트 |
| `sanitize-html` | **확인 필요**(참고 구현에 없음. 설치 시점의 최신 안정판과 타입 패키지 확인) | 서버 HTML 정리 |
| `@amplitude/analytics-browser` | **확인 필요**(참고 구현에 없음. ANALYTICS 10절의 Browser SDK 2, 설치 시점 최신 안정판) | Amplitude 이용 통계(5.5절) [사용자 결정, 2026-12-19]. GA4는 패키지 없이 gtag.js를 실행 중에 불러와요 |
| Node / pnpm | `engines.node: "24.x"` / `packageManager: pnpm@10.14.0` | 참고 구현과 같게. 안 정하면 Vercel이 최신 Node를 고를 수 있어요 |

화면 쪽(React 19, Vite 8, TipTap 3.35, DOMPurify 3.5)은 지금 `app/package.json` 그대로예요.

### 2.3 인증: 누가 들어올 수 있나

- **문서 근거:** PRD 3절 "가입 승인은 두지 않아요", PRD 12절 10번 결정 "(가) 승인 없음 + 주소는 단체방에만 + 관리자가 정지·삭제". 초대 명단은 없어요.
- 그래서 **확인된(verified) 이메일의 구글 계정이면 누구나 가입**돼요. 참고 구현의 초대·메일(Resend) 부분은 가져오지 않아요(계정 작업과 코드가 줄어요).
- 거절하는 경우: 구글이 확인하지 않은 이메일, 이용 정지된 계정(다시 로그인할 때), 구글 외 로그인 방식.
- 외부인이 들어오면 관리자가 회원 관리에서 정지해요(ADMIN-04, 프로토타입 관리자 화면에 있음). 반복되면 그때 초대 코드(PRD 5.2절)를 다시 검토해요.
- Better Auth 설정은 참고 구현 `server/auth.ts`와 같게: `prompt: 'select_account'`, `disableIdTokenSignIn: true`, `accountLinking` 끔, `rateLimit: { enabled: true, storage: 'database' }`, `cookieCache` 켜지 않음(정지가 바로 먹게), 구글 토큰은 저장하지 않음(account 생성 전 훅에서 비움), 사진 주소(image)는 비움. **다른 점:** 구글 이름은 지우지 않고 남겨 프로필 이름 칸을 미리 채우는 데 써요(SPEC PROF-01).
- 로그인 주소는 참고 구현 `server/routes/auth.ts`처럼 **세 개만** 밖에 열어요: `POST /api/auth/sign-in/social`, `GET /api/auth/callback/google`, `POST /api/auth/sign-out`. 나머지 `/api/auth/*`는 404.
- 로그인에 성공하면 `/#/login`으로 돌아오고, 화면이 기억해 둔 원래 주소(sessionStorage)로 보내요(AUTH-04). 실패하면 `/?error=<코드>`로 오고 화면이 안내해요(코드: `access_denied`=취소, `suspended`, `email_not_verified`, `server_error`).

### 2.4 세션과 요청 검사 순서

세션은 Better Auth의 DB 세션(쿠키 `HttpOnly`·`Secure`·`SameSite=Lax`), **30일, 하루에 한 번 연장**(SPEC 3절 "로그인 유지 30일"). 로그아웃하면 바로 끝나요.

`server/app.ts`가 아래 순서로 **한 번만** 검사하고, 각 주소는 필요한 검사 이름만 붙여요(참고 구현 방식).

1. 모든 `/api` 응답에 `Cache-Control: no-store`(사진만 예외, 7절).
2. `GET`이 아닌 요청은 `Origin`이 `APP_URL`과 글자 그대로 같아야 하고, 본문은 `application/json`이어야 해요. 아니면 403 `bad_origin` / `bad_content_type`.
3. 본문 크기: 기본 64KB, 게시글 저장 128KB, 프로필 저장(사진 포함) 256KB. 넘으면 413 `too_long`.
4. 로그인 없이 되는 주소: `/api/health`, `/api/auth/*`(위 세 개), `GET /api/bootstrap`, `GET /api/news/:id`.
5. 세션이 있으면 회원 정보를 읽어 `viewer = { id, role, type, consented, hasProfile }`를 붙여요. 정지된 사람이면 세션을 지우고 403 `suspended`. 화면이 보낸 `X-User-Id`가 세션의 사람과 다르면 409 `account_changed`(다른 탭에서 계정을 바꾼 뒤 앞사람 글이 저장되는 사고 방지. `<img>`가 부르는 사진 주소만 이 검사를 건너뜀).
6. 주소별 검사: `needLogin`(401 `signed_out`) → `needConsent`(403 `needs_consent`) → `needProfile`(403 `needs_profile`) → `needAdmin`(**404 `not_found`**, SPEC 2.2 "관리자 화면 404").
7. 모든 조회·저장의 `user_id`는 세션에서만 가져와요. 요청 본문의 사용자 ID는 받지 않아요.

동의 전(가입 동의 화면을 마치지 않은) 사람은 `GET /api/bootstrap`, `POST /api/me/consent`, 로그아웃만 돼요.

`hasProfile`(= "프로필 등록" 상태, SPEC 2.1)은 유형에 따라 달라요(2.6절): 매니저·강사는 공통 프로필(`profile`)이 있으면, 수강생은 공통 프로필 + 수강생 항목(`student_profile`)이 모두 있으면 등록 상태예요.

### 2.5 관리자 역할과 "관리자 모드로 쓰기" [사용자 결정, 2026-12-19]

**역할(role):** 회원 표(`member`)의 `role` 칼럼(`'MEMBER'` 기본, `'ADMIN'`)이 **관리자 판정의 유일한 근거**예요. 역할은 유형(2.6절)과 따로예요. **매니저·강사·수강생 누구든 관리자가 될 수 있어요.** Better Auth가 관리하는 `user` 표는 건드리지 않으려고 우리 표에 둬요(버전을 올릴 때 충돌이 없어요). 요청마다 DB의 `role`을 읽어요.

- **추천안: `ADMIN_EMAILS`는 "처음 가입할 때만" 쓰는 초기 지정용**이에요. 구글로 처음 가입해 회원 행이 만들어질 때 그 이메일이 `ADMIN_EMAILS`(쉼표로 여러 개)에 있으면 `role='ADMIN'`으로 만들어요. 그 뒤에는 환경 변수를 바꿔도 역할이 바뀌지 않아요. 이후 역할 변경은 관리자 회원 관리 화면에서 해요(4.5절). 이메일은 코드·문서·저장소에 쓰지 않고 이 환경 변수에만 둬요.
- **대안:** 환경 변수 없이, 관리자 본인이 한 번 로그인한 뒤 개발자가 SQL로 직접 지정 — `update member set role = 'ADMIN' where user_id = (select id from "user" where email = $1)`. 환경 변수가 하나 줄지만 배포 직후 한 단계가 늘어요.
- 관리자도 실제 사람 계정이라 **프로필이 있고, 자기 유형의 섹션에 그대로 나와요**(2.6절의 회원 목록). [사용자 결정, 2026-12-19] 처음 이 계획서에 적었던 "관리자 계정은 수강생 목록에서 빼기" 추천은 **철회**해요. 지표에서 관리자를 빼는 규칙(ANALYTICS `is_admin`)은 그대로예요.
- 관리자는 정지할 수 없어요(회원 관리에서 버튼 없음 + 서버 거절). 관리자가 한 명뿐이면 그 사람의 역할을 MEMBER로 내릴 수 없어요(관리자가 0명이 되는 것을 막음).

**글 작성자 표시 — 관리자 모드로 쓰기** [사용자 결정, 2026-12-19]

| 어디서 썼나 | 저장 | 화면 표시 | 수정 | 삭제 |
|---|---|---|---|---|
| 일반 게시판 글쓰기(누구나, ADMIN 포함) | `as_admin=false` | 쓴 사람 이름·사진, 누르면 그 사람의 카드 창(ADMIN도 같음) | 쓴 사람 본인만(PRD 7절 "관리자도 남의 글은 못 고침") | 쓴 사람 + ADMIN |
| **관리자 화면의 [관리자로 글쓰기]**(ADMIN만) | `as_admin=true`, `author_id`는 실제 쓴 ADMIN으로 **항상** 남김(감사용) | **"관리자"** 표시(이름·사진·카드 없음, 관리자 표시 스타일 — 지금 프로토타입의 굵은 `admin-name`) | 쓴 ADMIN + 다른 ADMIN | 쓴 ADMIN + 다른 ADMIN |

- 공개 응답(`/api/bootstrap` 등)에서 `as_admin`인 글·댓글은 **작성자 정보를 내보내지 않아요**(`authorId: null`). 예외는 **쓴 사람 본인에게만** 자기 ID를 돌려줘요(내 글 알림·수정 버튼 계산용).
- 비로그인 게시판 목록은 모든 작성자를 "수강생"으로 가려요(SPEC BOARD-01). 관리자 모드 글도 비로그인에게 "수강생"으로 둘지 "관리자"로 보일지는 11.3절 정할 것 3번(추천: "관리자"로 보임).
- 관리자 모드 글을 일반 게시판의 [수정]으로 고쳐도 `as_admin`은 바뀌지 않아요(서버가 수정 요청의 이 값을 무시).

**댓글·답글도 관리자로** [사용자 결정, 2026-12-19 — 추천안으로 확정]

- ADMIN일 때만 댓글·답글 입력칸 옆에 작은 선택 **[내 이름 ▾ / 관리자]** 가 보여요. 기본값은 **내 이름**, 단 **관리자 모드 글(`as_admin`)의 댓글창에서는 기본값이 관리자**예요. ADMIN이 아닌 회원에게는 이 선택이 없고, 서버도 ADMIN이 아닌 사람의 `asAdmin: true`를 403으로 거절해요.
- 댓글 표(`comment`)에도 `as_admin`을 두고, 표시·권한 규칙은 위 표와 같아요("관리자" 표시, 작성자 정보 숨김, 수정은 ADMIN끼리, 삭제는 쓴 사람 + ADMIN).
- **알림:** 관리자로 단 댓글에 답글이 달리면 그 댓글을 **실제로 쓴 ADMIN 계정만** 알림을 받아요(`author_id` 기준이라 ADMIN이 여러 명이어도 쓴 사람 본인만). 관리자 모드 글에 달린 댓글도 같아요. 알림의 "누가" 이름은 관리자로 쓴 댓글이면 "관리자"로 보여요.
- 시간이 모자랄 때의 축소안(관리자 화면 안에서만 관리자 댓글)은 11.2절 "뺄 순서"에만 남겨 둬요.

**바뀌는 데이터 모양(화면 타입):** `Post.asAdmin?: boolean`, `Comment.asAdmin?: boolean`을 더해요. `User.isAdmin`은 지금처럼 두되 값은 `role === 'ADMIN'`에서 만들어요(화면 코드 변경을 줄이려고). 데모 데이터 이전은 9절 F1 단계예요.

### 2.6 회원 유형: 매니저·강사·수강생 [사용자 결정, 2026-12-19]

> **[사용자 결정 변경, 2026-12-19 02:15] — 이 상자가 아래 2.6절 내용보다 우선해요.**
> 1. **메뉴 이름은 "수강생" 그대로**, 회원 목록 화면에 섹션 나누기 없음. **매니저·강사는 수강생 목록에 나오지 않아요**(수강생 카드 목록 = `type='STUDENT'`이고 프로필 등록한 활성 회원만).
> 2. **유형은 본인이 고르지 않아요.** 관리자가 관리자 화면에서 **강사·매니저 이메일을 미리 등록**해요(이메일 + 유형 MANAGER/INSTRUCTOR). 그 이메일로 구글 로그인해 프로필을 만들 때 유형이 자동으로 정해지고, 등록되지 않은 이메일은 모두 `STUDENT`예요. 이후 유형 변경은 **관리자 모드(회원 관리)에서만**.
>    - DB: `staff_email(email citext primary key, type, created_by, created_at)` 표 추가. 가입·프로필 생성 시 조회해 `member.type` 결정. 이미 가입한 사람의 이메일을 나중에 등록하면 회원 관리에서 유형을 바꾸는 것과 같게 처리(등록 시 해당 회원이 있으면 바로 유형 변경).
>    - API: `GET/POST/DELETE /api/admin/staff-emails`(ADMIN만, zod로 이메일 형식 검증). 이메일은 관리자 화면에서만 보이고 bootstrap 등 공개 응답에는 절대 넣지 않아요.
>    - 데모(F1b): 관리자 화면에 "강사·매니저 이메일" 관리 칸(목록·추가·삭제, 가짜 `@example.com`), 더미에 매니저 1명·강사 1명(가상 이름) 추가.
> 3. 매니저·강사 프로필 입력: **사진 · 이름 · 상태 메시지**만(유형은 보기만, 바꾸기는 관리자 모드). 프로필 등록 화면에서 수강생 항목·필수 검증이 없어요.
> 4. 매니저·강사가 글·댓글을 쓰면 이름(아바타)을 누를 수 있고, 누르면 **간단한 카드 창**(사진 · 이름 · 유형 배지 · 상태 메시지)이 떠요(MEM-03과 같은 창, 카드 모양만 다름).
> 5. 관리자는 역할(`role=ADMIN`)이고 유형과 별개예요(관리자도 수강생이면 수강생 목록에 나와요). 관리자 모드로 쓴 글·댓글은 "관리자" 표시(2.5절 그대로).
> 7. **[사용자 결정 변경, 02:20] 관리자 지정에 `ADMIN_EMAILS` 환경 변수를 쓰지 않아요.** 처음 관리자는 그 사람이 구글로 로그인해 가입한 뒤 **개발자가 DB에서 직접** `role='ADMIN'`으로 바꿔요(10절에 SQL 한 줄과 방법을 적어요. 이메일은 문서에 쓰지 않음). 그 뒤 관리자는 회원 관리에서 다른 회원의 역할을 바꿀 수 있어요. 처음 관리자는 **수강생 본인**이라 관리자 전용 계정이 아니고, 유형은 `STUDENT`, 수강생 목록에도 나와요. 데모의 관리자 계정(s01)도 유형 `STUDENT`인 수강생이에요.
> 8. **[사용자 결정, 02:25] 공지:** 관리자 모드의 글쓰기 = **공지 등록**이에요. 관리자 화면에 [공지 등록]이 있고, 거기서 쓴 글은 카테고리 **`notice`(공지)**, `as_admin=true`, 작성자 표시 "관리자". 공지는 **게시판에 다른 글과 함께 보이고**(공지 태그, 게시판 탭에 "공지" 추가), 댓글·답글·좋아요·수정·삭제 등 **게시글 기능은 다른 글과 같아요**. 일반 게시판 글쓰기에서는 공지 카테고리를 고를 수 없어요(서버도 `notice`는 ADMIN + 관리자 모드 요청만 허용). 공지 수정·삭제는 ADMIN 누구나. ~~맨 위 고정은 하지 않아요~~ → **[02:35 변경] 고정은 선택:** 공지 등록·수정 화면에 [게시판 맨 위에 고정] 체크(기본 꺼짐). 고정된 공지는 게시판 **전체 탭과 공지 탭의 1쪽 맨 위**에 고정 표시(핀 아이콘)와 함께 최신순으로 모여 보이고, 그 아래는 고정 안 된 글이 최신순(고정 글은 아래 목록에 중복으로 나오지 않음). 고정 해제는 공지 수정이나 관리자 화면 공지 목록에서. 개수 제한은 없지만 3개 넘으면 관리자 화면에 "고정이 많아요" 안내. DB: `post.pinned boolean default false`(notice만 true 가능, 체크 제약).
> 9. **[사용자 결정 변경, 02:45] 회원 구분은 가입할 때 본인이 고르고, 강사·매니저는 관리자 승인을 받아요. 2번(관리자가 이메일 미리 등록)을 대체해요.**
>    - 가입 동의 화면(구글 로그인 직후, 약관·개인정보 동의와 같은 화면)에서 **"어떤 분으로 함께하시나요?"** 질문으로 **[수강생] [강사] [매니저]** 중 하나를 골라요. 화면에 보이는 칸 이름은 **"회원 구분"**(코드 값은 `type` 그대로). 수강생이 기본 선택은 아니고 꼭 하나를 골라야 해요.
>    - **수강생**은 바로 가입 완료 → 지금처럼 프로필 등록.
>    - **강사·매니저**는 `approval='pending'`(승인 대기)로 가입돼요. 승인 대기 중에도 **프로필(사진·이름·상태 메시지)은 미리 등록할 수 있어요**(관리자가 누구인지 알아보게). 승인 대기 중에는 **비로그인과 같은 범위만** 보여요(게시판 목록·글 읽기, 소식 목록·상세) + 화면 위에 띠 "관리자 승인을 기다리고 있어요. 승인되면 글쓰기·댓글·수강생·채용이 열려요." 글쓰기·댓글·좋아요·스크랩·수강생 목록·채용은 막고, 누르면 같은 내용의 안내 창. 다른 회원에게는 이 사람이 보이지 않아요.
>    - 관리자 화면에 **"가입 승인"** 메뉴(대기 수 배지): 이름·사진·고른 구분·신청 시각과 [승인] [수강생으로 바꿔 승인] [거절]. **[02:55 사용자 결정]** [수강생으로 바꿔 승인]은 구분을 수강생으로 바꾸고 바로 가입 완료(그 사람은 다음 접속 때 "수강생으로 가입됐어요" 안내 후 수강생 프로필 등록으로 — 강사·매니저용으로 미리 쓴 사진·이름·상태 메시지는 그대로 채워 둠). 관리자 화면 첫 화면과 헤더 내 메뉴의 관리자 항목에도 대기 수를 보여 줘요.
>    - **승인**하면 `approval='approved'` → 바로 등록 회원 권한(새로고침·다음 요청부터). **거절**하면 `approval='rejected'` → 다음 접속 때 "강사·매니저 신청이 승인되지 않았어요. 구분을 다시 골라 주세요." 안내와 함께 회원 구분 선택 화면으로 가서 다시 고를 수 있어요(수강생을 고르면 바로 가입, 강사·매니저를 다시 고르면 다시 대기).
>    - 관리자는 회원 관리에서 지금처럼 구분(유형)·역할을 바꿀 수 있어요(관리자가 바꾼 구분은 승인된 것으로 봐요).
>    - **강사·매니저 이메일 미리 등록 기능(staff_email 표·API·관리자 화면)은 없애요.**
>    - 알림센터에는 넣지 않아요(관리자 화면 배지로 충분).
> 10. **[03:05 코디네이터 결정 — QA 문서의 확인 필요 항목]** ① 동의 전·회원 구분 선택 전 회원은 처리방침·약관 말고 어느 주소를 열어도 가입 동의 화면으로 돌아가요. ② 가입 동의 화면의 [동의하고 시작하기]는 **잠그지 않아요**(글쓰기와 같은 규칙): 누르면 빠진 첫 칸으로 초점이 가고 빨간 안내. ③ 승인 대기 회원이 채용 상세 등 막힌 주소를 직접 열면 비로그인 잠금과 같은 모양에 승인 대기 문구(서버는 403 `needs_approval`). ④ 승인 대기 회원의 마이페이지는 프로필 등록·수정만, 스크랩·내 글 탭은 숨김. 종(알림센터)은 보이되 비어 있어요. ⑤ 다시 고른 뒤의 신청 시각은 **다시 고른 시각**. ⑥ 정지된 회원의 글·댓글은 남고 작성자는 "알 수 없는 회원"(아바타 기본, 카드 창 없음). ⑦ 글쓰기 주소에 `?as=admin` 같은 값을 붙여도 무시(일반 글쓰기). 공지는 관리자 모드 공지 화면에서만. ⑧ 공지는 다른 카테고리로 바꿀 수 없고, 일반 글도 공지로 바꿀 수 없어요.
> 6. 위와 충돌하는 아래 내용(본인이 유형 고르기, 섹션 나누기, 메뉴 이름 "우리 반", 11.3절 9·10번)은 폐기예요.

**유형(type)과 역할(role)은 따로예요.**

| | 값 | 무엇을 정하나 | 누가 바꾸나 |
|---|---|---|---|
| 유형 `type` | `MANAGER`(매니저) · `INSTRUCTOR`(강사) · `STUDENT`(수강생) | 프로필 항목, 회원 목록의 섹션, 카드 모양 | 가입(프로필 등록) 때 본인이 고름. 이후는 관리자만 |
| 역할 `role` | `MEMBER` · `ADMIN` | 관리자 화면·관리자 모드·삭제 권한 | `ADMIN_EMAILS` 초기 지정, 이후 관리자만 |

- **유형 고르기(추천안):** 프로필 등록 화면 맨 위에서 [매니저] [강사] [수강생] 중 하나를 본인이 골라요. 등록한 뒤에는 본인이 바꿀 수 없고 **관리자만 회원 관리 화면에서 바꿔요.** 아무나 "강사"를 고르는 위험은 30명 규모 단체방에만 주소를 공유하고 관리자가 바로 고칠 수 있어서 충분히 작다고 봐요.
  - **대안:** 가입하는 사람은 모두 수강생으로 시작하고, 매니저·강사는 관리자가 회원 관리에서 지정해요(잘못 고를 일은 없지만 매니저·강사가 가입 뒤 수강생 항목을 채워야 하는 어색함이 생겨요).
- **유형별 프로필 항목**

| 항목 | 매니저·강사 | 수강생 |
|---|---|---|
| 사진 | 필수(7절 규칙 같음) | 필수 |
| 이름 | 필수 1~20자 | 필수 1~20자 |
| 상태 메시지 | 선택 0~50자 | 선택 0~50자 |
| 참여 목적, 이전 직무·도메인, 희망 직무·도메인, 성별, 거주 지역 | **없음**(입력칸도, 필수 검증도 없음) | 지금 SPEC PROF-01 그대로(필수·선택 규칙 같음) |

- **회원 목록 화면(지금 "수강생" 메뉴, `/members`)**: 메뉴 이름을 바꾸고 **한 화면 안에서 섹션을 나눠요.** 위에 **"매니저·강사"** 묶음, 아래 **"수강생"** 묶음. 메뉴 이름은 코디네이터 추천 **"우리 반"**(대안 "멤버")이고 사용자 확정 전이라 11.3절 9번에 남겨요. 주소(`/members`, `?focus=`)는 그대로 써요.
  - 매니저·강사 카드: **사진 · 이름 · 유형 배지(매니저/강사) · 상태 메시지**만 보이는 간단한 카드. 
  - 수강생 카드: 지금 카드 그대로(MEM-01).
  - 섹션 안 정렬은 지금처럼 등록 최신순, 내 카드는 내 섹션 맨 앞에 "나" 표시. 매니저·강사가 아무도 없으면 그 섹션은 숨겨요.
  - **관리자도 유형에 따라 해당 섹션에 나와요**(2.5절).
  - 글쓴이 이름을 눌러 뜨는 카드 창(MEM-03)도 유형에 맞는 카드를 보여 줘요.
- **권한(SPEC 2.2)은 유형과 상관없이 같아요.** 매니저·강사도 프로필을 등록하면 글·댓글·좋아요·스크랩·회원 목록이 열려요. 관리자 권한은 역할로만 정해요.
- **PRD 12절 28번(강사·매니저는 가입할까요?)은 이 결정으로 해결돼요:** 강사·매니저는 일반 가입하고 유형으로 구분해요. 지표에서 수강생만 셀 때는 `type = 'STUDENT'`(그리고 관리자 제외)로 걸러요(코호트를 따로 만들 필요가 없어요). PRD 수정은 하지 않고 11.4절 "문서 반영 필요"에 적어 뒀어요.
- **관리자가 유형을 바꿀 때:** 수강생 → 매니저·강사로 바꾸면 수강생 항목은 지우지 않고 화면에서만 안 써요(다시 수강생으로 돌리면 그대로 보여요). 매니저·강사 → 수강생으로 바꿨는데 수강생 항목이 없으면 그 사람은 "프로필 미등록" 상태가 되고, 다음 접속 때 프로필 수정 화면에서 수강생 항목을 채우면 다시 등록 상태가 돼요.

---

## 3. DB 스키마

원칙: 프로토타입 `src/mock/types.ts`와 1:1로 맞춰요(유형 때문에 타입도 조금 바뀌어요, 3.3절). 시각은 모두 `timestamptz`, 응답에서는 **항상 `toISOString()` 모양(UTC, `Z`)** 으로 내보내요(화면이 `nowIso()`와 같은 모양으로 문자열 정렬을 하기 때문이에요). 글·댓글·채용·소식은 지우지 않고 `deleted_at`만 채워요(SPEC 3절). ID는 `uuid`(`gen_random_uuid()`), 회원 ID는 Better Auth가 만든 `text`.

### 3.1 마이그레이션 파일

| 파일 | 내용 |
|---|---|
| `001_auth.sql` | Better Auth 1.7.30 표(`user`, `session`, `account`, `verification`, `rateLimit`)와 인덱스. **참고 구현 `migrations/001_auth.sql`을 그대로 복사**해요 |
| `002_member.sql` | `member`(역할·유형), `profile`(공통 항목), `student_profile`(수강생 항목), `profile_photo` |
| `003_board.sql` | `post`, `post_view`, `comment`, `heart` |
| `004_feeds.sql` | `job`, `news`, `scrap` |
| `005_notif.sql` | `notif_read` |
| (P1) `006_geeknews.sql` | `feed_source`, `feed_run`(긱뉴스 읽기 기록) |

실행기는 참고 구현 `scripts/runMigrations.ts`·`migrate.ts`를 그대로 써요: 파일 하나가 트랜잭션 하나, `schema_migration` 표로 한 번만 적용, 적용한 파일은 고치지 않고 새 파일을 더해요. **표·칼럼은 더하기만** 해요(Vercel 되돌리기는 DB를 되돌리지 않아요).

### 3.2 표

**`member`** — 회원 상태(타입 `User`)

| 칼럼 | 타입·제약 | 메모 |
|---|---|---|
| `user_id` | `text primary key references "user"(id) on delete cascade` | |
| `role` | `text not null default 'MEMBER' check (role in ('MEMBER','ADMIN'))` | 2.5절 |
| `type` | `text check (type in ('MANAGER','INSTRUCTOR','STUDENT'))` | 2.6절. 프로필 등록 전에는 null, 첫 등록 때 본인이 고른 값을 넣고 이후 본인은 못 바꿈 [사용자 결정, 2026-12-19] |
| `status` | `text not null default 'active' check (status in ('active','suspended'))` | ADMIN-04 |
| `consented_at` | `timestamptz` | null이면 가입 동의 전(AUTH-02) |
| `terms_version` | `text` | 동의한 약관 버전 |
| `tone` | `smallint not null default 1 check (tone between 1 and 5)` | 사진 없을 때 아바타 바탕 |
| `joined_at` | `timestamptz not null default now()` | |

인덱스: `member (type) where status = 'active'`(회원 목록 섹션).

가입 때 회원 행을 만드는 곳: Better Auth `databaseHooks.user.create.after`에서 `insert ... on conflict do nothing`(role은 `ADMIN_EMAILS`로 판정). 훅이 실패한 경우를 위해 세션 확인 단계에서도 행이 없으면 같은 문장으로 만들어요.

**`profile`** — 모든 유형의 공통 프로필(행이 있으면 매니저·강사는 "프로필 등록" 상태) [사용자 결정, 2026-12-19]

| 칼럼 | 타입·제약 |
|---|---|
| `user_id` | `text primary key references member(user_id) on delete cascade` |
| `name` | `text not null check (char_length(name) between 1 and 20)` |
| `status_msg` | `text not null default '' check (char_length(status_msg) <= 50)` |
| `registered_at`, `updated_at` | `timestamptz not null default now()` |

**`student_profile`** — 수강생 항목(수강생은 `profile` + 이 행이 모두 있어야 "프로필 등록" 상태) [사용자 결정, 2026-12-19]

| 칼럼 | 타입·제약 |
|---|---|
| `user_id` | `text primary key references profile(user_id) on delete cascade` |
| `goal` | `text not null check (goal in ('edu','job','both'))` |
| `prev_jobs` / `want_jobs` | `text[] not null check (cardinality(...) >= 1)` |
| `prev_domains` / `want_domains` | `text[] not null default '{}'` |
| `prev_job_etc` `prev_domain_etc` `want_job_etc` `want_domain_etc` | `text check (char_length <= 20)` |
| `sido`, `sigungu` | `text not null` |
| `gender` | `text not null check (gender in ('f','m'))` |
| `updated_at` | `timestamptz not null default now()` |

수강생 항목을 따로 표로 둔 이유: 매니저·강사에게 없는 칸을 null로 두면 "수강생이면 필수" 규칙을 DB 제약으로 걸 수 없어요. 표를 나누면 각 표의 `not null`이 그대로 필수 규칙이 돼요. 코드 값(직무·도메인·지역)이 목록에 있는지는 DB가 아니라 zod가 `src/mock/codes.ts`의 목록으로 검사해요(목록이 한곳에만 있게).

**`profile_photo`** — 사진(7절, 모든 유형 필수)

| 칼럼 | 타입·제약 |
|---|---|
| `user_id` | `text primary key references member(user_id) on delete cascade` |
| `bytes` | `bytea not null check (octet_length(bytes) <= 204800)` |
| `content_type` | `text not null check (content_type in ('image/jpeg','image/webp'))` |
| `updated_at` | `timestamptz not null default now()` (사진 주소의 `?v=`로 써요) |

**`post`** — 타입 `Post`

| 칼럼 | 타입·제약 |
|---|---|
| `id` | `uuid primary key default gen_random_uuid()` |
| `author_id` | `text references member(user_id) on delete set null` (탈퇴하면 "탈퇴한 회원") |
| `as_admin` | `boolean not null default false` (관리자 모드로 쓴 글, 2.5절) [사용자 결정, 2026-12-19] |
| `category` | `text not null check (category in ('free','meetup','info','ask'))` |
| `title` | `text not null check (char_length(title) between 2 and 100)` |
| `body` | `text not null check (char_length(body) <= 30000)` (정리한 HTML) |
| `body_len` | `int not null check (body_len between 1 and 5000)` (태그 뺀 글자 수) |
| `pinned` | `boolean not null default false` (P1) |
| `created_at`, `updated_at`, `deleted_at` | `timestamptz` (`created_at` not null default now()) |
| `deleted_by` | `text check (deleted_by in ('author','admin'))` |

인덱스: `post (created_at desc) where deleted_at is null`, `post (author_id)`.

**`post_view`** — 조회수(BOARD-03: 사람마다 한 번, 작성자 제외): `post_id uuid references post on delete cascade`, `user_id text references member on delete cascade`, `viewed_at`, `primary key (post_id, user_id)`. 조회수는 이 표의 개수예요.

**`comment`** — 타입 `Comment`

| 칼럼 | 타입·제약 |
|---|---|
| `id` | `uuid primary key default gen_random_uuid()` |
| `post_id` | `uuid not null references post(id)` |
| `parent_id` | `uuid references comment(id)` (대댓글. 한 단계만 — 서버가 답글의 답글을 부모 댓글로 붙임) |
| `author_id` | `text references member(user_id) on delete set null` |
| `as_admin` | `boolean not null default false` [사용자 결정, 2026-12-19] |
| `body` | `text not null check (char_length(body) between 1 and 1000)` |
| `created_at`, `updated_at`, `deleted_at`, `deleted_by` | post와 같음 |

인덱스: `comment (post_id, created_at)`, `comment (parent_id)`, `comment (author_id)`.

**`heart`** — 좋아요(BOARD-09): `user_id`, `target_type text check in ('post','comment')`, `target_id uuid`, `created_at`, `primary key (user_id, target_type, target_id)`, 인덱스 `(target_type, target_id)`. 화면의 `hearts["post:<id>"]` 모양은 어댑터가 만들어요(5.4절).

**`job`** — 타입 `Job`

| 칼럼 | 타입·제약 |
|---|---|
| `id` | `uuid primary key default gen_random_uuid()` |
| `platform` | `text not null check (platform in ('wanted','saramin','jobkorea','remember','rocketpunch','jumpit','company','etc'))` |
| `platform_etc` | `text` |
| `company` | `text not null check (char_length between 1 and 40)` |
| `title` | `text not null check (char_length between 2 and 100)` |
| `url` | `text not null check (char_length(url) <= 500 and url ~ '^https?://')` |
| `url_key` | `text not null unique` (표준 모양. **숨김·삭제한 것과도 겹치면 안 돼서** 부분 인덱스가 아닌 그냥 unique) |
| `role`, `career`, `domain`, `location` | `text not null default ''` (location ≤30) |
| `region` | `text not null default 'seoul' check in ('seoul','gyeonggi')` (017에서 추가. 목록의 지역 필터용) |
| `deadline` | `date` (null이면 상시) |
| `recruit_closed` | `boolean not null default false` |
| `content` | `text not null default '' check (char_length(content) <= 20000)` |
| `hidden` | `boolean not null default false` |
| `posted_at`, `collected_at` | `timestamptz not null default now()` |
| `posted_on` | `date` (010에서 추가. 원문 게시일, 모르면 null. `posted_at`(아하 등록 시각)과 달라요) |
| `image_urls` | `text[] not null default '{}'` (011에서 추가. 본문 그림의 원본 주소 0~10개. 파일은 저장하지 않아요. https·허용 호스트 검사는 서버) |
| `created_by` | `text references member(user_id) on delete set null` |
| `updated_at`, `deleted_at` | `timestamptz` |

인덱스: `job (deadline) where deleted_at is null and not hidden`, `job (platform, collected_at)`(수집 현황).

**`job_link`** (010, 추가 원문 링크 — 같은 공고가 다른 플랫폼에도 올라온 경우): `job_id uuid references job(id) on delete cascade`, `position smallint check (1~7)`, `platform`(job과 같은 8개), `platform_etc (≤20)`, `url (≤500, http/https)`, `url_key text not null unique`, `created_at`, 기본 키 `(job_id, position)`. 대표 링크는 `job.url`에 그대로 두고 추가 링크만 여기에 둬요. `job.url_key`와 `job_link.url_key` 사이의 중복은 표가 달라 unique로 막을 수 없어서, 서버가 채용 저장마다 `pg_advisory_xact_lock(hashtext('job_url_key'))`을 잡은 트랜잭션 안에서 두 표를 함께 확인해요.

**`news`** — 타입 `News`: `id`, `platform check in ('email','web','geeknews','etc')`, `platform_etc`, `category check in ('fintech','pm','dev')`, `outlet (1~30)`, `title (2~100)`, `summary (≤120)`, `url`, `url_key unique`, `content (≤20000)`, `published_at timestamptz not null`, `collected_at`, `hidden`, `external_id text unique`(긱뉴스 원본 ID, P1), `created_by`, `updated_at`, `deleted_at`. 인덱스 `news (published_at desc) where deleted_at is null and not hidden`.

**`scrap`** — 타입 `Scrap`: `user_id`, `target_type check in ('post','job','news')`, `target_id uuid`, `created_at`, `saved jsonb`(채용·소식은 스크랩할 때의 회사·제목·마감일·링크·매체 이름·분류·발행일. SPEC JOB-03·NEWS-04 "내려가도 마이페이지에 남음"), `primary key (user_id, target_type, target_id)`.

**`notif_read`** — 알림 읽음(NOTI-03): `user_id`, `key text check (char_length(key) <= 80)`, `read_at`, `primary key (user_id, key)`. 키는 프로토타입과 같은 모양(`comment:<id>`, `job:<id>:<단계>`). 알림 자체는 저장하지 않아요(PRD 12절 31번 (가)).

### 3.3 화면 타입(`src/mock/types.ts`)에서 바뀌는 것 [사용자 결정, 2026-12-19]

- `User`에 `type?: 'MANAGER' | 'INSTRUCTOR' | 'STUDENT'`(등록 전에는 없음)와 `role: 'MEMBER' | 'ADMIN'`을 더해요. `isAdmin`은 남기고 `role === 'ADMIN'`으로 맞춰요.
- `Profile`의 수강생 항목(`goal`, `prevJobs`, `prevDomains`, `wantJobs`, `wantDomains`, `gender`, `sido`, `sigungu`와 `…Etc`)을 **선택 칸**으로 바꿔요. 수강생인지에 따라 채워져 있는지는 `user.type`으로 판단해요. 수강생 카드·필터 코드가 이 칸을 읽는 곳은 `type === 'STUDENT'`일 때만 읽게 해요.
- `Post.asAdmin?`, `Comment.asAdmin?`.

---

## 4. API 목록

공통: 응답은 JSON, 오류는 `{ error: { code, message } }`(참고 구현 `http.ts`). 화면은 `code`로만 판단해요. 입력은 모두 **zod**로 검사하고 실패하면 400 `bad_request`(어느 칸인지 `field`를 함께). 권한 약어: 공개 / 로그인 / 동의 / 등록(프로필 등록) / 본인 / ADMIN.

### 4.1 인증·내 정보

| 메서드·경로 | 권한 | 입력(zod) | 응답 |
|---|---|---|---|
| `POST /api/auth/sign-in/social` | 공개 | `{ provider: 'google' }` | `{ url }`(구글로 이동) |
| `GET /api/auth/callback/google` | 공개 | (구글이 붙임) | 302 → `/#/login` 또는 `/?error=` |
| `POST /api/auth/sign-out` | 로그인 | — | 200 |
| `GET /api/health` | 공개 | — | `{ ok: true }` |
| `GET /api/bootstrap` | 공개(로그인하면 더 많이) | — | 4.3절 |
| `POST /api/me/consent` | 로그인 | `{ termsVersion: string(1~20) }` | `{ me }` |
| `PUT /api/me/profile` | 동의 | 아래 | `{ me }` |
| `POST /api/notifications/read` | 로그인 | `{ keys: string(1~80)[] (1~200개) }` | 204 |

`PUT /api/me/profile` 입력 — **유형별로 모양이 다른 zod `discriminatedUnion('type', …)`** [사용자 결정, 2026-12-19]

- 공통: `type`(`MANAGER`·`INSTRUCTOR`·`STUDENT`) · `name`(trim 1~20, 줄바꿈 없음) · `status`(0~50) · `photo?`: `data:image/(jpeg|webp);base64,…` 문자열.
- `type: 'STUDENT'`일 때만 더 받는 칸: `goal` enum · `prevJobs`(1개 이상, 코드 목록 안, `none`이면 다른 것과 함께 못 씀) · `prevJobEtc?` · `prevDomains` · `prevDomainEtc?` · `wantJobs`(1개 이상, `none` 불가) · `wantJobEtc?` · `wantDomains` · `wantDomainEtc?` · `sido`·`sigungu`(REGIONS 목록 안, 둘 다 필수) · `gender` enum.
- `MANAGER`·`INSTRUCTOR`일 때 수강생 칸이 같이 오면 400(엉뚱한 값이 저장되지 않게 `strict`).
- **유형은 첫 등록 때만 정해져요.** 이미 유형이 있는 사람이 다른 `type`을 보내면 409 `type_locked`(유형 변경은 관리자만, 4.5절). 같은 유형이면 그대로 저장.
- 예외: 관리자가 유형을 수강생으로 바꿔 수강생 항목이 비어 있는 사람은 `type: 'STUDENT'` + 수강생 칸으로 채워 다시 등록 상태가 돼요(2.6절).
- 사진: 처음 등록할 때는 필수(없으면 400 `field: photo`), 수정할 때 빠지면 기존 사진 유지. 등록·수정을 한 주소로 처리해요(행이 없으면 등록). `profile`·`student_profile`·`profile_photo`·`member.type`을 한 트랜잭션에서 저장해요.

### 4.2 게시판

| 메서드·경로 | 권한 | 입력(zod) | 응답 |
|---|---|---|---|
| `POST /api/posts` | 등록 | `{ category, title(2~100, 줄바꿈 없음), body(html ≤30000), asAdmin?: boolean }` — `asAdmin`은 ADMIN만 | `{ post }` |
| `PUT /api/posts/:id` | 본인(관리자 모드 글은 ADMIN) | `{ category, title, body }` | `{ post }` |
| `DELETE /api/posts/:id` | 본인 + ADMIN | — | 204 (`deleted_by` 자동) |
| `POST /api/posts/:id/view` | 로그인(미등록 포함) | — | `{ views }` (작성자·이미 본 사람은 그대로) |
| `POST /api/posts/:id/comments` | 등록 | `{ body(1~1000), parentId?: uuid, asAdmin?: boolean }` — `asAdmin`은 ADMIN만 | `{ comment }` |
| `PUT /api/comments/:id` | 본인(관리자로 쓴 댓글은 ADMIN) | `{ body }` | `{ comment }` |
| `DELETE /api/comments/:id` | 본인 + ADMIN | — | 204 |
| `PUT /api/hearts` | 등록 | `{ targetType: 'post'\|'comment', targetId: uuid, on: boolean }` | `{ on, count }` |
| `PUT /api/scraps` | 등록 | `{ targetType: 'post'\|'job'\|'news', targetId: uuid, on: boolean }` | `{ on }` |

- 게시글 본문: 서버가 `sanitize.ts`로 정리한 뒤, 태그를 뺀 글자가 1~10,000자인지 세요(정리 뒤 0자면 400 `field: body`). 
- 좋아요·스크랩은 "뒤집기"가 아니라 **원하는 상태(`on`)를 보내요.** 두 번 눌러도 결과가 같아요(멱등).
- 답글: `parentId`가 답글이면 서버가 그 부모(최상위 댓글)로 바꿔 붙여요(BOARD-07 한 단계). 부모가 지워졌으면 409 `parent_deleted`. 지워진 댓글에는 좋아요 409.
- 중복 제출(SPEC 3절): 같은 사람이 같은 제목·본문(또는 같은 댓글)을 10초 안에 다시 보내면 새로 만들지 않고 앞의 것을 돌려줘요.
- 없는 글·지워진 글: 404 `not_found` / 410 `deleted`.

### 4.3 `GET /api/bootstrap` — 화면이 쓰는 데이터 한 번에

화면은 지금처럼 `Db` 모양 하나를 들고 selector로 그려요(5절). 서버는 **보는 사람의 상태(SPEC 2.2)에 맞게 거른 `Db`** 를 돌려줘요. 30명 규모라 한 번에 보내도 작아요(글 100개·댓글 300개·공고 200개 기준 압축 전 약 300KB, gzip 약 60KB 추정).

응답: `{ me: Me | null, db: LiveDb }` — `me`는 `{ id, googleName, role, type, status, consentedAt, tone, profile?, notifRead: string[](최근 500개) }`.

| 데이터 | 비로그인 | 로그인·미등록 | 등록 | ADMIN |
|---|---|---|---|---|
| `posts` | 제목·카테고리·날짜·조회수·좋아요 수·댓글 수만. **본문 없음, 작성자 없음** | 본문 포함 | 같음 | 같음 |
| `comments` | 댓글 수 계산용 껍데기(`id, postId, parentId, createdAt, deletedAt`)만 | 전부 | 전부 | 전부 |
| `users` | 없음 | 이름·`isAdmin`만(유형·사진·카드 항목 없음) | 등록한 회원 전부의 **유형 + 유형별 카드 항목**(매니저·강사: 이름·상태 메시지, 수강생: 지금 카드 항목 전부) + 사진 주소. **ADMIN도 자기 유형으로 들어감** | + `role`, `status`, `consentedAt`, `joinedAt`(회원 관리), 미등록 회원 포함 |
| `hearts` | 개수만 | 개수 + 내가 눌렀는지 | 같음 | 같음 |
| `scraps` | 없음 | 없음 | 내 것만(+ `saved`) | 내 것만 |
| `jobs` | **없음(잠금)** | 게시 중만, `content` 제외 | 같음 | 숨김 포함 + 등록 시각 |
| `news` | 게시 중만, `content` 제외 | 같음 | 같음 | 숨김 포함 |
| `sources` | `[]` (긱뉴스는 P1) | 같음 | 같음 | 같음 |

- 회원 목록의 섹션 나누기(매니저·강사 / 수강생)는 화면 selector가 `type`으로 해요(5.1절). 서버는 섹션을 따로 만들지 않아요. [사용자 결정, 2026-12-19]
- **이메일은 어떤 응답에도 넣지 않아요**(관리자에게도. 프로토타입 회원 관리 화면도 이메일 칸이 없어요).
- 관리자 모드 글·댓글의 `authorId`는 쓴 사람 본인에게만 채우고 나머지는 `null` + `asAdmin: true`(2.5절).
- 정지·탈퇴 회원은 `users`에서 빠지고(ADMIN 보기 제외), 그 사람 글은 남아요.
- 숨김·삭제된 채용·소식은 수강생 응답에서 빠지지만, 내가 스크랩한 것은 `scraps[].saved`로 마이페이지에 남아요.

### 4.4 채용·소식 상세, 사진

| 메서드·경로 | 권한 | 응답 |
|---|---|---|
| `GET /api/jobs/:id` | 로그인(미등록 포함) | `{ job }`(`content` 포함). 숨김은 ADMIN만, 나머지 404 |
| `GET /api/news/:id` | 공개 | `{ news }`(`content` 포함). 숨김은 ADMIN만, 보관 기간 지난 것 404 |
| `GET /api/photos/:userId` | 등록 | 이미지 바이트(7절). 미등록 403, 비로그인 401 |

### 4.5 관리자 (`/api/admin/*`, ADMIN만, 아니면 404)

| 메서드·경로 | 입력(zod) | 응답 |
|---|---|---|
| `POST /api/admin/jobs` | ADMIN-01 표 그대로: `platform`, `platformEtc?`(etc일 때 필수 1~20), `company(1~40)`, `title(2~100)`, `url(http/https, ≤500)`, `role?`, `career?`(SPEC 8.3 경력. "경력 6년 이상" 같은 원문 표기는 `6년↑`로 줄여 저장하고, 알아볼 수 없으면 `check`), `location?(≤30)`, `region?('seoul'·'gyeonggi', 등록에서 빼면 seoul, 수정에서 빼면 그대로)`, `deadline?(YYYY-MM-DD)`, `postedOn?(YYYY-MM-DD 또는 '')`, `domain?`, `links?([{ platform, platformEtc?, url }] 0~7개, 대표·서로와 같으면 400 field links)`, `content(0~20000)`, `imageUrls?`(0~10개, https·허용 호스트만, `src/lib/imageUrls.ts`. PUT에서 빼면 그대로), `imageOnly?`(받기만 하고 버려요), `hidden`. 자세한 예: `app/.local-data/jobs-collect/UPLOAD-API.md` | `{ job }`(`links` 배열·`postedOn?` 포함) / 409 `duplicate_url` + `{ id, field }`(`field`: `url` 또는 `links.N`, 어떤 공고의 대표·추가 링크와 겹쳐도) |
| `PUT /api/admin/jobs/:id` | 같음(등록 시각은 그대로). `links`·`postedOn`을 빼면 그대로 두고, `links: []`·`postedOn: ''`이면 비워요 | `{ job }` |
| `PUT /api/admin/jobs/:id/hidden` | `{ hidden: boolean }` | `{ job }` |
| `DELETE /api/admin/jobs/:id` | — | 204(`deleted_at`) |
| `POST /api/admin/news` · `PUT /api/admin/news/:id` | ADMIN-02 표: `platform`(geeknews 불가), `platformEtc?`, `category`, `outlet(1~30)`, `title(2~100)`, `url`, `publishedAt(날짜)`, `summary?(≤120)`, `content(0~20000)`, `hidden` | `{ news }` / 409 |
| `PUT /api/admin/news/:id/hidden` · `DELETE /api/admin/news/:id` | 위와 같음. 긱뉴스 글은 수정·삭제 409, 숨김만 | |
| `PUT /api/admin/users/:id` | `{ status?: 'active'\|'suspended', type?: 'MANAGER'\|'INSTRUCTOR'\|'STUDENT', role?: 'MEMBER'\|'ADMIN' }` (하나 이상) [사용자 결정, 2026-12-19: 유형·역할 변경 추가] | `{ user }` |
| (P1) `POST /api/admin/geeknews/read` | — | `{ count }` / 429(10분) |

`PUT /api/admin/users/:id` 규칙:
- **정지:** ADMIN·자기 자신은 409. 정지하면 그 사람 세션을 모두 지워요.
- **유형 변경:** 프로필을 등록한 사람만(미등록이면 409, 본인이 처음 고르게 둬요). 수강생 → 매니저·강사는 수강생 항목을 남겨 두고, 매니저·강사 → 수강생인데 수강생 항목이 없으면 그 사람은 미등록 상태가 돼요(2.6절).
- **역할 변경:** 자기 자신을 MEMBER로 내리기 409, 마지막 ADMIN을 내리기 409(관리자 0명 방지). 정지된 사람은 ADMIN으로 올릴 수 없어요(409).
- 회원 관리 화면(SCR-ADMIN-05)에 **유형·역할 칸과 바꾸기 선택**을 더해요(9절 F1b).

그 밖:
- 관리자 모드로 글쓰기는 따로 관리자 주소를 두지 않고 `POST /api/posts`의 `asAdmin: true`를 써요(권한은 서버가 role로 확인).
- 수집 현황(ADMIN-05)의 플랫폼별 건수·마지막 등록 시각은 화면이 bootstrap의 `jobs`·`news`(ADMIN은 숨김 포함)에서 지금처럼 계산해요. 별도 API가 없어요.
- 원문 링크 표준 모양(`urlKey.ts`): 소문자 호스트, `utm_*`·`fbclid`·`gclid` 등 꼬리표 제거, 끝 `/` 정리(CONTENT-SOURCES 2.4의 규칙을 그대로 코드로).

### 4.6 레이트 리밋

| 대상 | 제한 | 방법 |
|---|---|---|
| 로그인 주소 | Better Auth 기본값. 단 로그인 시작(`/sign-in/social`)은 같은 IP 1분 60번(교실 동시 로그인, SECURITY-REVIEW M2) | `rateLimit` 표(DB). 서버 함수끼리 메모리를 나누지 않아서 DB에 세요. `customRules`로 로그인 시작만 풀어요 |
| 글쓰기 | 한 사람 1시간 20개 | 저장 전 `post` 개수 조회 → 429 `too_many` |
| 로그인한 사람의 `GET /api/bootstrap`·`/api/news/:id` | 사람마다 1분 60번(두 주소가 한 통, 가입 동의 전 포함) → 429 `too_many` | `app_rate` 표(007)(SECURITY-REVIEW R-1) |
| 댓글 | 한 사람 1시간 60개 | `comment` 개수 조회 |
| 프로필 저장 | 한 사람 1시간 20번 → 429 `too_many` | `app_rate` 표(007)에 저장할 때만 세요(사진 처리 부담 방지, SECURITY-REVIEW L3) |
| `/api` 전체 | IP마다 1분 300번 | Vercel 방화벽 규칙(참고 구현이 쓴 방식. **새 프로젝트의 Hobby 요금제에서 규칙을 만들 수 있는지 확인 필요**) |
| 비로그인 `GET /api/bootstrap`·`/api/news/:id` | IP마다 1분 120번(두 주소가 한 통) → 429 `too_many` | 앱 안 `app_rate` 표(007). IP는 Better Auth와 같은 방식(`getIP`)으로 읽고, 못 읽으면 세지 않아요(SECURITY-REVIEW M3) |

---

## 5. 프론트 연결 방식

### 5.1 원칙: 화면은 그대로, 저장소만 둘

지금 화면은 `useStore()`에서 `db`를 받아 `selectors.ts`로 그리고, `update((d) => 순수함수(d, …))`로 바꿔요. 이 구조를 살려요.

- **읽기는 그대로:** 실제 모드에서도 `db`는 같은 `Db` 모양이에요(bootstrap 응답을 어댑터가 바꿔 넣음). 그래서 `selectors.ts`, 쪽 번호, 정렬, 홈 카드, 알림 계산(`lib/notifications.ts`의 `computeNotifications`)이 **바뀌지 않아요**. 회원 목록 섹션은 데모·실제 공통으로 `selectors.ts`에 `memberSections(db, meId)` → `{ staff: User[] /* 매니저·강사 */, students: User[] }`를 더해 만들어요(F1b, 데모 단계에서 먼저 만듦). [사용자 결정, 2026-12-19]
- **쓰기만 바꿔요:** `update((d) => toggleHeart(d, …))`처럼 화면이 순수 함수를 직접 부르는 곳(약 25곳, 12개 파일)을 이름 있는 동작 `act.toggleHeart(…)`로 바꿔요. 한 곳당 한두 줄이에요.

```ts
// src/store/types.ts (새 파일) — 두 저장소가 같은 모양을 지켜요
interface Store {
  db: Db; me: User | undefined; state: DemoState     // 지금과 같음
  mode: 'demo' | 'live'
  status: 'loading' | 'ready' | 'error'                // live만 의미 있음. demo는 늘 ready
  act: Actions
  notifRead: Set<string>
}
interface Actions {
  signIn(next: string): Promise<void>; signOut(): Promise<void>
  consent(): Promise<void>; saveProfile(p: ProfileInput /* type별 모양 */): Promise<void>
  createPost(i: PostInput & { asAdmin?: boolean }): Promise<string>  // 새 글 id
  updatePost(id: string, i: PostInput): Promise<void>; deletePost(id: string): Promise<void>
  viewPost(id: string): void
  addComment(postId: string, body: string, parentId?: string, asAdmin?: boolean): Promise<void>
  editComment(id: string, body: string): Promise<void>; deleteComment(id: string): Promise<void>
  setHeart(key: string, on: boolean): Promise<void>
  setScrap(type: 'post' | 'job' | 'news', id: string, on: boolean): Promise<void>
  loadJob(id: string): Promise<void>; loadNews(id: string): Promise<void>   // 상세 본문(content)
  saveJob(i: JobInput, id?: string): Promise<void>; deleteJob(id: string): Promise<void>; setJobHidden(id: string, h: boolean): Promise<void>
  saveNews(i: NewsInput, id?: string): Promise<void>; deleteNews(id: string): Promise<void>; setNewsHidden(id: string, h: boolean): Promise<void>
  updateUser(id: string, change: { status?: 'active' | 'suspended'; type?: UserType; role?: Role }): Promise<void>
  markRead(keys: string[]): void
  // 데모 전용(실제 모드에서는 없음): setDemo, loginAsNewcomer, resetAll, loginAs(id)
}
```

- `src/store/DemoStore.tsx`: 지금 `AppStore.tsx` 내용을 옮기고, `act`의 각 함수는 지금의 `actions.ts` 순수 함수 + `update`로 만들어요(즉시 끝나는 Promise). 데모 동작은 **F1b가 끝난 시점과 한 글자도 바뀌지 않는 것**이 완료 조건이에요.
- `src/live/LiveStore.tsx`: 처음에 `GET /api/bootstrap`, 결과를 `adapter.ts`로 `Db`로 바꿔 들고 있어요. `act`는 서버를 부른 뒤 갱신해요(5.3절).
- `src/store/AppStore.tsx`: `import.meta.env.VITE_APP_MODE === 'live'`면 `LiveStoreProvider`, 아니면 `DemoStoreProvider`를 내보내요. 빌드할 때 값이 박혀서 데모 빌드에는 서버를 부르는 길이 생기지 않아요. `useStore()` 이름은 그대로예요.
- `src/live/api.ts`: 서버를 부르는 유일한 길(참고 구현 `src/api.ts` 방식). `credentials: 'same-origin'`, JSON, `X-User-Id`, 20초 시간 제한, 실패는 모두 `ApiError(code)`. 401이면 "다시 로그인해 주세요" → 로그인 화면 → 원래 주소(SPEC 3절), JSON이 아닌 500(서버가 켜지지 못함)도 `server_error`로 바꿔 화면이 멈추지 않게 해요.

### 5.2 모드별로 다르게 보이는 것

| | 데모 | 실제 |
|---|---|---|
| 맨 위 "프로토타입" 띠, 데모 상태 전환 버튼(`DemoBar`) | 있음 | 없음 |
| 로그인 화면의 "수강생으로 바로 보기" 같은 데모 버튼 | 있음 | 없음, [Google로 계속하기]만 |
| 탭 제목 "아하 · 프로토타입" | 그대로 | "아하" |
| `index.html` 설명 문구(가짜 데이터 안내) | 그대로 | 빌드 때 바꿈 |
| 처음 화면이 그려지기 전 | 바로 | bootstrap이 올 때까지 뼈대(로딩) 화면, 실패하면 "연결하지 못했어요" + [다시 시도] |
| 이용 통계(GA4·Amplitude) [사용자 결정, 2026-12-19] | **꺼짐**(스크립트도 안 불러옴) | **켜짐**(5.5절) |

회원 유형·관리자 모드 화면(프로필 유형 선택, 섹션 나눈 회원 목록, [관리자로 글쓰기], 댓글의 [내 이름 ▾ / 관리자])은 **데모와 실제가 똑같이** 보여요(F1·F1b에서 데모에 먼저 만들어요).

### 5.3 갱신 방식과 낙관적 갱신

- **낙관적 갱신(먼저 화면을 바꾸고 나중에 저장):** 좋아요·스크랩·조회수·알림 읽음만. 지금 순수 함수(`toggleHeart`, `toggleScrap`, `viewPost`)로 화면을 먼저 바꾸고, 서버가 실패하면 되돌리고 토스트(SPEC BOARD-09 "누르면 바로 반영, 실패하면 되돌림").
- **나머지(글·댓글·프로필·관리자 등록·회원 관리)는 서버 성공을 기다린 뒤** `bootstrap`을 다시 불러 통째로 바꿔요. 저장 버튼은 요청 중 비활성화(SPEC 3절 중복 제출). 부분 갱신 코드를 따로 만들지 않아 버그가 적어요(규모가 작아 다시 불러도 빨라요).
- **새 글·댓글 보기:** 창이 다시 보일 때(`visibilitychange`)와 보이는 동안 60초마다 bootstrap을 다시 불러요. 알림 배지도 이때 바뀌어요.
- 화면에서 바뀌는 곳: `await`를 붙이고 실패 토스트를 더하는 정도. 예) `Write.tsx`는 `const id = await act.createPost(input); navigate('/board/' + id)`.
- 상세 본문: `JobDetail`·`NewsDetail`이 처음 열릴 때 `act.loadJob(id)`/`loadNews(id)`로 `content`를 받아 `db`에 끼워 넣어요(데모에서는 아무것도 안 함). 그동안 본문 자리는 뼈대.
- 알림 읽음: `NotificationCenter.tsx`가 `lib/notifications.ts`의 `loadRead/saveRead`(localStorage) 대신 `store.notifRead`·`act.markRead`를 써요. 데모 구현은 지금의 localStorage 함수를 그대로 감싸요.

### 5.4 어댑터(`src/live/adapter.ts`)가 맞추는 것

- 서버의 좋아요 `{ count, mine }` → 화면의 `hearts["post:<id>"]` 배열(내가 눌렀으면 내 ID + 나머지는 빈 자리 채움). `heartsOf(db,key).length`와 `.includes(me.id)`가 그대로 맞아요.
- 미등록 보는 사람에게 온 이름만 있는 회원 → `profile`에 이름만 넣고 `photo: ''`(아바타가 이름 첫 글자로 보임, 지금 `Avatar` 동작).
- 사진 → `profile.photo = "/api/photos/<id>?v=<수정 시각>"`. `<img src>`라 데모의 dataURL과 같은 칸을 써요.
- 회원 `type`·`role` → 화면 `User.type`·`User.role`·`User.isAdmin`.
- 관리자 모드 글·댓글 → `authorId`가 없으면 화면이 `asAdmin`을 보고 "관리자"로 그려요(2.5절, F1에서 데모와 같이 만듦).

### 5.5 이용 통계 연결 (ANL-01, GA4 + Amplitude) [사용자 결정, 2026-12-19]

이번 1차 범위에 넣어요. 무엇을 보낼지는 [ANALYTICS.md](ANALYTICS.md)가 정본이고, 여기서는 **어디에 어떻게 붙일지**만 정해요. 화면 쪽만 건드리고 서버 코드는 바꾸지 않아요.

- **보내는 곳은 한 파일:** `src/lib/analytics.ts`가 `track(이름, 속성)`, `pageView(screenId)`, `identify(me)`, `reset()`을 내보내고, 안에서 GA4와 Amplitude에 같은 이름·같은 속성으로 동시에 보내요(ANALYTICS 1절 1번, 10절 1번).
- **켜지는 조건(셋 다 맞을 때만):** `VITE_APP_MODE === 'live'` **그리고** `VITE_ANALYTICS_ENABLED === 'true'` **그리고** 키(`VITE_GA4_ID`·`VITE_AMPLITUDE_KEY`)가 있음. 하나라도 아니면 모든 함수가 아무것도 하지 않고, gtag.js·Amplitude SDK도 불러오지 않아요. 그래서 **데모 배포와 미리보기(Preview) 배포에서는 꺼져요**(둘 다 이 값들이 없음).
- **개인정보 막기(ANALYTICS 1절 2번, 10절 2번):** `analytics.ts` 안에 ANALYTICS 3·4·5절에 적힌 **속성 이름 허용 목록**을 두고 나머지 키는 버려요. 값도 코드 값만(문자열 100자, 사용자 속성 36자에서 자름). 이름·이메일·구글 ID·사진 주소·상태 메시지·성별·거주지·글·댓글·알림 문구는 허용 목록에 없어요. 사용자 ID는 **내부 회원 ID**(Better Auth가 만든 무작위 문자열)만 써요(ANALYTICS 6절).
- **도구 설정(ANALYTICS 10절 3~4번):** GA4는 `send_page_view: false`(우리가 `page_view`를 직접 보냄). Amplitude는 자동 수집 중 세션만 켜고 페이지뷰·클릭·폼 자동 수집은 꺼요, IP 수집 끄기 옵션은 설치 시점 공식 문서로 확인해 꺼요(확인 필요).
- **화면 이동:** 해시 주소가 바뀔 때 `page_view`를 한 번(라우터 구독 한 곳). `screen_id`는 주소 → IA 화면 ID 표(`analytics.ts` 안)로 바꿔요. 탭 제목에 이름·공고 제목이 들어가지 않는지 확인(ANALYTICS 11절).
- **사용자 식별:** `me`가 생기거나 프로필이 바뀌면 `identify(me)`(사용자 ID + ANALYTICS 5절 사용자 속성), 로그아웃이면 `reset()`. LiveStore에서 부르는 한 줄 훅 `useAnalyticsIdentity()`로 둬요.
  - 회원 유형이 생겨서(2.6절) 수강생 항목(`purpose`, `prev_job_main` 등)은 **수강생일 때만** 보내요. 추천: 사용자 속성 **`user_type`**(`manager`·`instructor`·`student`, 코드 값이라 개인정보 아님)을 더해 지표에서 수강생만 걸러요 — ANALYTICS 5절에 없는 속성이라 11.4절 "문서 반영 필요"에 적었어요. `is_admin`은 `role === 'ADMIN'`.
- **이벤트 넣기:** ANALYTICS 4절의 P0 이벤트를 각 화면에서 **서버 성공 뒤**(`await act.x()`가 끝난 다음 줄)에 보내요(ANALYTICS 1절 3번). 실패하면 보내지 않아요.
- **로컬에서 확인:** `pnpm dev:live`에 `.env.local`(커밋 안 함)로 Amplitude `aha-dev` 키와 `VITE_ANALYTICS_ENABLED=true`를 넣었을 때만 보내요. 기본은 꺼짐.

---

## 6. 보안

| 항목 | 방법 |
|---|---|
| 권한 검사 | 2.4절 순서를 `app.ts` 한곳에서. 화면이 버튼을 숨기는 것과 별개로 **모든 쓰기·회원 정보 요청은 서버가 다시 확인**(SPEC 2.2). 수정은 "본인"(관리자 모드 글·댓글은 ADMIN), 삭제는 "본인 + ADMIN". `asAdmin`·유형 변경·역할 변경은 서버가 role로 확인. 정지된 사람은 다음 요청부터 거절. 응답은 열을 하나씩 골라 새 객체로 만들고 DB 행을 그대로 내보내지 않음 |
| XSS — 게시글 본문 | **저장할 때 서버가 `sanitize-html`로 정리**, **보여 줄 때 화면이 DOMPurify로 한 번 더 정리**(지금 `lib/richtext.ts`). 허용 태그 `p br strong em s h2 h3 ul ol li blockquote pre code a hr`, 허용 속성 `a[href]`만, 링크는 `http`·`https`만(SPEC BOARD-04. 화면의 `mailto:` 허용은 서버 기준에 맞춰 빼요), `a`에는 서버·화면이 `target="_blank" rel="noopener noreferrer nofollow"`를 직접 붙임. `script`·`style`은 내용까지 삭제, 이미지 태그 삭제. 정리 규칙은 직접 만들지 않고 라이브러리 설정으로만 |
| XSS — 그 밖의 글 | 댓글·상태 메시지·채용/소식 원문 본문은 HTML로 해석하지 않고 React 글자로만 그려요(지금 `Linkify`, `Body`). `dangerouslySetInnerHTML`은 게시글 본문 한 곳뿐 |
| CSRF | 쿠키 `SameSite=Lax` + 모든 쓰기 요청의 `Origin === APP_URL` 글자 그대로 비교 + `Content-Type: application/json` 강제(폼 전송으로는 못 보냄). Better Auth는 자기 주소만 지켜 주므로 우리 주소의 검사를 빼면 안 돼요 |
| 계정 바뀜 | `X-User-Id` 불일치 409(2.4절 5번) |
| 레이트 리밋 | 4.6절 |
| 비밀 키 | 환경 변수에만. `VITE_`로 시작하는 이름에는 비밀 값을 절대 넣지 않음(브라우저에 공개). `.env.example`에 이름만. 서버가 켜질 때 없거나 모양이 틀린 변수는 **이름만** 로그에 남기고 멈춤(참고 구현 `env.ts`) |
| 로그 | 주소 종류·상태 코드·오류 종류만. 이메일·이름·글·쿠키·요청 본문은 남기지 않음 |
| 응답 헤더(`vercel.json`) | `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `X-Robots-Tag: noindex, nofollow`(ETC-03), `Content-Security-Policy: frame-ancestors 'none'; img-src 'self' data: blob:`(+ 채용 그림 공고의 허용 호스트, CONTENT-SOURCES 3.6.1) + `public/robots.txt` 수집 거부. 분석 도구를 켜므로 GA4가 이미지 요청으로 보내는 경우를 위해 `img-src`에 Google Analytics 도메인을 더할지 **확인 필요**(`script-src`·`connect-src`는 지금 CSP에 없어 막히지 않아요) [사용자 결정, 2026-12-19] |
| 개인정보 | 응답에 이메일 없음. 사진은 등록 회원에게만. 구글 토큰 저장 안 함. 매니저·강사는 성별·거주지 등 수강생 항목을 아예 받지 않음. 분석 도구에는 속성 허용 목록만 통과(5.5절), 이름·이메일·성별·거주지·사진·글 내용 안 보냄(ANALYTICS 1절). Amplitude **Secret Key는 어디에도 넣지 않음**(API Key만, 공개 값) |

---

## 7. 프로필 사진

사진은 **필수**예요(PRD 8절, SPEC PROF-01, 사용자 결정 2026-12-19). 매니저·강사도 필수예요(2.6절). 그래서 저장소가 필요해요.

**추천: DB(`profile_photo` 표의 `bytea`)에 저장하고 서버가 권한을 확인해 내보내요.**

- 화면이 이미 가운데를 잘라 **256×256 JPEG**(품질 0.85)로 줄여요(`lib/photo.ts`). 한 장 20~40KB라 30명이면 약 1MB예요. Neon 무료 용량(0.5GB 안팎, 확인 필요)에 비해 아주 작아요.
- PRD 12절 29번 추천안 "로그인한 회원에게만 보이게(비공개 저장소 + 서명 주소)"를 **서명 주소 없이** 더 간단하게 이뤄요: `GET /api/photos/:userId`가 세션을 보고 등록 회원에게만 바이트를 줘요. 공개 주소가 아예 없어요.
- Vercel Blob 저장소를 만들고 연결하는 계정 작업, 서명 주소 코드, 고아 파일 정리가 모두 필요 없어요.
- **서버 검사:** dataURL을 풀어 **200KB 이하**, 바이트로 JPEG·WebP인지와 **가로세로 256×256**인지 확인(참고 구현 `server/readImage.ts`를 복사해 씀. 파일 이름·브라우저가 보낸 종류는 믿지 않음). 원본(5MB까지)은 서버로 오지 않아요. 5MB·이미지 아님 검사는 지금처럼 화면이 해요.
- **내보내기:** `Content-Type`은 저장한 값, `Cache-Control: private, max-age=604800`, 주소에 `?v=<수정 시각>`을 붙여 바꾸면 새로 받아요. `X-Content-Type-Options: nosniff`.
- 같은 사람이 바꾸면 덮어써요(SPEC "회원 ID로 덮어씀"과 같은 효과).
- **대안:** Vercel Blob 비공개 저장소(참고 구현 `fileStore.ts`). 사진이 많아지거나 크기가 커질 때로 미뤄요.

---

## 8. 로컬 개발, 테스트, 검증

### 8.1 로컬 개발 (키 없이)

```text
pnpm install
pnpm dev:server   # 서버 8797 + PGlite 8798, .local-data/에 DB 보관, 마이그레이션 자동 적용, 가짜 구글
pnpm dev:live     # VITE_APP_MODE=live 로 화면 5192, /api·/dev를 8797로 넘김(vite proxy)
pnpm dev          # 지금처럼 데모 모드(5190)
```

- 참고 구현 `server/dev.ts`를 줄여 가져와요(초대·메일·토스·소식 부분 삭제). 구글 대신 **가짜 구글**(`fakeGoogle.ts`)이 답해서, 로그인 버튼을 누르면 "가짜 구글 로그인" 화면에서 이메일을 적고 들어가요. 그 뒤는 실제와 같은 길(Better Auth, 회원 행 생성, role 판정)을 지나요.
- 로컬의 `ADMIN_EMAILS`는 `admin@example.com`으로 고정돼 있어 이 이메일로 들어가면 ADMIN이에요. 다른 사람 테스트는 `member01@example.com`처럼 아무 `@example.com` 주소(유형은 프로필 등록 화면에서 골라요).
- `pnpm dev:seed`(선택): 로컬 DB에 테스트 회원(매니저·강사·수강생 섞어서)·글·공고를 넣어 화면 확인을 빠르게(데모 더미 `src/mock`을 재사용). 실제 DB에는 쓰지 않아요.
- `pnpm dev:reset`: `.local-data/`를 지우고 처음부터(직접 폴더를 지우지 않게 스크립트로).

### 8.2 서버 API 테스트 (최소 목록)

`vitest` 서버 프로젝트, 파일마다 메모리 PGlite + 마이그레이션 + 가짜 구글(참고 구현 `tests/server/helpers.ts` 방식). 각 워커가 자기 파일만 만들어요(9절).

| 파일 | 확인할 것 |
|---|---|
| `app.test.ts` | `/api/health` 200, 없는 주소 JSON 404, 다른 `Origin`·`Origin` 없음·JSON 아닌 본문 403, 본문 크기 413 |
| `auth.test.ts` | 가짜 구글로 가입하면 회원 행 생성(유형 없음) · `ADMIN_EMAILS` 이메일은 ADMIN, 아니면 MEMBER · 두 번째 로그인과 환경 변수 변경으로 역할이 안 바뀜 · 확인 안 된 이메일 거절 · 정지된 사람 재로그인 거절 · `account` 토큰 칸이 비어 있음 · 동의 전에는 consent·bootstrap·로그아웃만 |
| `bootstrap.test.ts` | 네 상태(비·미·등·ADMIN)별 2.2 표대로 걸러짐 · 비로그인 응답에 본문·작성자·회원·채용 없음 · **응답 글자 어디에도 이메일(`@`) 없음** · 관리자 모드 글의 `authorId`가 남에게 `null`, 쓴 사람에게만 채워짐 · **매니저·강사 회원에는 수강생 항목 키가 아예 없음** · **ADMIN 계정이 자기 유형으로 회원 목록에 들어 있음** |
| `profile.test.ts` | 수강생: 사진·성별·지역 없이 첫 등록 400 · 목록에 없는 코드 400 · `none`과 다른 직무 함께 400 · **매니저·강사: 사진·이름만으로 등록 성공, 사진 없으면 400, 수강생 칸을 같이 보내면 400** · **등록 뒤 다른 `type`으로 저장 409 `type_locked`** · 유형 없는 첫 저장 400 · 사진이 JPEG/WebP 아님·256 아님 400, 200KB 넘음 400/413 · 수정 때 사진 빼면 유지 · 사진 주소: 비로그인 401, 미등록 403, 등록 200 |
| `posts.test.ts` | 미등록 글쓰기 403 `needs_profile` · `<script>`·`onclick`·`javascript:` 링크·`<img>` 제거 · 태그 뺀 5,001자 400 · 10초 안 같은 글 한 번만 · 남의 글 수정 403, ADMIN의 남의 일반 글 수정 403·삭제 성공 · 일반 회원 `asAdmin: true` 403 · ADMIN의 관리자 모드 글을 다른 ADMIN이 수정 가능 · 매니저·강사(MEMBER)도 글쓰기 가능 · 1시간 21번째 글 429 |
| `comments.test.ts` | 답글의 답글은 부모 댓글로 붙음 · 지운 댓글에 답글 409 · 지운 댓글 좋아요 409 · 일반 회원 `asAdmin: true` 403 · 관리자로 쓴 댓글에 답글 → 쓴 ADMIN의 알림 계산에 잡히는 데이터(authorId 본인에게만) |
| `reactions.test.ts` | 좋아요·스크랩 `on` 두 번 보내도 한 행 · 조회수: 같은 사람 두 번 1, 작성자 0 · 채용 스크랩에 `saved` 저장, 공고 숨김 뒤에도 마이페이지 데이터 남음 |
| `admin.test.ts` | 일반 회원·미등록·비로그인으로 **모든 관리자 주소** 404 · 같은 원문 링크(꼬리표만 다름, 숨김·삭제된 것 포함) 409 · 숨김·다시 보이기 · 긱뉴스 글 수정·삭제 409 · 정지하면 그 사람 다음 요청 거절 · ADMIN·자기 자신 정지 409 · **유형 변경(수강생→강사→수강생, 수강생 항목 보존) · 수강생 항목 없는 사람을 수강생으로 바꾸면 미등록 상태 · 미등록 회원 유형 변경 409 · 역할 올리기·내리기, 자기 자신 내리기 409, 마지막 ADMIN 내리기 409** |
| `notifications.test.ts` | 읽음 키 저장은 내 것만, 201개 이상 400, 다른 사람 bootstrap에 안 섞임 |
| `migrations.test.ts` | 두 번 실행해도 같은 결과 · 001이 참고 구현의 Better Auth 표와 같음 · `student_profile` 없이 수강생 칸 저장 불가(표 제약) |
| `src/lib/analytics.test.ts`(화면 쪽 vitest) [사용자 결정, 2026-12-19] | 데모 모드·`VITE_ANALYTICS_ENABLED` 아님·키 없음이면 아무것도 안 보내고 스크립트도 안 불러옴 · 허용 목록에 없는 키(`name`, `email`, `gender`, `body` 등)는 버려짐 · 값 길이 자르기 · 매니저·강사의 `identify`에 수강생 속성 없음 · `reset()` 뒤 사용자 ID 없음 |

모든 단계 공통 통과 조건: `pnpm typecheck && pnpm test && pnpm build`(데모·실제 두 모드 모두 빌드).

### 8.3 검증 (ego 브라우저로 실제 버전 확인 시나리오)

코디네이터가 ego 브라우저로 해요(Chrome·Playwright는 쓰지 않아요). 먼저 로컬(가짜 구글)에서 한 번, 배포 뒤 실제 구글로 한 번 같은 순서로 해요.

1. **비로그인:** 홈에 로그인 카드, 채용 카드는 흐린 줄+자물쇠 · 게시판 목록 작성자가 "수강생", 글 누르면 로그인 안내 · `/jobs`와 `/jobs/<id>`를 직접 쳐도 잠금 화면 · 소식 상세는 본문까지 열림, 스크랩 누르면 로그인 안내 · `/#/admin` 404 · 개발자 도구 네트워크에서 bootstrap 응답에 이름·이메일·본문 없음.
2. **처음 보는 구글 계정 A(수강생):** 로그인 → 가입 동의 → 프로필 등록에서 [수강생] 고름(사진 올리기, 성별·지역 빠지면 막힘) → 회원 목록 "수강생" 섹션에 내 카드(사진·성별·지역) → 글쓰기(굵게·제목·목록·링크, 사진 붙여넣기 막힘) → 상세에서 서식 그대로.
3. **계정 C(강사):** 프로필 등록에서 [강사] 고르면 사진·이름·상태 메시지 칸만 보임 → 등록 → 회원 목록 위 "매니저·강사" 섹션에 사진·이름·강사 배지·상태 메시지만 있는 카드 · 마이페이지 프로필 수정에서 유형을 바꿀 수 없음.
4. **계정 B(다른 브라우저 프로필):** A의 글에 댓글·좋아요·스크랩 → A 화면에서 60초 안(또는 창 다시 보기)에 종 배지 1 → 누르면 그 댓글로 이동·강조. C의 이름을 눌러 간단한 카드 창이 뜸.
5. **XSS:** B가 본문에 `<img src=x onerror=alert(1)>`, `javascript:` 링크를 붙여 넣고 저장 → 경고창 없음, 링크가 글자로만.
6. **ADMIN 계정:** 관리자 메뉴 보임 · 회원 목록의 **자기 유형 섹션에 내 카드가 있음** · [새 공고] 등록, 같은 링크 다시 등록 막힘, 숨김 → A 화면에서 사라짐 · 관리자 화면 [관리자로 글쓰기] → 게시판에 "관리자"로 보이고 이름 눌러도 카드 없음 · 일반 게시판 글쓰기 → 내 이름·카드 · 댓글창의 [내 이름 ▾ / 관리자] 선택(관리자 글에서는 기본 관리자) · B가 관리자 댓글에 답글 → ADMIN 종 알림 · 회원 관리에서 C의 유형을 매니저로 바꾸면 C 카드 배지가 바뀜 · B를 ADMIN으로 올렸다 내리기 · 테스트 계정 정지 → 그 계정 다음 동작에서 막힘, 다시 풀기.
7. **휴대폰 폭(375px):** 홈·게시판·글쓰기·프로필 등록(유형 선택 포함)·회원 목록 두 섹션·알림 시트가 깨지지 않음.
8. **데모 회귀:** `pnpm dev`(데모)와 배포된 데모 주소에서 상태 전환 버튼·localStorage 동작이 F1b 직후와 같음, `/api/health`가 404.
9. **새로고침·로그아웃:** 아무 화면에서 새로고침해도 로그인 유지, 로그아웃하면 홈, 30일 쿠키 속성(`HttpOnly`·`Secure`·`SameSite=Lax`).
10. **이용 통계** [사용자 결정, 2026-12-19]: ANALYTICS 11절 체크리스트 전부. 로컬은 Amplitude `aha-dev`로, 배포 뒤는 GA4 실시간·DebugView와 Amplitude `aha-prod` 사용자 조회로. 개발자 도구 네트워크 탭에서 GA4·Amplitude로 나가는 요청 본문에 이름·이메일·글 내용이 없는지 직접 봐요. 데모 주소에서는 두 도구로 가는 요청이 **하나도 없어야** 해요.

---

## 9. 단계별 작업 순서와 시간표

기준: 지금 **12-19(토) 02:00**, 마감 **12-21(월) 09:00**. 워커끼리 **서로 다른 파일**만 건드리게 나눴어요. ∥ 표시는 동시에 할 수 있는 일이에요. 회원 유형 결정으로 화면 준비 단계가 F1(관리자 모드) → **F1b(회원 유형)** 로 하나 늘었고, 이용 통계를 이번에 함께 하기로 해서 **N1(분석 모듈)·N2(이벤트 넣기)** 가 생겼어요. [사용자 결정, 2026-12-19]

```text
토 02:00 ── 계획 승인 ──┬── S0 서버 기반 ──┬── W1 회원·프로필(유형)·사진·bootstrap 조립 ─┐
                        │                   ├── W2 게시판 서버 ──────────────────────────┤
                        │                   ├── W3 채용·소식·관리자(회원 유형·역할)·알림 읽음 ┤
                        │                   └── N1 분석 모듈(새 파일만) ───────────────────┤
                        ├── F1 관리자 모드(데모) ── F1b 회원 유형(데모) ── F2 동작(act) 분리 ┤
                        └── A 계정 작업(코디네이터, 사용자 확인) ──────────────────────────┤
                                                                                            ▼
                              F3 LiveStore·API 연결 ── N2 이벤트 넣기 ── V 로컬 통합 검증 ── D 배포 ── 공개
```

**커밋·push 규칙** [사용자 결정, 2026-12-19]: 각 단계는 완료 조건을 통과하면 **그 단계가 건드린 파일만** 커밋하고 비공개 저장소로 push해요(기준점 `e8b56dd`는 이미 push됨). 동시에 도는 워커가 같은 작업 폴더를 쓰므로 `git add -A`·`git add .`는 쓰지 않고 파일 이름을 하나씩 적어요. **`.env`·`.env.*`(`.env.example` 빼고)·`.vercel/`·`.local-data/`·`.bkit/`은 절대 커밋하지 않아요.** 커밋 전에 `git status`와 `git diff --cached --name-only`로 이 파일들이 없는지 확인해요. 지금 루트 `.gitignore`는 `.env.*`·`.vercel`을 막고 있지만, `app/.gitignore`의 `.env*` 규칙은 `.env.example`까지 막아요 → S0에서 `app/.gitignore`에 `!.env.example`과 `.local-data/`를 더해요. 커밋 메시지는 한국어로, 단계 이름을 앞에 붙여요(예: `S0: 서버 기반과 마이그레이션 001~005`).

| 단계 | 시간(KST, 목표) | 담당·병렬 | 건드리는 파일 | 완료 조건 |
|---|---|---|---|---|
| **A** 계정 작업 | 토 09:00~12:00(사용자 깨어 있는 시간에) | 코디네이터 ∥ 모든 개발 단계 | 없음(10절) | 구글 OAuth 클라이언트·Vercel `aha-sesac`·Neon(싱가포르) 연결·**GA4 속성·웹 스트림, Amplitude 프로젝트**·환경 변수 입력 완료(값은 사용자만 앎) |
| **S0** 서버 기반 | 토 02:30~06:00 | 1명(순차, 다른 서버 단계·N1의 앞) | `package.json`(서버 의존성·`@amplitude/analytics-browser`·스크립트·engines — 이 파일은 S0만 고쳐요), `pnpm-lock.yaml`, `app/.gitignore`, `vercel.json`, `tsconfig.server.json`, `vite.config.ts`(proxy·포트), `.env.example`, `api/index.ts`, `server/{app,env,db,localDb,dev,fakeGoogle,http,guards,errorCode,transaction}.ts`, `server/load/*.ts`(빈 함수 모양), `server/routes/bootstrap.ts`(빈 조립), `scripts/*`, `migrations/001~005`(유형·역할·`student_profile`·`as_admin` 포함), `src/live/contract.ts`(API 응답 타입), `tests/server/{helpers,app,migrations}.test.ts`, `public/robots.txt` | `pnpm dev:server`로 `/api/health` 200 · 마이그레이션 두 번 OK · 데모 모드에서 `api/index.ts`가 설정 없이 404 앱 · `pnpm typecheck` · **커밋·push** |
| **F1** 관리자 모드(데모) | 토 02:30~05:30 | 1명 ∥ S0 | `src/mock/{types,users,posts}.ts`, `src/store/{actions,selectors}.ts`, `src/store/AppStore.tsx`의 `upgradeDemoData`만, `src/lib/notifications.ts`, `src/pages/{Post,Write,Admin}.tsx`, `App.tsx` 라우트, `src/components/Comments.tsx`, CSS 소량 | 아래 "데모 데이터 이전" 1~5 완료 · 데모에서 관리자 모드 글 "관리자" 표시·카드 없음 · 관리자 화면 [관리자로 글쓰기] · 댓글 [내 이름 ▾ / 관리자] 선택(관리자 글에서 기본 관리자) · 이미 데모를 열어 본 브라우저도 깨지지 않음 · `pnpm build` · **커밋·push** |
| **F1b** 회원 유형(데모) [사용자 결정, 2026-12-19] | 토 05:30~09:00 | 1명(F1 다음, 같은 타입·더미 파일이라 순차) | `src/mock/{types,users}.ts`, `src/store/{actions,selectors}.ts`(`memberSections`, `saveProfile` 유형별, `updateUser`), `upgradeDemoData`, `src/pages/{ProfileForm,Members,MyPage,Admin}.tsx`, `src/components/{MemberCard,Layout}.tsx`(메뉴 이름), CSS 소량 | 아래 "데모 데이터 이전" 6~9 완료 · 프로필 등록 첫 칸에서 유형 선택, 매니저·강사는 사진·이름·상태 메시지만 · 회원 목록 두 섹션 · 매니저·강사 간단 카드(유형 배지) · 회원 관리에서 유형·역할 바꾸기 · 수강생 등록·수정 화면이 전과 같음 · `pnpm build` · **커밋·push** |
| **W1** 회원 서버 | 토 06:00~12:00 | 1명 ∥ W2·W3·N1 | `server/auth.ts`, `server/routes/{auth,me,photos,bootstrap}.ts`, `server/load/members.ts`, `server/photo.ts`, `tests/server/{auth,profile,bootstrap}.test.ts` | 8.2 해당 테스트 통과(유형별 프로필 검증·`type_locked` 포함), bootstrap 조립(다른 load 함수는 W2·W3 것을 부름) · **커밋·push** |
| **W2** 게시판 서버 | 토 06:00~12:00 | 1명 ∥ W1·W3·N1 | `server/routes/{posts,comments,reactions}.ts`, `server/load/board.ts`, `server/sanitize.ts`, `tests/server/{posts,comments,reactions}.test.ts` | 8.2 해당 테스트 통과(`asAdmin` 권한·표시 포함) · **커밋·push** |
| **W3** 관리자 서버 | 토 06:00~12:00 | 1명 ∥ W1·W2·N1 | `server/routes/{feeds,admin,notifications}.ts`, `server/load/feeds.ts`, `server/urlKey.ts`, `tests/server/{admin,notifications}.test.ts` | 8.2 해당 테스트 통과(회원 유형·역할 변경 규칙 포함) · **커밋·push** |
| **N1** 분석 모듈 [사용자 결정, 2026-12-19] | 토 06:00~08:30 | 1명(S0 다음 — 패키지 설치가 S0에 있어서. ∥ W1~W3·F1b) | **새 파일만:** `src/lib/analytics.ts`(켜기 조건, 속성 허용 목록, 주소→화면 ID 표, `track`·`pageView`·`identify`·`reset`), `src/lib/useAnalyticsIdentity.ts`, `src/lib/analytics.test.ts` | 8.2의 `analytics.test.ts` 통과 · 데모 빌드 결과물에 gtag·Amplitude 호출이 실행되지 않음 · `pnpm build` · **커밋·push** |
| **F2** 동작 분리(데모) | 토 09:00~12:30 | 1명(F1b 다음, 같은 화면 파일이라 순차) | `src/store/{types.ts, DemoStore.tsx, AppStore.tsx}`, `update(…)`를 부르는 화면 12개 파일, `NotificationCenter.tsx`, `DemoBar`·`App.tsx`의 데모 전용 표시 조건 | 화면에 `update(` 직접 호출이 0곳 · 데모 동작이 F1b 직후와 같음(ego 브라우저로 네 상태 확인) · `pnpm build` · **커밋·push** |
| **F3** 실제 연결 | 토 12:30~18:30 | 1명(F2·S0 다음. W1~W3과 계약 `contract.ts`로 맞춤) | `src/live/{api,adapter,LiveStore}.tsx`, 로그인·가입 동의 화면의 실제 버튼, 로딩·오류 화면, `index.html` 모드별 문구 | `pnpm dev:server` + `pnpm dev:live`에서 8.3의 1~7 통과(가짜 구글) · **커밋·push** |
| **N2** 이벤트 넣기 [사용자 결정, 2026-12-19] | 토 18:30~20:30 | 1명(F3 다음 — F2·F3와 같은 화면 파일을 고쳐서 순차. 서버 파일은 안 건드림) | 화면 파일에 ANALYTICS 4절 P0 이벤트 호출(서버 성공 뒤), `src/lib/router.ts`(주소 바뀔 때 `pageView` 한 곳), `src/live/LiveStore.tsx`(`useAnalyticsIdentity()` 한 줄), 로그아웃 처리(`reset()`) | 로컬 `aha-dev`로 8.3의 10(ANALYTICS 11절) 통과 · 데모 모드에서 두 도구로 가는 요청 0건 · `pnpm build` · **커밋·push** |
| **V** 로컬 통합 검증 | 토 20:30~24:00 | 코디네이터 + 리뷰 워커 1명(보안·개인정보 관점, 만든 쪽과 다른 에이전트) | 수정만 | 8.3 전부, 서버 테스트 전부 통과, 보안 리뷰 지적 반영 · 고친 것 **커밋·push** |
| **D1** 실제 배포 | 일 09:00~11:00 | 코디네이터(사용자 확인) | 없음 | `aha-sesac` 운영 배포(push된 커밋 기준) · 빌드에서 마이그레이션 적용 · 실제 구글로 8.3 2·3·6·10 통과 · 브라우저가 받은 파일에 비밀 값·관리자 이메일 없음 |
| **D2** 수정·데모 재배포 | 일 11:00~17:00 | 워커 1~2명 | 버그 파일 | 치명 버그 0 · 고칠 때마다 **커밋·push** · (11.3절 5번에 따라) 데모 프로젝트 재배포 후 8.3의 8·10(데모에서 분석 요청 0건) 통과 |
| **D3** 운영 준비 | 일 17:00~22:00 | 사용자·코디네이터 | 데이터 입력만 | 관리자 프로필·초기 글 6~9개(관리자 모드) · Claude 등록 작업으로 공고·소식 몇 건 · PRD 10절 체크리스트 · GA4 맞춤 정의·주요 이벤트 등록(ANALYTICS 9.1의 9~10) · 테스트 계정·글 정리 |
| 코드 동결 | 일 22:00 | — | — | 이후 치명 버그만. 마지막 커밋이 push됐는지 확인 |
| 최종 점검·공개 | 월 08:00 / 09:00 | 사용자 | — | 체크리스트 다시, 단체방 공유 |

**데모 데이터 이전 (F1: 1~5, F1b: 6~9)** [사용자 결정, 2026-12-19]

1. `mock/users.ts`의 `s01`("아하 운영자"라는 계정 이름)을 **가상의 사람 이름**(예: "노은재", 다른 더미와 겹치지 않는 가짜 이름)의 `role: 'ADMIN'` 계정으로 바꿔요. 프로필은 그대로 있어요(관리자도 사람).
2. `mock/types.ts`: `Post.asAdmin?`, `Comment.asAdmin?` 추가, `User.role` 추가(`isAdmin`은 `role === 'ADMIN'`으로 맞춰 둠).
3. `mock/posts.ts`: 지금 `s01`이 쓴 글(`p00`, `p06`)과 댓글(`c24`, `c30`, `c42`)은 **`asAdmin: true`** 로 표시해요(공지 성격). 원하면 그중 하나는 `asAdmin: false`로 두어 "관리자가 자기 이름으로 쓴 글" 예시를 보여 줘요.
4. `store/AppStore.tsx`의 `upgradeDemoData`(이미 데모를 열어 본 브라우저용): 저장된 글·댓글 중 작성자가 `s01`이고 직접 고치지 않은(`updatedAt` 없는) 것은 `asAdmin: true`를 붙이고, `s01`의 이름·`googleName`을 새 이름으로 바꾸고 `role`을 채워요. `upgrades` 표시(`'admin-mode'`)로 한 번만 해요. 직접 고친 글은 건드리지 않아요(지금 업그레이드 규칙과 같음).
5. `selectors.ts`·`lib/notifications.ts`: 작성자 이름을 고르는 곳에 "관리자 모드로 쓴 것이면 '관리자'"를 더해요. 알림의 대상은 `authorId` 기준이라 그대로 맞아요.
6. `mock/types.ts`: `User.type` 추가, `Profile`의 수강생 항목을 선택 칸으로(3.3절).
7. `mock/users.ts`: 기존 수강생 20명은 `type: 'STUDENT'`. **매니저 1명·강사 1명을 더해요**(가상의 이름, 예: 매니저 "윤가람", 강사 "차도연". 사진·이름·상태 메시지만, `@example.com` 이메일). **관리자 `s01`은 유형 하나를 가져요: `STUDENT`**(기획·개발에 참여한 수강생이 관리자를 맡는 실제 상황과 같게, 지금 들고 있는 수강생 프로필을 그대로 써요). 그래서 데모의 회원 목록에 `s01`이 "수강생" 섹션에 나와요.
8. `upgradeDemoData`: 저장된 회원에 `type`이 없으면 `STUDENT`로 채우고, 새 더미 매니저·강사가 없으면 넣어요. `upgrades` 표시(`'user-type'`)로 한 번만.
9. 데모 "관리자" 상태는 지금처럼 `s01`로 들어가요. 데모 "프로필 미등록" 상태(`n01`)는 유형 없이 시작해 프로필 등록에서 유형을 골라요.

---

## 10. 계정 작업 체크리스트 (코디네이터가 ego 브라우저로, 사용자 확인 받아 진행)

값(비밀 키·이메일·측정 ID 값)은 이 문서와 저장소에 쓰지 않아요. 아래 `<새 주소>`는 `https://aha-sesac.vercel.app`이에요(끝에 `/` 없음. 이름이 이미 쓰여 다른 이름이 되면 그 주소).

### 현재 환경 구성 (2026-12-19)

| 항목 | 운영 | 개발계 |
|---|---|---|
| Vercel 프로젝트 | `aha-sesac` | `aha-sesac-dev` |
| 주소 | `https://aha-sesac.vercel.app` | `https://aha-sesac-dev.vercel.app` |
| Neon DB | `aha-sesac-db` | `aha-sesac-qa-db` |
| 빌드 | `VITE_APP_MODE=live` | `VITE_APP_MODE=live` |
| 환경 표시 | `VITE_APP_ENV=production` | `VITE_APP_ENV=preview`(개발계 띠) |
| 이용 통계 | 켜짐, 운영 GA4·`aha-prod` 키 | 꺼짐, 두 분석 키 없음 |
| 인증 | 운영 OAuth 클라이언트·인증 비밀 키 | 별도 OAuth 클라이언트·별도 인증 비밀 키 |
| DB·서버 변수 적용 범위 | 해당 프로젝트 Production | 해당 프로젝트 Production |

Vercel의 **Production 슬롯**은 그 프로젝트의 대표 배포라는 뜻이에요. 개발계 프로젝트의 Production도 별도 개발계 DB를 사용해요. 각 프로젝트의 Preview 슬롯에는 실제 DB를 연결하지 않아요.

운영에만 `VITE_DEV_URL=https://aha-sesac-dev.vercel.app`을 넣어요. 기존 운영 `?analytics=off` 링크는 새 개발계 주소로 이동하며, 개발계 프로젝트에는 이 변수를 넣지 않아요.

사용자가 가입한 첫 계정은 두 DB에 각각 `ADMIN`으로 지정했어요. 개발계에는 그 계정의 `user`·Google `account` 연결·`member` 역할만 준비했고, 토큰·비밀번호는 복사하지 않았어요. 세션·글·댓글·프로필·사진도 복사하지 않았으므로 개발계에서는 별도로 로그인하고 프로필을 등록해요. 이후의 회원 가입·권한 변경·콘텐츠 편집은 환경별로 독립적이에요.

아래 체크리스트는 환경을 다시 구성할 때 참고하는 절차예요. 실제 상태 확인은 [QA의 환경 분리 검수](QA.md#55-운영개발계-환경-분리-검수)를 따릅니다.

**① Vercel 새 프로젝트(주소부터 정해야 구글 설정을 할 수 있어요)**
- [ ] 이름: **`aha-sesac`** 확정 → `https://aha-sesac.vercel.app` [사용자 결정, 2026-12-19]. 이미 쓰이고 있으면 코디네이터가 비슷한 이름을 사용자에게 제안하고, 정해진 실제 주소를 아래 값에 써요.
- [ ] 같은 팀(지금 `aha-prototype`과 같은 계정)에 만들기. Framework: Vite. 배포는 지금 데모처럼 CLI로 `app/` 폴더를 올려요(11.3절 6번 결정). **이 폴더의 `.vercel/project.json`은 `aha-prototype`을 가리키므로**, 새 프로젝트로 올릴 때는 `vercel deploy --project <프로젝트명> --scope halamlees-projects --prod`로 대상 프로젝트를 명시하고, 데모 연결 파일을 덮어쓰지 않게 해요. `.vercel/`은 커밋하지 않아요. 대안: 비공개 깃허브 저장소를 새 프로젝트에 연결하고 Root Directory를 `app`으로(이제 단계마다 push하므로 가능해요. 이 경우 push할 때마다 미리보기가 생기는데, Preview에는 값이 없어 데모로 빌드돼요).
- [ ] Settings → Functions 지역이 `sin1`(vercel.json에도 적음), Node.js 24.x.
- [ ] Build Command는 `vercel.json`의 `pnpm migrate --deploy && pnpm build`(운영 배포이면서 `VITE_APP_MODE=live`일 때만 마이그레이션, 실패하면 배포 중단·이전 버전 유지).
- [ ] (가능하면) Firewall에 `/api` IP당 1분 300번 규칙(Hobby 가능 여부 확인 필요).

**② Neon (Vercel Marketplace에서 연결)**
- [ ] 새 프로젝트의 Storage → Neon(Postgres) 만들기, **지역: AWS Asia Pacific (Singapore) `ap-southeast-1`**(서버 함수 `sin1`과 가깝게).
- [ ] Production 환경에만 연결. `DATABASE_URL`(풀러 주소), `DATABASE_URL_UNPOOLED`(직접 주소)가 자동으로 생겼는지 이름만 확인.

**③ Google Cloud — OAuth**
- [ ] 프로젝트 하나(새로 또는 기존). APIs & Services → **OAuth 동의 화면(Google Auth Platform → Branding/Audience)**: 사용자 유형 **외부(External)**, 앱 이름 "아하", 지원 이메일·개발자 연락처는 사용자 본인 것(문서에 적지 않음), 승인된 도메인 `vercel.app`(요구되면), 앱 홈·개인정보 처리방침 주소 `<새 주소>/#/privacy`, 약관 `<새 주소>/#/terms`.
- [ ] 범위(Scopes): `openid`, `.../auth/userinfo.email`, `.../auth/userinfo.profile`만(민감하지 않은 범위라 검수가 필요 없는 것으로 알고 있어요 — 화면에서 확인 필요).
- [ ] 게시 상태: **"프로덕션(In production)"으로 게시**. "테스트"면 등록한 테스트 사용자만 로그인돼요(PRD 10절 체크리스트).
- [ ] 사용자 인증 정보 → OAuth 클라이언트 ID 만들기 → 유형 **웹 애플리케이션**, 이름 "aha live".
  - 승인된 JavaScript 원본: `<새 주소>`
  - **승인된 리디렉션 URI: `<새 주소>/api/auth/callback/google`** (Better Auth 기본 콜백 경로 + 우리 주소 구조. 참고 구현과 같은 모양)
  - 로컬은 가짜 구글이라 `localhost`를 넣지 않아요.
- [ ] 발급된 클라이언트 ID·비밀번호를 Vercel 환경 변수에 바로 넣고 다른 곳에 남기지 않기.

**④ 환경 변수 (새 프로젝트, Production에만. 이름만 적어요)**

| 이름 | 무엇 | 비밀 |
|---|---|---|
| `VITE_APP_MODE` | `live` (빌드 때 화면에 박힘) | 아님 |
| `APP_URL` | `<새 주소>` 글자 그대로(끝 `/` 없음, https) | 아님 |
| `BETTER_AUTH_SECRET` | 32자 이상 무작위(`openssl rand -base64 32`) | **비밀** |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | ③에서 발급 | 비밀(ID는 덜 민감) |
| `DATABASE_URL` / `DATABASE_URL_UNPOOLED` | ②에서 자동 | **비밀** |
| (P1) `CRON_SECRET` | 긱뉴스 크론용 | 비밀 |
| `VITE_GA4_ID` | ⑥의 GA4 측정 ID(`G-`로 시작) [사용자 결정, 2026-12-19] | 공개 값(브라우저에 보임) |
| `VITE_AMPLITUDE_KEY` | ⑦의 Amplitude **`aha-prod`** 프로젝트 API Key | 공개 값. **Secret Key는 절대 넣지 않음** |
| `VITE_ANALYTICS_ENABLED` | 운영·개발계 모두 `true`(키는 서로 달라요) | 아님 |
| `VITE_APP_ENV` | 운영은 `production`, 개발계는 `preview` | 아님 |
| `VITE_DEV_URL` | 운영에만 개발계 주소 지정. 개발계에는 넣지 않음 | 아님 |

- [ ] 데모 프로젝트 `aha-prototype`에는 `VITE_APP_MODE=demo`만(또는 비움). 서버 변수도, **분석 변수도 넣지 않아요**(넣어도 데모 모드에서는 코드가 꺼 둬요, 5.5절).
- [ ] 새 프로젝트의 **Preview에는 아무 값도 넣지 않아요**(미리보기는 데모로 빌드되고 실제 DB·분석 데이터를 건드리지 않게).
- [ ] 로컬에서 분석을 확인할 때만 `.env.local`(커밋 안 함)에 `aha-dev` 키, `VITE_ANALYTICS_ENABLED=true`, `VITE_APP_ENV=local`을 넣어요.

**⑤ 첫 배포 뒤**
- [ ] `<새 주소>/api/health` 200, `<새 주소>/api/a/b` JSON 404.
- [ ] 구글로 처음 가입 → 해당 DB에서 `member.role=ADMIN` 직접 지정 → 화면을 새로고침해 관리자 표시 확인. `ADMIN_EMAILS`는 사용하지 않아요. 운영과 개발계에서 각각 확인해요.
- [ ] 되돌리기 방법 확인: Vercel Instant Rollback(Hobby는 바로 전 배포로만). DB는 함께 안 돌아가요.
- [ ] GA4 실시간 보고서와 Amplitude `aha-prod` 사용자 조회에 내 방문이 보이는지(8.3의 10).

**⑥ GA4 (A 단계에서 배포 전에, ANALYTICS 9.1절 순서 그대로)** [사용자 결정, 2026-12-19]
- [ ] 관리 → 만들기 → **속성** "아하", 보고 시간대 대한민국, 통화 원.
- [ ] 데이터 스트림 → **웹**, 주소 `<새 주소>`, 스트림 이름 "aha-sesac". 측정 ID를 `VITE_GA4_ID`에 바로 넣기.
- [ ] 향상된 측정: "브라우저 기록 이벤트 기반 페이지 변경"·"양식 상호작용"·"사이트 검색" 끄기.
- [ ] 데이터 보관 14개월, Google 신호 데이터 수집 끔.
- [ ] (배포 뒤, D3) 맞춤 정의·주요 이벤트 4개 등록(ANALYTICS 9.1의 9~10). 데모 주소용 스트림은 만들지 않아요.

**⑦ Amplitude (A 단계에서 배포 전에, ANALYTICS 9.2절 순서 그대로)** [사용자 결정, 2026-12-19]
- [ ] 조직 만들기, 데이터 저장 지역 **US**(처음에만 고를 수 있음. 처리방침에 적음).
- [ ] 프로젝트 두 개: **`aha-prod`**(운영 → `VITE_AMPLITUDE_KEY` Production 값), **`aha-dev`**(개발계 배포와 로컬 확인용).
- [ ] 각 프로젝트 시간대 Asia/Seoul. **API Key만** 쓰고 Secret Key는 복사하지 않아요.

---

## 11. 위험과 대안, 사용자가 정할 것

### 11.1 위험

| 위험 | 생길 수 있는 일 | 대응 |
|---|---|---|
| 시간 부족(55시간에 서버 전체 + 화면 연결 + 회원 유형 + 이용 통계) | 월요일에 일부 기능이 빠짐 | 아래 "뺄 순서"대로 덜어 내요. 서버 세 갈래·N1과 화면 준비(F1·F1b·F2)를 동시에 돌려 토요일 안에 로컬 검증까지 끝내는 것이 핵심 |
| 이용 통계로 개인정보가 새어 나감 [사용자 결정, 2026-12-19] | 이름·이메일·글 내용이 GA4·Amplitude에 남음(지우기 어려움) | 속성 허용 목록 한 곳(5.5절)·테스트(8.2)·네트워크 탭 직접 확인(8.3의 10)·V 단계 개인정보 관점 리뷰. 클릭 자동 수집 끔 |
| 광고 차단·작은 표본 | 이벤트 숫자가 DB와 다름 | ANALYTICS 1절 5번대로 핵심 숫자는 DB와 맞춰 봐요 |
| 동시에 도는 워커의 커밋이 섞임 | 남의 파일이나 `.env`가 커밋됨 | 9절 커밋 규칙(파일 이름을 하나씩 `git add`, 커밋 전 `git diff --cached --name-only` 확인) |
| 회원 유형 때문에 프로필 화면·카드·목록이 바뀜 | 수강생 프로필 화면이 깨질 수 있음 | 수강생 화면은 그대로 두고 매니저·강사 분기만 더해요. F1b 완료 조건에 수강생 등록·수정 회귀 확인을 넣었어요 |
| 아무나 "강사"를 고름 | 유형이 틀린 카드 | 30명 단체방 공유 + 관리자가 회원 관리에서 바로 고침(2.6절). 반복되면 대안(관리자 지정)으로 |
| 구글 동의 화면이 "테스트" 상태로 남음 | 등록 안 한 회원이 로그인 못 함 | 10절 ③ 체크, 배포 뒤 처음 보는 계정으로 바로 확인(8.3의 2) |
| 데모 프로젝트 회귀 | 같은 코드라 데모가 깨질 수 있음 | 데모 재배포는 실제 버전이 안정된 뒤(D2), 재배포 전 8.3의 8 확인. 데모는 재배포 안 하면 지금 것이 그대로 남아요 |
| PGlite와 실제 PostgreSQL의 차이 | 로컬에선 되던 동시 저장이 실제에서 다르게 동작 | 동시성에 기대는 곳은 기본 키·unique 제약으로만 막고, 배포 직후 실제 DB에서 8.3 4·6을 다시 해요 |
| 사진 저장(필수) 문제 | 프로필 등록 자체가 막힘 | DB 저장이라 외부 저장소 장애가 없어요. 서버 사진 검사가 너무 엄격해 막히면 256px 검사를 "512px 이하"로 완화(화면이 이미 줄여 보냄) |
| bootstrap이 커짐 | 2주 뒤 느려짐 | 채용·소식 본문은 이미 빼 둠. 공고가 수백 개를 넘으면 마감 30일 지난 것을 서버에서 미리 빼요 |
| ADMIN 세션을 쥔 Claude 등록 작업 | 관리자 권한 전체가 열림(PRD 11절) | 문서의 대응 그대로(전용 브라우저 프로필, 등록 폼만). 걱정되면 P1 관리자 전용 등록 API |

### 11.2 시간이 모자라면 뺄 순서 (위에서부터)

1. 데모 프로젝트 재배포(지금 데모가 그대로 남으니 공개 뒤로)
2. 긱뉴스(P1, 이미 범위 밖)
3. 관리자 댓글의 [내 이름 ▾ / 관리자] 선택 → 관리자 화면 안에서만 관리자 댓글, 또는 관리자 댓글 없이 관리자 모드 글만
4. 이용 통계 이벤트(N2) → `page_view`와 주요 이벤트 4개(`sign_up`, `profile_complete`, `post_create`, `comment_create`)와 로그인·로그아웃 식별만 먼저, 나머지 이벤트는 공개 뒤 [사용자 결정, 2026-12-19]
5. 회원 관리의 역할 바꾸기 → 필요하면 개발자가 SQL로(유형 바꾸기는 남겨요. 잘못 고른 유형을 고치는 길이라서)
6. 회원 정지(ADMIN-04, P1) → 필요하면 개발자가 SQL로 `status='suspended'` + 세션 삭제
7. 알림 읽음 서버 저장 → 지금처럼 브라우저 localStorage(알림 계산은 그대로 됨)
8. 알림센터 전체(PRD 12절 34번은 원래 P1) → 실제 모드에서 종 숨김
9. 60초 자동 새로고침 → 창 다시 보일 때만
10. 채용·소식 상세 본문 지연 로딩 → 상세는 요약·원문 링크만(PRD 11절 "본문 미루기"와 같은 순서)

빼지 않는 것: 구글 로그인·동의, 프로필(사진·유형 포함), 회원 카드와 두 섹션, 게시판 쓰기·읽기·댓글·좋아요, 채용·소식 목록·상세·스크랩, 관리자 등록·숨김, 관리자 모드 글쓰기, 서버 권한 검사, HTML 정리, 이용 통계의 개인정보 차단과 데모·미리보기에서 끄기.

### 11.3 사용자가 정할 것 (추천과 함께)

1. ~~새 Vercel 프로젝트 이름~~ → **결정됨 [사용자 결정, 2026-12-19]:** `aha-sesac`(`https://aha-sesac.vercel.app`). 이미 쓰이면 코디네이터가 비슷한 이름을 제안해요.
2. **프로필 사진 저장 위치** — 추천 **DB 저장 + 로그인한 등록 회원에게만 서버가 내보냄**(7절. 계정 작업 0개, PRD 12절 29번 추천안의 "로그인 회원에게만"을 그대로 만족). 대안: Vercel Blob 비공개 저장소.
3. **비로그인 게시판 목록에서 관리자 모드 글의 작성자 표시** — 추천 **"관리자"로 보임**(공지 성격, 개인정보 아님). 대안: 다른 글처럼 "수강생"으로 가림(SPEC BOARD-01 문구 그대로).
4. **관리자 지정 방식** — 추천 **`ADMIN_EMAILS`는 처음 가입 때만 role=ADMIN으로 만드는 초기 지정용**, 이후 근거는 DB `role`(2.5절). 대안: 환경 변수 없이 첫 로그인 뒤 SQL로 지정.
5. **데모(`aha-prototype`) 재배포 시점** — 관리자 모드·회원 유형(F1·F1b) 때문에 데모 화면도 바뀌어요. 추천 **일요일 오후 실제 버전이 안정된 뒤 재배포**. 대안: 월요일 공개 뒤로 미룸(지금 데모 그대로 둠).
6. ~~배포 방식과 커밋~~ → **결정됨 [사용자 결정, 2026-12-19]:** 단계마다 커밋하고 비공개 저장소로 push까지 해요(기준점 `e8b56dd`는 push됨). `.env*`·`.vercel/`은 절대 커밋하지 않아요(9절 커밋 규칙). 배포는 CLI(지금 데모와 같은 방식).
7. ~~분석 도구(ANL-01)~~ → **결정됨 [사용자 결정, 2026-12-19]:** 이번에 함께 해요. 화면 쪽만 건드리는 N1(분석 모듈)·N2(이벤트 넣기, F3 다음) 단계(9절), 계정 작업 ⑥·⑦(10절). 데모 배포에서는 끄고 실제 배포에서만 켜요(5.5절).
8. ~~관리자 댓글 방식~~ → **결정됨 [사용자 결정, 2026-12-19]:** ADMIN 댓글창에 [내 이름 ▾ / 관리자] 선택, 관리자 모드 글에서는 기본값 관리자(2.5절).
9. **회원 목록 메뉴 이름**(지금 "수강생") [새로 생김, 2026-12-19] — 추천 **"우리 반"**(코디네이터 추천. 매니저·강사·수강생을 함께 담는 말이고 같은 반이라는 친근함이 있어요), 대안 **"멤버"**. 화면 제목·헤더 메뉴·모바일 서랍·탭 제목("○○ | 아하")·로그인 안내 문구에 같은 이름을 써요. 정해질 때까지 F1b는 "우리 반"으로 만들고 한 곳(`codes.ts`의 상수)에서 바꿀 수 있게 해요.
10. **회원 유형 고르는 방식** [새로 생김, 2026-12-19] — 추천 **가입(프로필 등록) 때 본인이 고르고, 이후 변경은 관리자만**(2.6절). 대안: 모두 수강생으로 시작하고 매니저·강사는 관리자가 지정. 코디네이터가 추천안으로 적으라고 한 항목이라, 사용자가 그대로 확인하면 "결정됨"으로 옮겨요.

### 11.4 문서 반영 필요 (이 계획서는 다른 문서를 고치지 않아요) [사용자 결정, 2026-12-19]

| 문서·위치 | 지금 내용 | 반영할 것 |
|---|---|---|
| PRD 3절 "운영 계정" | 수강생/운영진 역할 구분과 운영진 배지를 두지 않음, 관리자 계정 하나, 수강생 목록에 안 나옴 | 회원 **유형**(매니저·강사·수강생, 유형 배지)과 **역할**(MEMBER·ADMIN) 분리. 관리자도 자기 유형 섹션에 나옴. 관리자 모드로 쓴 글·댓글은 "관리자" 표시 |
| PRD 12절 14번(운영진 표시) | (나) 표시 없음 | 매니저·강사 카드에 유형 배지가 생김. 관리자 역할 배지는 여전히 없음(관리자 모드 글만 "관리자") |
| PRD 12절 28번(강사·매니저 가입) | 추천 (나) 일반 회원 가입, 지표는 코호트로 제외 | **해결됨:** 가입하고 유형(MANAGER·INSTRUCTOR)으로 구분, 지표는 `type = 'STUDENT'`로 거름 |
| PRD 4.2절 지표 정의 | "수강생만(관리자 계정 제외)" | 수강생 = `type = 'STUDENT'` 이면서 관리자 역할이 아닌 사람(관리자 본인이 수강생 유형이면 지표에서 빠짐 — 지금 규칙과 같음) |
| PRD 7절 권한 표 | "관리자도 남의 글을 고치지는 못해요" | 예외: 관리자 모드 글·댓글은 ADMIN끼리 수정 가능 |
| SPEC 2.1 사용자 상태 | 역할 구분 없음, `is_admin`만 | 유형·역할 칼럼, "프로필 등록"의 유형별 정의(2.4절 끝) |
| SPEC PROF-01·PROF-03 | 수강생 항목만 | 맨 위 유형 선택, 매니저·강사는 사진·이름·상태 메시지만, 유형은 등록 뒤 본인 변경 불가 |
| SPEC MEM-01·MEM-03, IA 1절 메뉴·4.2절 카드 | "수강생" 메뉴, 관리자 카드 제외, 관리자 글 이름은 굵은 글자 | 메뉴 이름(11.3절 9번), 두 섹션, 매니저·강사 간단 카드, 관리자도 섹션에 포함, 관리자 모드 글·댓글은 "관리자"(누를 수 없음) |
| SPEC BOARD-04·07, ADMIN 절 | — | 관리자 화면 [관리자로 글쓰기], 댓글 [내 이름 ▾ / 관리자] 선택 |
| SPEC ADMIN-04 | 정지·해제만, "역할 바꾸기도 없어요" | 유형·역할 바꾸기 추가(4.5절 규칙) |
| SPEC NOTI-02 | 이름은 작성자 이름 | 관리자로 쓴 댓글이면 "관리자" |
| ANALYTICS 5절 사용자 속성 | `is_admin` | `user_type`(manager·instructor·student) 추가, 지표 필터 갱신. 수강생 속성(`purpose`, `prev_job_main` 등)은 수강생일 때만 |
| ANALYTICS 1절 4번 | "수강생/관리자 역할 구분은 없어요(운영은 관리자 계정 하나)" | 유형·역할 분리(2.5·2.6절)에 맞춰 문장 고침 |
| ANALYTICS 9.2절 3번·9.3절 표 [사용자 결정, 2026-12-19] | Preview·로컬에 `aha-dev` 키 | 미리보기는 데모로 빌드돼 분석이 꺼지므로 `aha-dev`는 **로컬 확인용만**. `VITE_APP_ENV`의 `preview` 값은 쓰이지 않음 |
| ANALYTICS 9절 머리말 | "관리자이 함께 쓰는" (오타) | "관리자가 함께 쓰는" |

### 2026-12-19 첫 운영 배포 기록

- 운영 프로젝트 `aha-sesac`, Node24/Vite, DB 마이그레이션 001~007 적용.
- Vercel 실행 환경은 CommonJS에서 ESM 모듈을 불러오는 기능이 기본 비활성이라 `sanitize-html` → `htmlparser2` 로딩이 실패했어요. Production의 `NODE_OPTIONS=--experimental-require-module`로 해결. 라이브러리·정리 규칙은 그대로예요.
- 배포 입력에 로컬 DB·비밀 파일이 포함되지 않도록 `.vercelignore` 추가. 데모 `.vercel/project.json` 연결 유지, CLI `--project aha-sesac`로 배포.
- QA 브라우저는 `?analytics=off`로 열어 수집 중지. 상세 사용법은 ANALYTICS.md 마지막 절.
- 테스트 334개·타입 검사 통과. 운영 홈/health/bootstrap 200, 비로그인 잘못된 공고 404, robots/noindex, OAuth 시작 200 및 Google 콜백 주소 확인. 실제 Google 계정으로 가입과 관리자 지정은 사용자 로그인 후 확인 필요.
