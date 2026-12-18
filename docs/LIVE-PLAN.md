STATUS: DRAFT

# 아하 실제 버전(구글 로그인 + PostgreSQL) 구현 계획서

작성: 2026-12-19(토) 02:00 KST · 공개 목표: **2026-12-21(월) 09:00 KST** (남은 시간 약 55시간) · 대상: `prototype/` 코드

관련 문서: 무엇을 왜 만드는지 [PRD.md](PRD.md), 기능 규칙 [SPEC.md](SPEC.md), 화면·주소 [IA.md](IA.md), 분석 [ANALYTICS.md](ANALYTICS.md), 채용·소식 등록 [CONTENT-SOURCES.md](CONTENT-SOURCES.md), 디자인 [../DESIGN.md](../DESIGN.md). 정본은 이 문서들과 프로토타입 동작이에요. 이 계획서는 **어떻게 만들지**만 정하고, 화면 규칙은 바꾸지 않아요(운영자 글쓰기 규칙 하나만 새로 더해요, 2.5절).

참고 구현: 같은 사용자의 `fintech-study` 프로젝트(읽기만 해요). Vite 앱 + Vercel 서버 함수 하나 + Better Auth 구글 로그인 + Neon PostgreSQL + 키 없이 켜지는 로컬 서버(PGlite) 구성을 **거의 그대로** 가져와요. 이미 실제로 배포해 검증한 구성이라 위험이 낮아요. 이 문서에서 "참고 구현"은 그 프로젝트를 말해요.

---

## 1. 한눈에 보기

**쉬운 말로 (비개발자용)**

1. 지금 프로토타입은 "모형 집"이에요. 가구(화면)는 다 있지만 수도·전기(서버·DB)가 없어서, 내가 바꾼 것은 내 브라우저에만 남아요.
2. 이번에 같은 집에 수도·전기를 연결해요. 구글로 로그인하고, 쓴 글·댓글·프로필이 서버의 DB(PostgreSQL)에 저장돼 모두에게 보여요.
3. 화면 코드는 그대로 쓰고, "데이터를 어디서 가져오고 어디에 저장하나"만 바꿔요. 그래서 이틀 안에 할 수 있어요.
4. **같은 코드로 두 번 배포해요.** 하나는 지금의 데모(가짜 데이터, 상태 전환 버튼 있음), 하나는 실제 서비스(구글 로그인, DB, 전환 버튼 없음)예요. 빌드할 때 스위치 하나(`VITE_APP_MODE`)로 갈라요.
5. 관리자는 "역할(role)"이 ADMIN인 사람 계정이에요. 관리자도 실제 사람이라 프로필이 있고, 글을 **내 이름으로** 쓸 수도, **"운영자"라는 이름으로** 쓸 수도 있어요.
6. 프로필 사진은 DB에 작게(256px) 저장하고, 로그인해 프로필을 등록한 수강생에게만 보여 줘요.
7. 일정: 토요일에 서버와 화면 연결을 만들고 내 컴퓨터에서 확인 → 일요일 오전에 실제 배포 → 일요일 오후 점검·초기 글 → 월요일 09:00 공개.
8. 사용자(또는 코디네이터)가 직접 할 계정 작업은 10절 체크리스트에 순서대로 있어요. 값(비밀 키)은 문서에 쓰지 않아요.

**두 배포 그림**

```text
                 같은 저장소의 prototype/ 폴더 (화면 + 서버 코드)
                                  │
              ┌───────────────────┴────────────────────┐
     빌드 변수 VITE_APP_MODE=demo (또는 비움)      빌드 변수 VITE_APP_MODE=live
              │                                        │
   Vercel 프로젝트 aha-prototype (지금 것)        Vercel 프로젝트 (새로, 이름 추천 aha-sesac)
   https://aha-prototype-zeta.vercel.app          https://<새 이름>.vercel.app
              │                                        │
   화면 ── localStorage(가짜 데이터)               화면 ── /api (서버 함수 1개, sin1)
   데모 띠·상태 전환 버튼 있음                              │          │
   /api는 모두 404(서버 꺼짐)                       Better Auth     Neon PostgreSQL
                                                   (구글 로그인)    (싱가포르)
```

- 데모 프로젝트에는 서버용 환경 변수를 하나도 넣지 않아요. 서버 함수는 `VITE_APP_MODE`가 `live`가 아니면 아무 설정도 읽지 않고 모든 `/api` 요청에 404 JSON을 돌려줘요. 그래서 데모는 지금처럼 키 없이 돌아요.
- 실제 프로젝트의 미리보기(Preview) 배포에는 값을 넣지 않아요. 미리보기는 자동으로 데모 모드로 빌드돼 실제 DB를 건드리지 않아요(참고 구현과 같은 원칙).

---

## 2. 구성

### 2.1 폴더와 서버 함수 구조

앱 뿌리는 지금처럼 `prototype/`이에요(두 Vercel 프로젝트 모두 이 폴더를 올려요). 폴더 이름을 바꾸면 지금 데모 배포 연결이 흔들려서 그대로 둬요.

```text
prototype/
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
  src/                    지금 화면 코드 + src/live/ (5절)
  tests/server/           서버 API 테스트(8절)
  vercel.json             지역 sin1, /api/(.*) → /api, 응답 헤더
```

- 주소는 모두 서버 함수 하나(`api/index.ts`)로 모아요(`vercel.json`의 rewrite). 참고 구현과 같아요.
- 화면 주소는 지금의 해시 라우팅(`#/board/...`)을 그대로 써요. IA 7절은 일반 경로를 제안했지만, 바꾸면 모든 링크를 고쳐야 해서 이번에는 하지 않아요(분석 도구는 해시 경로로도 화면을 나눌 수 있어요).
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
| Node / pnpm | `engines.node: "24.x"` / `packageManager: pnpm@10.14.0` | 참고 구현과 같게. 안 정하면 Vercel이 최신 Node를 고를 수 있어요 |

화면 쪽(React 19, Vite 8, TipTap 3.35, DOMPurify 3.5)은 지금 `prototype/package.json` 그대로예요.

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
5. 세션이 있으면 회원 정보를 읽어 `viewer = { id, role, consented, hasProfile }`를 붙여요. 정지된 사람이면 세션을 지우고 403 `suspended`. 화면이 보낸 `X-User-Id`가 세션의 사람과 다르면 409 `account_changed`(다른 탭에서 계정을 바꾼 뒤 앞사람 글이 저장되는 사고 방지. `<img>`가 부르는 사진 주소만 이 검사를 건너뜀).
6. 주소별 검사: `needLogin`(401 `signed_out`) → `needConsent`(403 `needs_consent`) → `needProfile`(403 `needs_profile`) → `needAdmin`(**404 `not_found`**, SPEC 2.2 "관리자 화면 404").
7. 모든 조회·저장의 `user_id`는 세션에서만 가져와요. 요청 본문의 사용자 ID는 받지 않아요.

동의 전(가입 동의 화면을 마치지 않은) 사람은 `GET /api/bootstrap`, `POST /api/me/consent`, 로그아웃만 돼요.

### 2.5 관리자(운영자) 판정과 "운영자로 쓰기" [사용자 결정, 2026-12-19]

**역할:** 회원 표(`member`)의 `role` 칼럼(`'MEMBER'` 기본, `'ADMIN'`)이 **유일한 근거**예요. Better Auth가 관리하는 `user` 표는 건드리지 않으려고 우리 표에 둬요(버전을 올릴 때 충돌이 없어요). 요청마다 DB의 `role`을 읽어요.

