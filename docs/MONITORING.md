# 아하 오류 수집(Sentry)과 Slack 알림

기준일: 2026-12-20 · 사용자 요청: "센트리 설치하고 운영계랑 연결, 오류가 나면 Slack 채널로 알림, 문의 게시판에 글이 생겨도 같은 채널로 알림"

관련 문서: 환경·배포 [LIVE-PLAN.md](LIVE-PLAN.md), 이용 통계 [ANALYTICS.md](ANALYTICS.md), 처리방침 문장은 `app/src/pages/Static.tsx`(3장·5장·6장).

## 1. 한눈에

| 무엇 | 어디서 켜지나 | 어디로 | 코드 |
|---|---|---|---|
| 화면 오류 수집 | 실제 모드(`VITE_APP_MODE=live`) + `VITE_SENTRY_DSN`이 있을 때 | Sentry | `app/src/lib/sentry.ts` |
| 서버 오류 수집 | 실제 모드 + `SENTRY_DSN`이 있을 때. `app.onError`로 온 500 오류만 | Sentry | `app/server/sentry.ts`, `app/server/app.ts` |
| 오류 Slack 알림 | Sentry 알림 규칙 → 우리 서버 `POST /api/hooks/sentry` → Slack 수신 웹훅 | Slack 채널 | `app/server/routes/hooks.ts`, `app/server/alerts.ts` |
| 문의/건의 새 글 알림 | `category = 'ask'` 글이 새로 저장되면(두 번 누른 같은 글은 빼고) | Slack 채널 | `app/server/routes/posts.ts`, `app/server/alerts.ts` |
| 문의/건의 Jira CS 이슈 | `category = 'ask'` 글이 새로 저장되면 Slack 알림과 같은 때. 개발계는 제목 앞에 `[개발계 테스트]` | Jira 프로젝트 `AHA`의 업무 유형 `CS`(요약=글 제목, 설명=작성자·글 링크·본문 글자. 이메일 없음). 진행 중인 스프린트가 있으면 거기에 넣어요 | `app/server/jira.ts`, `app/server/routes/posts.ts` |
| 가입 알림 | 가입 동의를 마치거나(수강생·강사·매니저), 거절 뒤 구분을 다시 고르면 | Slack 채널(이름·이메일·구분·승인 화면 또는 회원 관리 링크) | `app/server/routes/me.ts`, `app/server/alerts.ts` |

- 데모(`aha-prototype`)는 Sentry가 꺼져 있어요. 조건이 빌드 때 거짓이라 Sentry 코드가 화면 묶음에서 빠지고, 서버는 `/api` 전부 404라 아무것도 보내지 않아요.
- 개발계(`aha-sesac-dev`, `VITE_APP_ENV=preview`)는 Sentry environment가 `development`, 운영(`VITE_APP_ENV=production`)은 `production`이에요. Slack 알림 머리글이 `[운영]`·`[개발계]`로 나뉘어요.
- 세션 리플레이·성능 추적(자동 계측)·프로파일링은 켜지 않아요.
- **느린 요청 알림**(2026-12-21 추가): 요청 하나가 5초(`SLOW_REQUEST_MS`)를 넘으면 ① Vercel 런타임 로그에 `slow_request` JSON 한 줄(경로 패턴·상태·총 시간·단계별 시간·DB 연결 수)을 남기고 ② Sentry에 경고(`느린 요청 GET /api/bootstrap`)를 보내요. 같은 주소는 한 이슈로 묶여서 Slack 알림은 처음 한 번만 와요(Slack 머리글 `[운영] 서버 느림`). 모든 `/api` 응답에는 `Server-Timing` 머리글이 붙어서, 브라우저 개발자 도구 Network > Timing에서 `session`(로그인 확인)·`limit`(요청 횟수 검사)·`me`·`users`·`board`·`feeds`(bootstrap 단계)별 시간을 볼 수 있어요. 시간(ms)과 주소 패턴뿐이고 사용자 값은 없어요. 코드: `app/server/timing.ts`, `app/server/app.ts`(0번 미들웨어).

## 2. 환경 변수 (이름만, 값은 Vercel에만)