- **추천안: `ADMIN_EMAILS`는 "처음 가입할 때만" 쓰는 초기 지정용**이에요. 구글로 처음 가입해 회원 행이 만들어질 때 그 이메일이 `ADMIN_EMAILS`(쉼표로 여러 개)에 있으면 `role='ADMIN'`으로 만들어요. 그 뒤에는 환경 변수를 바꿔도 역할이 바뀌지 않아요(역할을 빼려면 SQL). 이메일은 코드·문서·저장소에 쓰지 않고 이 환경 변수에만 둬요.
- **대안:** 환경 변수 없이, 관리자 본인이 한 번 로그인한 뒤 개발자가 SQL로 직접 지정 — `update member set role = 'ADMIN' where user_id = (select id from "user" where email = $1)`. 환경 변수가 하나 줄지만 배포 직후 한 단계가 늘어요.
- 관리자도 실제 사람 계정이라 **프로필이 있어요.** 문서 기준(SPEC 2.1·MEM-01 "관리자 계정은 수강생 목록 카드에 나오지 않아요")대로 **ADMIN 역할 계정은 수강생 목록에서 빼요.** 지표에서도 빼요(ANALYTICS `is_admin`).
- ADMIN은 정지할 수 없어요(회원 관리에서 버튼 없음 + 서버 거절).

**글 작성자 표시 — 운영자로 쓰기**

| 어디서 썼나 | 저장 | 화면 표시 | 수정 | 삭제 |
|---|---|---|---|---|
| 일반 게시판 글쓰기(누구나, ADMIN 포함) | `as_operator=false` | 쓴 사람 이름·사진, 누르면 수강생 카드 창(ADMIN도 같음) | 쓴 사람 본인만(PRD 7절 "관리자도 남의 글은 못 고침") | 쓴 사람 + ADMIN |
| **관리자 화면의 [운영자로 글쓰기]**(ADMIN만) | `as_operator=true`, `author_id`는 실제 쓴 ADMIN으로 **항상** 남김(감사용) | **"운영자"** 표시(이름·사진·카드 없음, 운영자 표시 스타일 — 지금 프로토타입의 굵은 `admin-name`) | 쓴 ADMIN + 다른 ADMIN | 쓴 ADMIN + 다른 ADMIN |

- 공개 응답(`/api/bootstrap` 등)에서 `as_operator`인 글·댓글은 **작성자 정보를 내보내지 않아요**(`authorId: null`). 예외는 **쓴 사람 본인에게만** 자기 ID를 돌려줘요(내 글 알림·수정 버튼 계산용).
- 비로그인 게시판 목록은 모든 작성자를 "수강생"으로 가려요(SPEC BOARD-01). 운영자 글도 비로그인에게는 "수강생"으로 둘지 "운영자"로 보일지는 11절 정할 것 3번(추천: "운영자"로 보임 — 개인정보가 아니고 공지 성격이라 신뢰를 줘요).
- 운영자 글을 일반 게시판의 [수정]으로 고쳐도 `as_operator`는 바뀌지 않아요(서버가 수정 요청의 이 값을 무시).

**댓글·답글도 운영자로 [추천안으로 계획에 넣음]**

- ADMIN일 때만 댓글·답글 입력칸 옆에 작은 선택 **[내 이름 ▾ / 운영자]** 가 보여요. 기본값은 **내 이름**, 단 **운영자 글(`as_operator`)의 댓글창에서는 기본값이 운영자**예요. 일반 회원에게는 이 선택이 없고, 서버도 ADMIN이 아닌 사람의 `asOperator: true`를 403으로 거절해요.
- 댓글 표(`comment`)에도 `as_operator`를 두고, 표시·권한 규칙은 위 표와 같아요("운영자" 표시, 작성자 정보 숨김, 수정은 ADMIN끼리, 삭제는 쓴 사람 + ADMIN).
- **알림:** 운영자로 단 댓글에 답글이 달리면 그 댓글을 **실제로 쓴 ADMIN 계정만** 알림을 받아요(`author_id` 기준이라 ADMIN이 여러 명이어도 쓴 사람 본인만). 운영자 글에 달린 댓글도 같아요. 알림의 "누가" 이름은 운영자로 쓴 댓글이면 "운영자"로 보여요.
- **대안(시간이 모자라면):** 운영자 댓글은 관리자 화면 안의 별도 입력에서만 쓸 수 있게 하고, 일반 게시판 댓글창에는 선택을 두지 않아요. 댓글창 코드를 덜 건드려요.

**바뀌는 데이터 모양(화면 타입):** `Post.asOperator?: boolean`, `Comment.asOperator?: boolean`을 더해요. `User.isAdmin`은 지금처럼 두되 값은 `role === 'ADMIN'`에서 만들어요(화면 코드 변경을 줄이려고). 데모 데이터 이전은 9절 F1 단계예요.

---

## 3. DB 스키마

원칙: 프로토타입 `src/mock/types.ts`와 1:1로 맞춰요. 시각은 모두 `timestamptz`, 응답에서는 **항상 `toISOString()` 모양(UTC, `Z`)** 으로 내보내요(화면이 `nowIso()`와 같은 모양으로 문자열 정렬을 하기 때문이에요). 글·댓글·채용·소식은 지우지 않고 `deleted_at`만 채워요(SPEC 3절). ID는 `uuid`(`gen_random_uuid()`), 회원 ID는 Better Auth가 만든 `text`.

### 3.1 마이그레이션 파일

| 파일 | 내용 |
|---|---|
| `001_auth.sql` | Better Auth 1.7.30 표(`user`, `session`, `account`, `verification`, `rateLimit`)와 인덱스. **참고 구현 `migrations/001_auth.sql`을 그대로 복사**해요 |
| `002_member.sql` | `member`, `profile`, `profile_photo` |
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
| `status` | `text not null default 'active' check (status in ('active','suspended'))` | ADMIN-04 |
| `consented_at` | `timestamptz` | null이면 가입 동의 전(AUTH-02) |
| `terms_version` | `text` | 동의한 약관 버전 |
| `tone` | `smallint not null default 1 check (tone between 1 and 5)` | 사진 없을 때 아바타 바탕 |
| `joined_at` | `timestamptz not null default now()` | |

가입 때 회원 행을 만드는 곳: Better Auth `databaseHooks.user.create.after`에서 `insert ... on conflict do nothing`(role은 `ADMIN_EMAILS`로 판정). 훅이 실패한 경우를 위해 세션 확인 단계에서도 행이 없으면 같은 문장으로 만들어요.

**`profile`** — 타입 `Profile`(등록하면 생김. 행이 있으면 "프로필 등록" 상태)

| 칼럼 | 타입·제약 |
|---|---|
| `user_id` | `text primary key references member(user_id) on delete cascade` |
| `name` | `text not null check (char_length(name) between 1 and 20)` |
| `status_msg` | `text not null default '' check (char_length(status_msg) <= 50)` |
| `goal` | `text not null check (goal in ('edu','job','both'))` |
| `prev_jobs` / `want_jobs` | `text[] not null check (cardinality(...) >= 1)` |
| `prev_domains` / `want_domains` | `text[] not null default '{}'` |
| `prev_job_etc` `prev_domain_etc` `want_job_etc` `want_domain_etc` | `text check (char_length <= 20)` |
| `sido`, `sigungu` | `text not null` |
| `gender` | `text not null check (gender in ('f','m'))` |
| `registered_at`, `updated_at` | `timestamptz not null default now()` |

코드 값(직무·도메인·지역)이 목록에 있는지는 DB가 아니라 zod가 `src/mock/codes.ts`의 목록으로 검사해요(목록이 한곳에만 있게).

**`profile_photo`** — 사진(7절)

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
| `author_id` | `text references member(user_id) on delete set null` (탈퇴하면 "탈퇴한 수강생") |
| `as_operator` | `boolean not null default false` |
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
| `as_operator` | `boolean not null default false` |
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
| `deadline` | `date` (null이면 상시) |
| `recruit_closed` | `boolean not null default false` |
| `content` | `text not null default '' check (char_length(content) <= 20000)` |
| `hidden` | `boolean not null default false` |
| `posted_at`, `collected_at` | `timestamptz not null default now()` |
| `created_by` | `text references member(user_id) on delete set null` |
| `updated_at`, `deleted_at` | `timestamptz` |

인덱스: `job (deadline) where deleted_at is null and not hidden`, `job (platform, collected_at)`(수집 현황).

**`news`** — 타입 `News`: `id`, `platform check in ('email','web','geeknews','etc')`, `platform_etc`, `category check in ('fintech','pm','dev')`, `outlet (1~30)`, `title (2~100)`, `summary (≤120)`, `url`, `url_key unique`, `content (≤20000)`, `published_at timestamptz not null`, `collected_at`, `hidden`, `external_id text unique`(긱뉴스 원본 ID, P1), `created_by`, `updated_at`, `deleted_at`. 인덱스 `news (published_at desc) where deleted_at is null and not hidden`.

**`scrap`** — 타입 `Scrap`: `user_id`, `target_type check in ('post','job','news')`, `target_id uuid`, `created_at`, `saved jsonb`(채용·소식은 스크랩할 때의 회사·제목·마감일·링크·매체 이름·분류·발행일. SPEC JOB-03·NEWS-04 "내려가도 마이페이지에 남음"), `primary key (user_id, target_type, target_id)`.

**`notif_read`** — 알림 읽음(NOTI-03): `user_id`, `key text check (char_length(key) <= 80)`, `read_at`, `primary key (user_id, key)`. 키는 프로토타입과 같은 모양(`comment:<id>`, `job:<id>:<단계>`). 알림 자체는 저장하지 않아요(PRD 12절 31번 (가)).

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

`PUT /api/me/profile` 입력: `name`(trim 1~20, 줄바꿈 없음) · `status`(0~50) · `goal` enum · `prevJobs`(1개 이상, 코드 목록 안, `none`이면 다른 것과 함께 못 씀) · `prevJobEtc?` · `prevDomains` · `prevDomainEtc?` · `wantJobs`(1개 이상, `none` 불가) · `wantJobEtc?` · `wantDomains` · `wantDomainEtc?` · `sido`·`sigungu`(REGIONS 목록 안, 둘 다 필수) · `gender` enum · `photo?`: `data:image/(jpeg|webp);base64,…` 문자열. 처음 등록할 때는 사진이 필수(없으면 400 `field: photo`), 수정할 때 빠지면 기존 사진 유지. 등록·수정을 한 주소로 처리해요(행이 없으면 등록).

### 4.2 게시판

| 메서드·경로 | 권한 | 입력(zod) | 응답 |
|---|---|---|---|
| `POST /api/posts` | 등록 | `{ category, title(2~100, 줄바꿈 없음), body(html ≤30000), asOperator?: boolean }` — `asOperator`는 ADMIN만 | `{ post }` |
| `PUT /api/posts/:id` | 본인(운영자 글은 ADMIN) | `{ category, title, body }` | `{ post }` |
| `DELETE /api/posts/:id` | 본인 + ADMIN | — | 204 (`deleted_by` 자동) |
| `POST /api/posts/:id/view` | 로그인(미등록 포함) | — | `{ views }` (작성자·이미 본 사람은 그대로) |
| `POST /api/posts/:id/comments` | 등록 | `{ body(1~1000), parentId?: uuid, asOperator?: boolean }` | `{ comment }` |
| `PUT /api/comments/:id` | 본인(운영자 댓글은 ADMIN) | `{ body }` | `{ comment }` |
| `DELETE /api/comments/:id` | 본인 + ADMIN | — | 204 |
| `PUT /api/hearts` | 등록 | `{ targetType: 'post'\|'comment', targetId: uuid, on: boolean }` | `{ on, count }` |
| `PUT /api/scraps` | 등록 | `{ targetType: 'post'\|'job'\|'news', targetId: uuid, on: boolean }` | `{ on }` |

- 게시글 본문: 서버가 `sanitize.ts`로 정리한 뒤, 태그를 뺀 글자가 1~5,000자인지 세요(정리 뒤 0자면 400 `field: body`). 
- 좋아요·스크랩은 "뒤집기"가 아니라 **원하는 상태(`on`)를 보내요.** 두 번 눌러도 결과가 같아요(멱등).
- 답글: `parentId`가 답글이면 서버가 그 부모(최상위 댓글)로 바꿔 붙여요(BOARD-07 한 단계). 부모가 지워졌으면 409 `parent_deleted`. 지워진 댓글에는 좋아요 409.
- 중복 제출(SPEC 3절): 같은 사람이 같은 제목·본문(또는 같은 댓글)을 10초 안에 다시 보내면 새로 만들지 않고 앞의 것을 돌려줘요.
- 없는 글·지워진 글: 404 `not_found` / 410 `deleted`.

### 4.3 `GET /api/bootstrap` — 화면이 쓰는 데이터 한 번에

화면은 지금처럼 `Db` 모양 하나를 들고 selector로 그려요(5절). 서버는 **보는 사람의 상태(SPEC 2.2)에 맞게 거른 `Db`** 를 돌려줘요. 30명 규모라 한 번에 보내도 작아요(글 100개·댓글 300개·공고 200개 기준 압축 전 약 300KB, gzip 약 60KB 추정).

응답: `{ me: Me | null, db: LiveDb }` — `me`는 `{ id, googleName, role, status, consentedAt, tone, profile?, notifRead: string[](최근 500개) }`.

| 데이터 | 비로그인 | 로그인·미등록 | 등록 | ADMIN |
|---|---|---|---|---|
| `posts` | 제목·카테고리·날짜·조회수·좋아요 수·댓글 수만. **본문 없음, 작성자 없음** | 본문 포함 | 같음 | 같음 |
| `comments` | 댓글 수 계산용 껍데기(`id, postId, parentId, createdAt, deletedAt`)만 | 전부 | 전부 | 전부 |
| `users` | 없음 | 이름·`isAdmin`만(사진·카드 항목 없음) | 프로필 카드 항목 전부 + 사진 주소 | + `status`, `consentedAt`, `joinedAt`(회원 관리), 미등록 회원 포함 |
| `hearts` | 개수만 | 개수 + 내가 눌렀는지 | 같음 | 같음 |
| `scraps` | 없음 | 없음 | 내 것만(+ `saved`) | 내 것만 |
| `jobs` | **없음(잠금)** | 게시 중만, `content` 제외 | 같음 | 숨김 포함 + 등록 시각 |
| `news` | 게시 중만, `content` 제외 | 같음 | 같음 | 숨김 포함 |
| `sources` | `[]` (긱뉴스는 P1) | 같음 | 같음 | 같음 |