| 이름 | 공개 여부 | 넣는 곳 | 뜻 |
|---|---|---|---|
| `VITE_SENTRY_DSN` | 브라우저에 공개(DSN은 비밀이 아니에요) | `aha-sesac`, `aha-sesac-dev`의 Production | 화면 오류를 보낼 Sentry 주소 |
| `SENTRY_DSN` | 서버 전용 | 같음 | 서버 오류를 보낼 Sentry 주소 |
| `SENTRY_WEBHOOK_SECRET` | **비밀** | 같음 | Sentry 내부 연동(Internal Integration)의 Client Secret. 알림 웹훅 서명 확인용. 없으면 `/api/hooks/sentry`는 404 |
| `JIRA_BASE_URL` | 서버 전용 | 같음 | Jira 사이트 주소(`https://…atlassian.net`). `JIRA_EMAIL`·`JIRA_API_TOKEN`과 함께 모두 있어야 Jira 이슈를 만들어요 |
| `JIRA_EMAIL` | **비밀** | 같음 | 이슈를 만들 Atlassian 계정 이메일(API 토큰의 주인) |
| `JIRA_API_TOKEN` | **비밀** | 같음 | Atlassian API 토큰. 이슈 생성에만 쓰며 로그·오류에 남기지 않아요. 만료일 전에 다시 발급해야 해요 |
| `JIRA_PROJECT_KEY` | 서버 전용 | 같음 | 이슈를 만들 프로젝트 키. 없으면 `AHA` |
| `JIRA_BOARD_ID` | 서버 전용 | 같음 | 스크럼 보드 번호(`AHA`는 1). 있으면 진행 중인 스프린트에 넣어 이슈가 보드의 "해야 할 일"에 생겨요. 진행 중인 스프린트가 없으면 백로그로 만들어져요 |
| `GEEKNEWS_PUBLISH_SECRET` | **비밀** | 같음 | 개발계 → 운영 GeekNews 게시 서명 키. **개발계와 운영 두 프로젝트에 같은 값**을 넣어요. 개발계 관리자의 "운영계로 게시하기"가 이 키로 서명해 운영 `/api/internal/geeknews`로 보내고, 운영은 서명이 맞을 때만 저장해요. 없으면 게시 기능이 꺼져요(운영은 받기 주소가 404, 개발계는 게시가 503) |
| `SLACK_WEBHOOK_URL` | **비밀** | 같음 | Slack 수신 웹훅 주소. 없으면 Slack 알림을 보내지 않아요 |

- 넷 다 없어도 앱은 켜져요. 그 기능만 꺼져요(`app/api/index.ts`).
- 데모(`aha-prototype`)와 Preview 환경에는 넣지 않아요.
- `VITE_`로 시작하는 이름에는 비밀 값을 넣지 않아요(빌드 결과에 그대로 들어가요). DSN만 예외로 공개 값이에요.
- 화면 DSN의 수집 주소(`https://<조직>.ingest.us.sentry.io`)는 `app/vercel.json`의 CSP `connect-src`에 있어요. Sentry 조직이 바뀌면 같이 바꿔요.

## 3. 개인정보

Sentry에는 개인정보를 보내지 않아요. Slack에는 문의/건의 글과 가입 알림(이름·이메일·구분)만 전달해요.

| 보내지 않는 것(Sentry) | 어떻게 막나 |
|---|---|
| 이름·이메일·회원 번호(사용자 정보) | SDK `dataCollection.userInfo: false`, 보내기 직전 `user`를 통째로 지움(`monitoringPrivacy.ts`) |
| IP 주소 | `userInfo: false`(SDK가 IP 추정을 요청하지 않음), Sentry 조직 설정(Security & Privacy) "Prevent Storing of IP Addresses" 켬 |
| 접속 위치(IP로 추정한 시·구) | Sentry가 IP를 지우기 전에 위치를 붙여서, 조직 Advanced Data Scrubbing 규칙 `[Remove] [Anything] from [$user.geo.**]`로 지움 |
| 쿠키·요청 머리글·요청 본문·질의 문자열(검색어) | `dataCollection`에서 끔 + 요청은 검색어를 뺀 주소와 User-Agent만 남김 |
| 글·댓글 내용 | 요청 본문을 보내지 않음. 화면의 콘솔·클릭 기록(breadcrumb)은 버리고 화면 이동·서버 요청 기록만 남김 |
| 오류 문구 속 값 | 이메일 → `[이메일]`, 큰따옴표 안의 값(DB 오류가 사용자 값을 이렇게 알려 줌) → `"[값]"`, 9자리 이상 숫자 → `[숫자]` |
| 서버 주소 속 값 | 서버 오류는 실제 주소 대신 경로 패턴(`POST /api/posts/:id`)만 태그로 남김 |