- **이메일은 어떤 응답에도 넣지 않아요**(관리자에게도. 프로토타입 회원 관리 화면도 이메일 칸이 없어요).
- 운영자 글·댓글의 `authorId`는 쓴 사람 본인에게만 채우고 나머지는 `null` + `asOperator: true`(2.5절).
- 정지·탈퇴 회원은 `users`에서 빠지고(ADMIN 제외), 그 사람 글은 남아요.
- 숨김·삭제된 채용·소식은 수강생 응답에서 빠지지만, 내가 스크랩한 것은 `scraps[].saved`로 마이페이지에 남아요.

### 4.4 채용·소식 상세

| 메서드·경로 | 권한 | 응답 |
|---|---|---|
| `GET /api/jobs/:id` | 로그인(미등록 포함) | `{ job }`(`content` 포함). 숨김은 ADMIN만, 나머지 404 |
| `GET /api/news/:id` | 공개 | `{ news }`(`content` 포함). 숨김은 ADMIN만, 보관 기간 지난 것 404 |
| `GET /api/photos/:userId` | 등록 | 이미지 바이트(7절). 미등록 403, 비로그인 401 |

### 4.5 관리자 (`/api/admin/*`, ADMIN만, 아니면 404)

| 메서드·경로 | 입력(zod) | 응답 |
|---|---|---|
| `POST /api/admin/jobs` | ADMIN-01 표 그대로: `platform`, `platformEtc?`(etc일 때 필수 1~20), `company(1~40)`, `title(2~100)`, `url(http/https, ≤500)`, `role?`, `career?`, `location?(≤30)`, `deadline?(YYYY-MM-DD)`, `domain?`, `content(0~20000)`, `imageOnly?`, `hidden` | `{ job }` / 409 `duplicate_url` + `{ id }` |
| `PUT /api/admin/jobs/:id` | 같음(등록 시각은 그대로) | `{ job }` |
| `PUT /api/admin/jobs/:id/hidden` | `{ hidden: boolean }` | `{ job }` |
| `DELETE /api/admin/jobs/:id` | — | 204(`deleted_at`) |
| `POST /api/admin/news` · `PUT /api/admin/news/:id` | ADMIN-02 표: `platform`(geeknews 불가), `platformEtc?`, `category`, `outlet(1~30)`, `title(2~100)`, `url`, `publishedAt(날짜)`, `summary?(≤120)`, `content(0~20000)`, `hidden` | `{ news }` / 409 |
| `PUT /api/admin/news/:id/hidden` · `DELETE /api/admin/news/:id` | 위와 같음. 긱뉴스 글은 수정·삭제 409, 숨김만 | |
| `PUT /api/admin/users/:id/status` | `{ status: 'active'\|'suspended' }` — ADMIN·자기 자신은 409 | `{ user }`. 정지하면 그 사람 세션을 모두 지워요 |
| (P1) `POST /api/admin/geeknews/read` | — | `{ count }` / 429(10분) |

- 운영자로 글쓰기는 따로 관리자 주소를 두지 않고 `POST /api/posts`의 `asOperator: true`를 써요(권한은 서버가 role로 확인).
- 수집 현황(ADMIN-05)의 플랫폼별 건수·마지막 등록 시각은 화면이 bootstrap의 `jobs`·`news`(ADMIN은 숨김 포함)에서 지금처럼 계산해요. 별도 API가 없어요.
- 원문 링크 표준 모양(`urlKey.ts`): 소문자 호스트, `utm_*`·`fbclid`·`gclid` 등 꼬리표 제거, 끝 `/` 정리(CONTENT-SOURCES 2.4의 규칙을 그대로 코드로).

### 4.6 레이트 리밋

| 대상 | 제한 | 방법 |
|---|---|---|
| 로그인 주소 | Better Auth 기본값 | `rateLimit` 표(DB). 서버 함수끼리 메모리를 나누지 않아서 DB에 세요 |
| 글쓰기 | 한 사람 1시간 20개 | 저장 전 `post` 개수 조회 → 429 `too_many` |
| 댓글 | 한 사람 1시간 60개 | `comment` 개수 조회 |
| 프로필 저장 | 한 사람 1시간 20번 | `profile.updated_at` 기록으로 근사(사진 처리 부담 방지) |
| `/api` 전체 | IP마다 1분 300번 | Vercel 방화벽 규칙(참고 구현이 쓴 방식. **새 프로젝트의 Hobby 요금제에서 규칙을 만들 수 있는지 확인 필요**) |

---

## 5. 프론트 연결 방식

### 5.1 원칙: 화면은 그대로, 저장소만 둘

지금 화면은 `useStore()`에서 `db`를 받아 `selectors.ts`로 그리고, `update((d) => 순수함수(d, …))`로 바꿔요. 이 구조를 살려요.

- **읽기는 그대로:** 실제 모드에서도 `db`는 같은 `Db` 모양이에요(bootstrap 응답을 어댑터가 바꿔 넣음). 그래서 `selectors.ts`, 쪽 번호, 정렬, 홈 카드, 알림 계산(`lib/notifications.ts`의 `computeNotifications`)이 **바뀌지 않아요**.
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
  consent(): Promise<void>; saveProfile(p: ProfileInput): Promise<void>
  createPost(i: PostInput & { asOperator?: boolean }): Promise<string>  // 새 글 id
  updatePost(id: string, i: PostInput): Promise<void>; deletePost(id: string): Promise<void>
  viewPost(id: string): void
  addComment(postId: string, body: string, parentId?: string, asOperator?: boolean): Promise<void>
  editComment(id: string, body: string): Promise<void>; deleteComment(id: string): Promise<void>
  setHeart(key: string, on: boolean): Promise<void>
  setScrap(type: 'post' | 'job' | 'news', id: string, on: boolean): Promise<void>
  loadJob(id: string): Promise<void>; loadNews(id: string): Promise<void>   // 상세 본문(content)
  saveJob(i: JobInput, id?: string): Promise<void>; deleteJob(id: string): Promise<void>; setJobHidden(id: string, h: boolean): Promise<void>
  saveNews(i: NewsInput, id?: string): Promise<void>; deleteNews(id: string): Promise<void>; setNewsHidden(id: string, h: boolean): Promise<void>
  setUserStatus(id: string, s: 'active' | 'suspended'): Promise<void>
  markRead(keys: string[]): void
  // 데모 전용(실제 모드에서는 없음): setDemo, loginAsNewcomer, resetAll, loginAs(id)
}
```

- `src/store/DemoStore.tsx`: 지금 `AppStore.tsx` 내용을 옮기고, `act`의 각 함수는 지금의 `actions.ts` 순수 함수 + `update`로 만들어요(즉시 끝나는 Promise). 데모 동작은 **한 글자도 바뀌지 않는 것**이 완료 조건이에요.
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

### 5.3 갱신 방식과 낙관적 갱신

- **낙관적 갱신(먼저 화면을 바꾸고 나중에 저장):** 좋아요·스크랩·조회수·알림 읽음만. 지금 순수 함수(`toggleHeart`, `toggleScrap`, `viewPost`)로 화면을 먼저 바꾸고, 서버가 실패하면 되돌리고 토스트(SPEC BOARD-09 "누르면 바로 반영, 실패하면 되돌림").
- **나머지(글·댓글·프로필·관리자 등록)는 서버 성공을 기다린 뒤** `bootstrap`을 다시 불러 통째로 바꿔요. 저장 버튼은 요청 중 비활성화(SPEC 3절 중복 제출). 부분 갱신 코드를 따로 만들지 않아 버그가 적어요(규모가 작아 다시 불러도 빨라요).
- **새 글·댓글 보기:** 창이 다시 보일 때(`visibilitychange`)와 보이는 동안 60초마다 bootstrap을 다시 불러요. 알림 배지도 이때 바뀌어요.
- 화면에서 바뀌는 곳: `await`를 붙이고 실패 토스트를 더하는 정도. 예) `Write.tsx`는 `const id = await act.createPost(input); navigate('/board/' + id)`.
- 상세 본문: `JobDetail`·`NewsDetail`이 처음 열릴 때 `act.loadJob(id)`/`loadNews(id)`로 `content`를 받아 `db`에 끼워 넣어요(데모에서는 아무것도 안 함). 그동안 본문 자리는 뼈대.
- 알림 읽음: `NotificationCenter.tsx`가 `lib/notifications.ts`의 `loadRead/saveRead`(localStorage) 대신 `store.notifRead`·`act.markRead`를 써요. 데모 구현은 지금의 localStorage 함수를 그대로 감싸요.

### 5.4 어댑터(`src/live/adapter.ts`)가 맞추는 것

- 서버의 좋아요 `{ count, mine }` → 화면의 `hearts["post:<id>"]` 배열(내가 눌렀으면 내 ID + 나머지는 빈 자리 채움). `heartsOf(db,key).length`와 `.includes(me.id)`가 그대로 맞아요.
- 미등록 보는 사람에게 온 이름만 있는 회원 → `profile`에 이름만 넣고 `photo: ''`(아바타가 이름 첫 글자로 보임, 지금 `Avatar` 동작).
- 사진 → `profile.photo = "/api/photos/<id>?v=<수정 시각>"`. `<img src>`라 데모의 dataURL과 같은 칸을 써요.
- 운영자 글·댓글 → `authorId`가 없으면 화면이 `asOperator`를 보고 "운영자"로 그려요(2.5절, F1에서 데모와 같이 만듦).

---

## 6. 보안

| 항목 | 방법 |
|---|---|
| 권한 검사 | 2.4절 순서를 `app.ts` 한곳에서. 화면이 버튼을 숨기는 것과 별개로 **모든 쓰기·수강생 정보 요청은 서버가 다시 확인**(SPEC 2.2). 수정은 "본인"(운영자 글은 ADMIN), 삭제는 "본인 + ADMIN". 정지된 사람은 다음 요청부터 거절. 응답은 열을 하나씩 골라 새 객체로 만들고 DB 행을 그대로 내보내지 않음 |
| XSS — 게시글 본문 | **저장할 때 서버가 `sanitize-html`로 정리**, **보여 줄 때 화면이 DOMPurify로 한 번 더 정리**(지금 `lib/richtext.ts`). 허용 태그 `p br strong em s h2 h3 ul ol li blockquote pre code a hr`, 허용 속성 `a[href]`만, 링크는 `http`·`https`만(SPEC BOARD-04. 화면의 `mailto:` 허용은 서버 기준에 맞춰 빼요), `a`에는 서버·화면이 `target="_blank" rel="noopener noreferrer nofollow"`를 직접 붙임. `script`·`style`은 내용까지 삭제, 이미지 태그 삭제. 정리 규칙은 직접 만들지 않고 라이브러리 설정으로만 |
| XSS — 그 밖의 글 | 댓글·상태 메시지·채용/소식 원문 본문은 HTML로 해석하지 않고 React 글자로만 그려요(지금 `Linkify`, `Body`). `dangerouslySetInnerHTML`은 게시글 본문 한 곳뿐 |
| CSRF | 쿠키 `SameSite=Lax` + 모든 쓰기 요청의 `Origin === APP_URL` 글자 그대로 비교 + `Content-Type: application/json` 강제(폼 전송으로는 못 보냄). Better Auth는 자기 주소만 지켜 주므로 우리 주소의 검사를 빼면 안 돼요 |
| 계정 바뀜 | `X-User-Id` 불일치 409(2.4절 5번) |
| 레이트 리밋 | 4.6절 |
| 비밀 키 | 환경 변수에만. `VITE_`로 시작하는 이름에는 비밀 값을 절대 넣지 않음(브라우저에 공개). `.env.example`에 이름만. 서버가 켜질 때 없거나 모양이 틀린 변수는 **이름만** 로그에 남기고 멈춤(참고 구현 `env.ts`) |
| 로그 | 주소 종류·상태 코드·오류 종류만. 이메일·이름·글·쿠키·요청 본문은 남기지 않음 |
| 응답 헤더(`vercel.json`) | `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `X-Robots-Tag: noindex, nofollow`(ETC-03), `Content-Security-Policy: frame-ancestors 'none'; img-src 'self' data: blob:`(분석 도구를 붙이면 그 도메인 확인 필요) + `public/robots.txt` 수집 거부 |
| 개인정보 | 응답에 이메일 없음. 사진은 등록 수강생에게만. 구글 토큰 저장 안 함. 분석 도구에 이름·이메일·성별·거주지·사진 안 보냄(ANALYTICS) |

---

## 7. 프로필 사진

사진은 **필수**예요(PRD 8절, SPEC PROF-01, 사용자 결정 2026-12-19). 그래서 저장소가 필요해요.

**추천: DB(`profile_photo` 표의 `bytea`)에 저장하고 서버가 권한을 확인해 내보내요.**

- 화면이 이미 가운데를 잘라 **256×256 JPEG**(품질 0.85)로 줄여요(`lib/photo.ts`). 한 장 20~40KB라 30명이면 약 1MB예요. Neon 무료 용량(0.5GB 안팎, 확인 필요)에 비해 아주 작아요.
- PRD 12절 29번 추천안 "로그인한 회원에게만 보이게(비공개 저장소 + 서명 주소)"를 **서명 주소 없이** 더 간단하게 이뤄요: `GET /api/photos/:userId`가 세션을 보고 등록 수강생에게만 바이트를 줘요. 공개 주소가 아예 없어요.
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
- 로컬의 `ADMIN_EMAILS`는 `admin@example.com`으로 고정돼 있어 이 이메일로 들어가면 ADMIN이에요. 수강생 테스트는 `member01@example.com`처럼 아무 `@example.com` 주소.
- `pnpm dev:seed`(선택): 로컬 DB에 테스트 회원 몇 명·글·공고를 넣어 화면 확인을 빠르게(데모 더미 `src/mock`을 재사용). 실제 DB에는 쓰지 않아요.
- `pnpm dev:reset`: `.local-data/`를 지우고 처음부터(직접 폴더를 지우지 않게 스크립트로).

### 8.2 서버 API 테스트 (최소 목록)

`vitest` 서버 프로젝트, 파일마다 메모리 PGlite + 마이그레이션 + 가짜 구글(참고 구현 `tests/server/helpers.ts` 방식). 각 워커가 자기 파일만 만들어요(9절).