테스트로 확인해요: `app/src/lib/sentry.test.ts`(화면), `app/tests/server/monitoring.test.ts`(서버), `app/src/lib/monitoringPrivacy.test.ts`(지우기 규칙).

**보관 기간**: Sentry 무료(Developer) 요금제의 오류 보관 기간은 30일이에요([Sentry 문서](https://docs.sentry.io/security-legal-pii/security/data-retention-periods/)). 요금제를 바꾸면 처리방침(1장 표, 5장 표, 6장)을 같이 고쳐요.

## 4. 문의/건의 새 글 알림

- 보내는 것: `[운영] 문의/건의 새 글`(또는 `[개발계]`·`[로컬]`), 작성자(화면에 보이는 이름, 관리자 모드 글은 "관리자"), 제목, 내용(글자만, 2,500자 넘으면 자르고 `…`), 글 링크.
- 보내지 않는 것: 이메일, 실명(화면 이름과 다를 때), 그 밖의 프로필.
- **Slack 서식 주입 방지**: 사용자가 쓴 글자(이름·제목·내용)는 `plain_text` 블록에만 넣어요. Slack은 `plain_text`의 `<!channel>`, `<링크|글>`, `*굵게*`를 해석하지 않아요. 알림 미리보기 글(`text`)에는 고정 문구만 넣어요. 링크 블록(`mrkdwn`)은 우리가 만든 https 주소만, `<`·`>`·`|`·공백이 있으면 만들지 않아요.
- **글 등록은 Slack과 상관없이 성공해요**: 응답을 돌려준 뒤 `waitUntil`(`@vercel/functions`)로 보내요. Vercel은 이 일이 끝날 때까지 함수를 멈추지 않아요. Slack 요청은 5초 뒤 끊고, 실패하면 `slack_failed ask <오류 종류>`만 로그에 남겨요(웹훅 주소는 남기지 않음).

## 5. 오류 Slack 알림

### 5.1 왜 Sentry의 Slack 연동 대신 웹훅 중계인가

2026-12-20 Sentry 화면(Settings › Integrations › Slack)으로 확인했어요. 조직 `aha-pg`는 **Developer(무료) 요금제**이고, 2027-01-03까지 **Business 체험판**이 함께 켜져 있어요. Slack 연동의 주요 기능(알림 규칙으로 Slack 보내기 등)에 **"For Team billing plans and above"**라고 적혀 있어서, 지금은 체험판 덕에 켜져 있지만 체험이 끝나면 무료 요금제로는 쓸 수 없어요. 유료로 바꾸지 않고 아래 A를 택했어요. 내부 연동(Custom Integrations) 만들기 화면과 알림의 "Send a notification via an integration" 동작에는 요금제 제한 표시가 없었어요(체험 종료 뒤 한 번 더 확인할 일: 7절).

| 방식 | 장점 | 단점 |
|---|---|---|
| A. Sentry 알림 규칙 → 내부 연동 웹훅 → 우리 서버 → Slack 수신 웹훅 (**채택**) | 무료. 화면·서버 오류 모두 Sentry가 묶은 이슈 단위로 와서 반복 오류가 덜 시끄러움. Slack에 가는 문구를 우리가 정함 | 우리 서버가 꺼져 있으면 알림도 안 감. 비밀 값 하나(`SENTRY_WEBHOOK_SECRET`)가 더 필요 |
| B. 앱의 서버 오류 처리기(`onError`)에서 Slack으로 바로 보내기 | Sentry 설정 없이 동작 | 화면 오류는 못 받음. 같은 오류 묶기를 직접 만들어야 함 |

### 5.2 도배 방지

1. Sentry 알림 규칙은 **새 이슈가 처음 생길 때**와 **해결한 이슈가 다시 생길 때**만 불러요. 같은 오류가 계속 나도 이슈 하나라 한 번만 와요.
2. 우리 서버도 1시간에 20개(`SENTRY_ALERTS_PER_HOUR`)까지만 Slack으로 보내요. 화면 DSN은 공개라 누군가 가짜 오류를 많이 보내도 채널이 넘치지 않게 해요.
3. 서명(`sentry-hook-signature`, Client Secret으로 만든 HMAC-SHA256)이 틀리면 401. 알림 규칙이 부른 웹훅(`sentry-hook-resource: event_alert`)만 옮겨요.

### 5.3 Sentry 설정 (화면에서 한 것)

조직: `aha-pg`(https://aha-pg.sentry.io, 데이터 지역 US). `https://sentry.io/auth/login/aha/`는 다른 회사의 조직이라 쓰지 않아요.

| 무엇 | 설정 |
|---|---|
| 프로젝트 | `aha-web`(화면, `VITE_SENTRY_DSN`), `aha-server`(서버, `SENTRY_DSN`) |
| 내부 연동 | `아하 운영 알림` → `https://aha-sesac.vercel.app/api/hooks/sentry`, `아하 개발계 알림` → `https://aha-sesac-dev.vercel.app/api/hooks/sentry`. 둘 다 Alert Action 켬, 권한·웹훅 구독 없음. 각 Client Secret은 해당 Vercel 프로젝트의 `SENTRY_WEBHOOK_SECRET`에만 있어요(만든 직후에만 보이는 값이라 다시 볼 수 없어요. 잃어버리면 연동을 새로 만들어요) |
| 알림 `[운영] 새 오류·재발 → Slack` | 프로젝트 `aha-web`·`aha-server`, WHEN 새 이슈 생성 또는 해결한 이슈 재발, IF 이벤트의 `environment` 태그 = `production`, THEN `아하 운영 알림`, 같은 이슈는 1시간에 한 번 |
| 알림 `[개발계] 새 오류·재발 → Slack` | 같은 조건에 `environment` = `development`, THEN `아하 개발계 알림` |
| Security & Privacy(조직) | Data Scrubber 켬, Use Default Scrubbers 켬, Prevent Storing of IP Addresses 켬, Advanced Data Scrubbing `[Remove] [Anything] from [$user.geo.**]` |
| 기본 알림 | Sentry가 만든 "Send a notification for high priority issues"(이메일)는 그대로 둬요 |

환경 필터에 태그 조건을 쓴 까닭: 알림을 만들 때 아직 이벤트가 하나도 없어서 Filter Issues의 환경 목록이 비어 있었어요.

## 6. 시험 보내기

- 테스트 알림은 제목에 `[테스트]`를 붙여요.
- 개발계에서 확인: 문의/건의 게시판에 `[테스트]` 글 → 채널에 `[개발계] 문의/건의 새 글`. 화면 오류는 브라우저 콘솔에서 일부러 낸 오류가 Sentry `development`에 들어오고 알림이 오는지 봐요.

2026-12-20 개발계(커밋 e3da7f1) 확인 결과:

| 확인 | 결과 |
|---|---|
| `[테스트]` 문의 글 → Slack | `[개발계] 문의/건의 새 글`, 작성자·제목·내용·글 링크 도착. 본문의 `<!channel>`은 글자 그대로 보이고 멘션되지 않음. 확인 뒤 글 삭제 |
| `[테스트]` 화면 오류 → Sentry → Slack | `aha-web`, environment `development`로 수집, 채널에 `[개발계] 화면 오류` 도착 |
| 같은 오류 한 번 더 | Sentry 이슈 횟수만 2로 늘고 Slack 알림은 다시 오지 않음 |
| Sentry에 저장된 내용 | 사용자 id·이메일·이름·IP 없음, 쿠키·머리글 빈 값, 주소에 검색어 없음, 기록(breadcrumb)은 서버 요청만. 첫 이벤트에 IP로 추정한 시·구 위치가 남아 있어 지우는 규칙을 더했고, 그 뒤 이벤트는 위치가 비어 있음. 테스트 이슈는 해결 처리 |
| 서버 오류 | 개발계에서 일부러 500을 낼 경로가 없어 실제로는 못 봤어요. 서버 SDK가 켜진 채 앱이 정상 응답하는 것과, 테스트(`tests/server/monitoring.test.ts`)로 보내는 내용을 확인했어요 |

## 7. 남은 확인

- 2027-01-03 Business 체험이 끝난 뒤, 내부 연동 알림이 계속 Slack으로 오는지 확인해요. 막히면 5.1절 B(서버 오류 처리기에서 바로 보내기)로 바꾸고, 화면 오류 알림은 포기하거나 유료 요금제를 검토해요.
- 체험 기간(2027-01-03까지)에 들어온 오류 기록은 Business 기준 최대 90일 보관될 수 있어요. 처리방침에는 "30일(체험 기간 기록은 최대 90일)"로 적었어요.