| 파일 | 확인할 것 |
|---|---|
| `app.test.ts` | `/api/health` 200, 없는 주소 JSON 404, 다른 `Origin`·`Origin` 없음·JSON 아닌 본문 403, 본문 크기 413 |
| `auth.test.ts` | 가짜 구글로 가입하면 회원 행 생성 · `ADMIN_EMAILS` 이메일은 ADMIN, 아니면 MEMBER · 두 번째 로그인과 환경 변수 변경으로 역할이 안 바뀜 · 확인 안 된 이메일 거절 · 정지된 사람 재로그인 거절 · `account` 토큰 칸이 비어 있음 · 동의 전에는 consent·bootstrap·로그아웃만 |
| `bootstrap.test.ts` | 네 상태(비·미·등·ADMIN)별 2.2 표대로 걸러짐 · 비로그인 응답에 본문·작성자·회원·채용 없음 · **응답 글자 어디에도 이메일(`@`) 없음** · 운영자 글의 `authorId`가 남에게 `null`, 쓴 사람에게만 채워짐 · ADMIN이 수강생 목록용 회원에서 빠짐 표시 |
| `profile.test.ts` | 사진·성별·지역 없이 첫 등록 400 · 목록에 없는 코드 400 · `none`과 다른 직무 함께 400 · 사진이 JPEG/WebP 아님·256 아님 400, 200KB 넘음 400/413 · 수정 때 사진 빼면 유지 · 사진 주소: 비로그인 401, 미등록 403, 등록 200 |
| `posts.test.ts` | 미등록 글쓰기 403 `needs_profile` · `<script>`·`onclick`·`javascript:` 링크·`<img>` 제거 · 태그 뺀 5,001자 400 · 10초 안 같은 글 한 번만 · 남의 글 수정 403, ADMIN의 남의 일반 글 수정 403·삭제 성공 · 일반 회원 `asOperator: true` 403 · ADMIN의 운영자 글을 다른 ADMIN이 수정 가능 · 1시간 21번째 글 429 |
| `comments.test.ts` | 답글의 답글은 부모 댓글로 붙음 · 지운 댓글에 답글 409 · 지운 댓글 좋아요 409 · 운영자 댓글에 답글 → 쓴 ADMIN의 알림 계산에 잡히는 데이터(authorId 본인에게만) |
| `reactions.test.ts` | 좋아요·스크랩 `on` 두 번 보내도 한 행 · 조회수: 같은 사람 두 번 1, 작성자 0 · 채용 스크랩에 `saved` 저장, 공고 숨김 뒤에도 마이페이지 데이터 남음 |
| `admin.test.ts` | 일반 회원·미등록·비로그인으로 **모든 관리자 주소** 404 · 같은 원문 링크(꼬리표만 다름, 숨김·삭제된 것 포함) 409 · 숨김·다시 보이기 · 긱뉴스 글 수정·삭제 409 · 정지하면 그 사람 다음 요청 거절 · ADMIN·자기 자신 정지 409 |
| `notifications.test.ts` | 읽음 키 저장은 내 것만, 201개 이상 400, 다른 사람 bootstrap에 안 섞임 |
| `migrations.test.ts` | 두 번 실행해도 같은 결과 · 001이 참고 구현의 Better Auth 표와 같음 |

모든 단계 공통 통과 조건: `pnpm typecheck && pnpm test && pnpm build`(데모·실제 두 모드 모두 빌드).

### 8.3 검증 (ego 브라우저로 실제 버전 확인 시나리오)

코디네이터가 ego 브라우저로 해요(Chrome·Playwright는 쓰지 않아요). 먼저 로컬(가짜 구글)에서 한 번, 배포 뒤 실제 구글로 한 번 같은 순서로 해요.

1. **비로그인:** 홈에 로그인 카드, 채용 카드는 흐린 줄+자물쇠 · 게시판 목록 작성자가 "수강생", 글 누르면 로그인 안내 · `/jobs`와 `/jobs/<id>`를 직접 쳐도 잠금 화면 · 소식 상세는 본문까지 열림, 스크랩 누르면 로그인 안내 · `/#/admin` 404 · 개발자 도구 네트워크에서 bootstrap 응답에 이름·이메일·본문 없음.
2. **처음 보는 구글 계정 A:** 로그인 → 가입 동의 → 프로필 등록(사진 올리기, 성별·지역 빠지면 막힘) → 수강생 목록에 내 카드(사진·성별·지역) → 글쓰기(굵게·제목·목록·링크, 사진 붙여넣기 막힘) → 상세에서 서식 그대로.
3. **계정 B(다른 브라우저 프로필):** A의 글에 댓글·좋아요·스크랩 → A 화면에서 60초 안(또는 창 다시 보기)에 종 배지 1 → 누르면 그 댓글로 이동·강조.
4. **XSS:** B가 본문에 `<img src=x onerror=alert(1)>`, `javascript:` 링크를 붙여 넣고 저장 → 경고창 없음, 링크가 글자로만.
5. **ADMIN 계정:** 관리자 메뉴 보임 · 수강생 목록에 내 카드 없음 · [새 공고] 등록, 같은 링크 다시 등록 막힘, 숨김 → A 화면에서 사라짐 · 관리자 화면 [운영자로 글쓰기] → 게시판에 "운영자"로 보이고 이름 눌러도 카드 없음 · 일반 게시판 글쓰기 → 내 이름·카드 · 댓글창의 [내 이름 ▾/운영자] 선택(운영자 글에서는 기본 운영자) · B가 운영자 댓글에 답글 → ADMIN 종 알림 · 테스트 계정 정지 → 그 계정 다음 동작에서 막힘, 다시 풀기.
6. **휴대폰 폭(375px):** 홈·게시판·글쓰기·프로필 등록·알림 시트가 깨지지 않음.
7. **데모 회귀:** `pnpm dev`(데모)와 배포된 데모 주소에서 상태 전환 버튼·localStorage 동작이 지금과 같음, `/api/health`가 404.
8. **새로고침·로그아웃:** 아무 화면에서 새로고침해도 로그인 유지, 로그아웃하면 홈, 30일 쿠키 속성(`HttpOnly`·`Secure`·`SameSite=Lax`).

---

## 9. 단계별 작업 순서와 시간표

기준: 지금 **12-19(토) 02:00**, 마감 **12-21(월) 09:00**. 워커끼리 **서로 다른 파일**만 건드리게 나눴어요. ∥ 표시는 동시에 할 수 있는 일이에요.

```text
토 02:00 ── 계획 승인 ──┬── S0 서버 기반 ──┬── W1 회원·프로필·사진·bootstrap 조립 ─┐
                        │                   ├── W2 게시판 서버 ─────────────────────┤
                        │                   └── W3 채용·소식·관리자·알림 읽음 서버 ──┤
                        ├── F1 운영자 모델(데모) ── F2 동작(act) 분리(데모) ──────────┤
                        └── A 계정 작업(코디네이터, 사용자 확인) ─────────────────────┤
                                                                                       ▼
                                          F3 LiveStore·API 연결 ── V 로컬 통합 검증 ── D 배포 ── 공개
```

| 단계 | 시간(KST, 목표) | 담당·병렬 | 건드리는 파일 | 완료 조건 |
|---|---|---|---|---|
| **A** 계정 작업 | 토 09:00~12:00(사용자 깨어 있는 시간에) | 코디네이터 ∥ 모든 개발 단계 | 없음(10절) | 구글 OAuth 클라이언트·새 Vercel 프로젝트·Neon(싱가포르) 연결·환경 변수 입력 완료(값은 사용자만 앎) |
| **S0** 서버 기반 | 토 02:30~06:00 | 1명(순차, 다른 서버 단계의 앞) | `package.json`(서버 의존성·스크립트·engines), `vercel.json`, `tsconfig.server.json`, `vite.config.ts`(proxy·포트), `.env.example`, `api/index.ts`, `server/{app,env,db,localDb,dev,fakeGoogle,http,guards,errorCode,transaction}.ts`, `server/load/*.ts`(빈 함수 모양), `server/routes/bootstrap.ts`(빈 조립), `scripts/*`, `migrations/001~005`, `src/live/contract.ts`(API 응답 타입), `tests/server/{helpers,app,migrations}.test.ts`, `public/robots.txt` | `pnpm dev:server`로 `/api/health` 200 · 마이그레이션 두 번 OK · 데모 모드에서 `api/index.ts`가 설정 없이 404 앱 · `pnpm typecheck` |
| **F1** 운영자 모델(데모) | 토 02:30~06:30 | 1명 ∥ S0 | `src/mock/{types,users,posts}.ts`, `src/store/{actions,selectors}.ts`, `src/store/AppStore.tsx`의 `upgradeDemoData`만, `src/lib/notifications.ts`, `src/pages/{Post,Write,Admin,App 라우트}`, `src/components/Comments.tsx`, CSS 소량 | 아래 "데모 데이터 이전" 완료 · 데모에서 운영자 글 "운영자" 표시·카드 없음 · 관리자 화면 [운영자로 글쓰기] · 댓글 [내 이름/운영자] 선택 · 이미 데모를 열어 본 브라우저도 깨지지 않음 · `pnpm build` |
| **W1** 회원 서버 | 토 06:00~12:00 | 1명 ∥ W2·W3 | `server/auth.ts`, `server/routes/{auth,me,photos,bootstrap}.ts`, `server/load/members.ts`, `server/photo.ts`, `tests/server/{auth,profile,bootstrap}.test.ts` | 8.2 해당 테스트 통과, bootstrap 조립(다른 load 함수는 W2·W3 것을 부름) |
| **W2** 게시판 서버 | 토 06:00~12:00 | 1명 ∥ W1·W3 | `server/routes/{posts,comments,reactions}.ts`, `server/load/board.ts`, `server/sanitize.ts`, `tests/server/{posts,comments,reactions}.test.ts` | 8.2 해당 테스트 통과 |
| **W3** 관리자 서버 | 토 06:00~12:00 | 1명 ∥ W1·W2 | `server/routes/{feeds,admin,notifications}.ts`, `server/load/feeds.ts`, `server/urlKey.ts`, `tests/server/{admin,notifications}.test.ts` | 8.2 해당 테스트 통과 |
| **F2** 동작 분리(데모) | 토 06:30~11:00 | 1명(F1 다음, 같은 화면 파일이라 순차) | `src/store/{types.ts, DemoStore.tsx, AppStore.tsx}`, `update(…)`를 부르는 화면 12개 파일, `NotificationCenter.tsx`, `DemoBar`·`App.tsx`의 데모 전용 표시 조건 | 화면에 `update(` 직접 호출이 0곳 · 데모 동작이 F1 직후와 같음(ego 브라우저로 네 상태 확인) · `pnpm build` |
| **F3** 실제 연결 | 토 12:00~18:00 | 1명(F2·S0 다음. W1~W3과 계약 `contract.ts`로 맞춤) | `src/live/{api,adapter,LiveStore}.tsx`, 로그인·가입 동의 화면의 실제 버튼, 로딩·오류 화면, `index.html` 모드별 문구 | `pnpm dev:server` + `pnpm dev:live`에서 8.3의 1~6 통과(가짜 구글) |
| **V** 로컬 통합 검증 | 토 18:00~22:00 | 코디네이터 + 리뷰 워커 1명(보안 관점, 만든 쪽과 다른 에이전트) | 수정만 | 8.3 전부, 서버 테스트 전부 통과, 보안 리뷰 지적 반영 |
| **D1** 실제 배포 | 일 09:00~11:00 | 코디네이터(사용자 확인) | 없음 | 새 프로젝트 운영 배포 · 빌드에서 마이그레이션 적용 · 실제 구글로 8.3 2·5 통과 · 브라우저가 받은 파일에 비밀 값·관리자 이메일 없음 |
| **D2** 수정·데모 재배포 | 일 11:00~17:00 | 워커 1~2명 | 버그 파일 | 치명 버그 0 · (11절 정할 것 5번에 따라) 데모 프로젝트 재배포 후 8.3의 7 통과 |
| **D3** 운영 준비 | 일 17:00~22:00 | 사용자·코디네이터 | 데이터 입력만 | 관리자 프로필·초기 글 6~9개(운영자로) · Claude 등록 작업으로 공고·소식 몇 건 · PRD 10절 체크리스트 · 테스트 계정·글 정리 |
| 코드 동결 | 일 22:00 | — | — | 이후 치명 버그만 |
| 최종 점검·공개 | 월 08:00 / 09:00 | 사용자 | — | 체크리스트 다시, 단체방 공유 |

**F1 데모 데이터 이전(운영자 계정 s01 → 사람 계정 + 운영자로 쓴 글):**

1. `mock/users.ts`의 `s01`을 "아하 운영자"라는 가짜 이름 계정 대신 **가상의 사람 이름**(예: "노은재", 다른 더미와 겹치지 않는 가짜 이름)의 `role: 'ADMIN'` 계정으로 바꿔요. 프로필은 그대로 있고(관리자도 사람), 수강생 목록에는 지금처럼 빠져요.
2. `mock/types.ts`: `Post.asOperator?`, `Comment.asOperator?` 추가, `User`에 `role` 추가(`isAdmin`은 `role === 'ADMIN'`으로 맞춰 둠).
3. `mock/posts.ts`: 지금 `s01`이 쓴 글(`p00`, `p06`)과 댓글(`c24`, `c30`, `c42`)은 **`asOperator: true`** 로 표시해요(공지 성격). 원하면 그중 하나는 `asOperator: false`로 두어 "관리자가 자기 이름으로 쓴 글" 예시를 보여 줘요.
4. `store/AppStore.tsx`의 `upgradeDemoData`(이미 데모를 열어 본 브라우저용): 저장된 글·댓글 중 작성자가 `s01`이고 직접 고치지 않은(`updatedAt` 없는) 것은 `asOperator: true`를 붙이고, `s01`의 이름·`googleName`을 새 이름으로 바꾸고 `role`을 채워요. `upgrades` 표시(`'operator-model'`)로 한 번만 해요. 직접 고친 글은 건드리지 않아요(지금 업그레이드 규칙과 같음).
5. `selectors.ts`·`lib/notifications.ts`: 작성자 이름을 고르는 곳에 "운영자로 쓴 것이면 '운영자'"를 더해요. 알림의 대상은 `authorId` 기준이라 그대로 맞아요.
6. 데모 "관리자" 상태는 지금처럼 `s01`로 들어가요.

---

## 10. 계정 작업 체크리스트 (코디네이터가 ego 브라우저로, 사용자 확인 받아 진행)

값(비밀 키·이메일)은 이 문서와 저장소에 쓰지 않아요. 아래 `<새 주소>`는 정한 프로젝트 이름의 `https://<이름>.vercel.app`이에요(끝에 `/` 없음).

**① Vercel 새 프로젝트(주소부터 정해야 구글 설정을 할 수 있어요)**
- [ ] 이름 제안: **`aha-sesac`** → `https://aha-sesac.vercel.app` (이름이 이미 쓰이면 Vercel이 다른 주소를 줘요. 배포 뒤 실제 주소를 확인해 아래 값에 써요). 대안 `aha-live`.
- [ ] 같은 팀(지금 `aha-prototype`과 같은 계정)에 만들기. Framework: Vite. 배포는 지금 데모처럼 CLI로 `prototype/` 폴더를 올려요. **이 폴더의 `.vercel/project.json`은 `aha-prototype`을 가리키므로**, 새 프로젝트로 올릴 때는 `VERCEL_ORG_ID`·`VERCEL_PROJECT_ID`를 새 프로젝트 값으로 주고 실행하는 방식을 쓰고(확인 필요), 데모 연결 파일을 덮어쓰지 않게 해요. 대안: 깃허브 저장소를 새 프로젝트에 연결하고 Root Directory를 `prototype`으로(이 경우 지금 커밋되지 않은 `prototype/`을 먼저 커밋해야 해요 — 11절 6번).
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
| `ADMIN_EMAILS` | 관리자 구글 이메일(쉼표로 여러 개). 처음 가입 때 role 지정용(2.5절) | 개인정보 |
| `DATABASE_URL` / `DATABASE_URL_UNPOOLED` | ②에서 자동 | **비밀** |
| (P1) `CRON_SECRET` | 긱뉴스 크론용 | 비밀 |
| (분석, 별도 작업) `VITE_GA4_ID`, `VITE_AMPLITUDE_KEY`, `VITE_ANALYTICS_ENABLED`, `VITE_APP_ENV` | ANALYTICS 9.3절 | 공개 값 |

- [ ] 데모 프로젝트 `aha-prototype`에는 `VITE_APP_MODE=demo`만(또는 비움). 서버 변수는 넣지 않아요.
- [ ] 새 프로젝트의 **Preview에는 아무 값도 넣지 않아요**(미리보기는 데모로 빌드되고 실제 DB를 건드리지 않게).

**⑤ 첫 배포 뒤**
- [ ] `<새 주소>/api/health` 200, `<새 주소>/api/a/b` JSON 404.
- [ ] 관리자 이메일로 처음 로그인 → 회원 관리에 관리자 표시 확인(역할이 ADMIN으로 만들어졌는지). 대안 방식이면 이때 SQL로 지정.
- [ ] 되돌리기 방법 확인: Vercel Instant Rollback(Hobby는 바로 전 배포로만). DB는 함께 안 돌아가요.

---

## 11. 위험과 대안, 사용자가 정할 것

### 11.1 위험

| 위험 | 생길 수 있는 일 | 대응 |
|---|---|---|
| 시간 부족(55시간에 서버 전체 + 화면 연결) | 월요일에 일부 기능이 빠짐 | 아래 "뺄 순서"대로 덜어 내요. 서버 세 갈래와 화면 준비(F1·F2)를 동시에 돌려 토요일 안에 로컬 검증까지 끝내는 것이 핵심 |
| 구글 동의 화면이 "테스트" 상태로 남음 | 등록 안 한 수강생이 로그인 못 함 | 10절 ③ 체크, 배포 뒤 처음 보는 계정으로 바로 확인(8.3의 2) |
| 데모 프로젝트 회귀 | 같은 코드라 데모가 깨질 수 있음 | 데모 재배포는 실제 버전이 안정된 뒤(D2), 재배포 전 8.3의 7 확인. 데모는 재배포 안 하면 지금 것이 그대로 남아요 |
| PGlite와 실제 PostgreSQL의 차이 | 로컬에선 되던 동시 저장이 실제에서 다르게 동작 | 동시성에 기대는 곳은 기본 키·unique 제약으로만 막고, 배포 직후 실제 DB에서 8.3 3·5를 다시 해요 |
| 사진 저장(필수) 문제 | 프로필 등록 자체가 막힘 | DB 저장이라 외부 저장소 장애가 없어요. 서버 사진 검사가 너무 엄격해 막히면 256px 검사를 "512px 이하"로 완화(화면이 이미 줄여 보냄) |
| bootstrap이 커짐 | 2주 뒤 느려짐 | 채용·소식 본문은 이미 빼 둠. 공고가 수백 개를 넘으면 마감 30일 지난 것을 서버에서 미리 빼요 |
| ADMIN 세션을 쥔 Claude 등록 작업 | 관리자 권한 전체가 열림(PRD 11절) | 문서의 대응 그대로(전용 브라우저 프로필, 등록 폼만). 걱정되면 P1 관리자 전용 등록 API |

### 11.2 시간이 모자라면 뺄 순서 (위에서부터)

1. 데모 프로젝트 재배포(지금 데모가 그대로 남으니 공개 뒤로)
2. 긱뉴스(P1, 이미 범위 밖)
3. 운영자 댓글의 [내 이름/운영자] 선택 → 대안(관리자 화면 안에서만) 또는 운영자 댓글 없이 운영자 글만
4. 회원 정지(ADMIN-04, P1) → 필요하면 개발자가 SQL로 `status='suspended'` + 세션 삭제
5. 알림 읽음 서버 저장 → 지금처럼 브라우저 localStorage(알림 계산은 그대로 됨)
6. 알림센터 전체(PRD 12절 34번은 원래 P1) → 실제 모드에서 종 숨김
7. 60초 자동 새로고침 → 창 다시 보일 때만
8. 채용·소식 상세 본문 지연 로딩 → 상세는 요약·원문 링크만(PRD 11절 "본문 미루기"와 같은 순서)

빼지 않는 것: 구글 로그인·동의, 프로필(사진 포함), 수강생 카드, 게시판 쓰기·읽기·댓글·좋아요, 채용·소식 목록·상세·스크랩, 관리자 등록·숨김, 서버 권한 검사, HTML 정리.

### 11.3 사용자가 정할 것 (추천과 함께)

1. **새 Vercel 프로젝트 이름(= 수강생이 받을 주소)** — 추천 **`aha-sesac`**(`https://aha-sesac.vercel.app`), 대안 `aha-live`. 주소가 정해져야 구글 리디렉션 URI를 넣을 수 있어 가장 먼저 정해요.
2. **프로필 사진 저장 위치** — 추천 **DB 저장 + 로그인한 등록 수강생에게만 서버가 내보냄**(7절. 계정 작업 0개, PRD 12절 29번 추천안의 "로그인 회원에게만"을 그대로 만족). 대안: Vercel Blob 비공개 저장소.
3. **비로그인 게시판 목록에서 운영자 글의 작성자 표시** — 추천 **"운영자"로 보임**(공지 성격, 개인정보 아님). 대안: 다른 글처럼 "수강생"으로 가림(SPEC BOARD-01 문구 그대로).
4. **관리자 지정 방식** — 추천 **`ADMIN_EMAILS`는 처음 가입 때만 role=ADMIN으로 만드는 초기 지정용**, 이후 근거는 DB `role`(2.5절). 대안: 환경 변수 없이 첫 로그인 뒤 SQL로 지정.
5. **데모(`aha-prototype`) 재배포 시점** — 운영자 모델(F1) 때문에 데모 화면도 조금 바뀌어요. 추천 **일요일 오후 실제 버전이 안정된 뒤 재배포**. 대안: 월요일 공개 뒤로 미룸(지금 데모 그대로 둠).
6. **배포 방식과 커밋** — `prototype/`이 아직 저장소에 커밋되지 않았어요. 추천 **CLI 배포(지금 데모와 같은 방식) + 단계마다 로컬 커밋**(되돌리기 기준점). 커밋·푸시는 사용자 승인 뒤에만 해요. 대안: 깃허브 연결 자동 배포(커밋·푸시가 먼저 필요).
7. **분석 도구(ANL-01, PRD P0)** — 이 계획의 1차 범위(로그인·DB)에 없어요. 추천 **별도 워커가 F3 뒤에 붙임**(화면 쪽만 건드려 서버와 안 겹침, 계정은 GA4·Amplitude 키 필요). 대안: 공개 뒤 첫 주.
8. **운영자 댓글 방식** — 추천 **ADMIN 댓글창에 [내 이름 ▾/운영자] 선택, 운영자 글에서는 기본값 운영자**(2.5절). 대안: 관리자 화면 안에서만 운영자 댓글.
