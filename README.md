<div align="center">

# 아하 · aha

### 같은 과정에서, 서로를 알아가는 시작

SeSAC 영등포 핀테크 기획자 과정의 수강생이<br/>
**경험을 나누고, 대화를 시작하고, 다음 기회를 찾는 교류 플랫폼**입니다.

[데모 체험](https://aha-prototype-zeta.vercel.app/) · [개발계 환경](https://aha-sesac-dev.vercel.app/) · [운영 서비스](https://aha-sesac.vercel.app/)

[전체 화면 시안](design/index.html) · [디자인 규칙](DESIGN.md) · [기획서](docs/PRD.md) · [기획 문서 사이트](https://aha-docs-ten.vercel.app/site/)

`React 19` · `TypeScript` · `Vite 8` · `Hono` · `PostgreSQL`

</div>

---

![아하 홈 화면 디자인 기준 시안](design/screens/SCR-HOME-01-home-desktop.png)

> 화면 이미지는 가상 데이터로 만든 디자인 기준 시안입니다. 이 시안을 바탕으로 실제 화면을 구현하고 데스크톱·모바일에서 대조 검수했습니다. 이후 반영한 정책 변경은 아래의 현재 서비스 기준을 따릅니다. 시안을 다시 만들려면 데모 앱을 띄운 뒤 `node scripts/design-capture/run.mjs`를 실행합니다([사용법](scripts/design-capture/README.md)).

## 왜 만들었나요?

같은 교실에서 공부해도 서로의 이전 경험과 희망 분야를 알기는 어렵습니다. 유용한 자료와 채용 정보도 개인의 메신저와 메일함에 흩어집니다.

아하는 “**누가 어떤 경험을 했는지 알면, 말을 걸기가 쉬워진다**”는 생각에서 출발했습니다. 프로필 카드로 동기를 알아보고, 게시판에서 질문과 모임을 나누며, 채용공고와 소식을 함께 확인할 수 있습니다. 정보가 방문의 계기가 되고, 대화가 다시 방문할 이유가 되는 공간을 지향합니다.

## 아하에서 할 수 있는 일

| 공간 | 주요 기능 |
| --- | --- |
| **홈** | 게시판 최신 글(고정 공지 제외), 채용공고와 소식을 한눈에 확인 |
| **수강생** | 수강생의 이전 경험·희망 분야·참여 목적이 담긴 카드, 글쓴이 프로필과 강사·매니저 간단 카드 |
| **게시판** | 자유·모임·정보·홍보·문의/건의·공지, 제목 검색, 서식·표·콜아웃이 있는 글쓰기, 댓글·답글, 좋아요, 스크랩 |
| **채용공고** | 마감일 있는 공고·상시 채용·마감된 공고 탭, 마감 임박순·최신 업로드순, 회사명·제목 검색, 도메인·경력·지역 필터, 원문에서 지원하기 |
| **소식** | 핀테크·PM·AI·개발 소식, 제목·매체·요약 검색, 매체 필터, 인사이트와 원문 링크 |
| **마이페이지** | 프로필 수정, 스크랩한 글·채용공고·소식, 내가 쓴 글·댓글, 회원 탈퇴 |
| **알림** | 내 글의 댓글, 내 댓글이나 참여한 대화의 답글, 스크랩한 공고의 마감 알림(3일 전부터, 1일 전과 당일 갱신) |
| **관리자** | 공고·소식 등록과 숨김, 직접 등록한 항목 수정·삭제, 게시글 관리, 공지 등록·고정, 가입 승인·회원 관리, 최근 7일 새 가입자와 수집 현황 확인 |

**채용공고와 소식은 로그인 없이도 목록과 상세를 볼 수 있어요.** 게시판은 로그인하면 본문과 댓글을 읽을 수 있어요. 수강생은 바로 가입하고, 강사·매니저는 관리자 승인을 기다리면서 프로필을 미리 등록할 수 있어요. 글쓰기·댓글·좋아요·스크랩과 수강생 카드 열람은 승인과 프로필 등록을 마친 회원에게 열려요. 관리자 역할은 회원 구분과 별개예요.

## 시안에서 실제 서비스까지

**기획 → 화면 시안 → React 구현 → 상태별 대조 검수**의 흐름으로 만들었습니다.

| 수강생 카드 | 채용공고 상세 |
| :---: | :---: |
| <img src="design/screens/SCR-MEM-01-members-desktop.png" alt="수강생 프로필 카드 디자인 기준 시안" width="480" /> | <img src="design/screens/SCR-JOB-02-job-detail-desktop.png" alt="채용공고 상세 디자인 기준 시안" width="480" /> |

단순히 첫 화면의 모양만 옮기는 데 그치지 않고, 사용자의 상태와 행동에 따라 달라지는 화면까지 맞췄습니다.

- **공통 디자인 언어:** 흰 바탕, 초록 포인트, 중립 회색, 카드·버튼·입력창의 색상과 간격을 토큰으로 관리합니다.
- **같은 정보는 같은 카드로:** 수강생 목록과 글쓴이 카드 창, 프로필 작성 중 미리보기에서 일관된 정보 구조를 사용합니다.
- **상태도 화면의 일부로:** 비로그인, 프로필 미등록, 승인 대기, 관리자, 빈 목록, 오류와 삭제된 콘텐츠를 구분합니다.
- **데스크톱과 모바일:** 메뉴·서랍·목록·상세·폼을 두 화면 크기에서 확인했습니다.
- **기능과 디자인을 함께 검수:** 시안의 화면 ID와 기능명세·QA 시나리오를 연결해 표시, 이동, 입력 검증, 권한을 확인합니다.

<details>
<summary><b>모바일 기준 시안 보기</b></summary>

<p align="center">
  <img src="design/screens/SCR-HOME-01-home-mobile.png" alt="아하 모바일 홈 디자인 기준 시안" width="300" />
</p>

</details>

[디자인 규칙](DESIGN.md) · [스타일 타일](design/style-tile.html) · [전체 화면 시안](design/index.html) · [화면 구조와 이동](docs/IA.md) · [QA 시나리오](docs/QA.md)

## 접속 링크 · 데모 / 개발계 / 운영

화면을 둘러볼 때는 **데모**, 기능을 시험할 때는 **개발계**, 실제 이용에는 **운영**을 사용합니다.

| 구분 | 데모 체험 | 개발계 환경 | 운영 서비스 |
| --- | --- | --- | --- |
| **접속** | [데모 열기 ↗](https://aha-prototype-zeta.vercel.app/) | [개발계 열기 ↗](https://aha-sesac-dev.vercel.app/) | [운영 열기 ↗](https://aha-sesac.vercel.app/) |
| **용도** | 가상 데이터로 화면·역할별 동작 체험 | 실제 로그인·등록·수정·삭제 기능 시험 | 실제 사용자의 가입·교류·정보 이용 |
| **로그인** | Google 로그인 없이 데모 전환 도구 사용 | Google 로그인 · 개발계 전용 OAuth 클라이언트 | Google 로그인 · 운영 전용 OAuth 클라이언트 |
| **데이터 저장** | 브라우저에 가상 데이터 저장 | 별도 Neon 개발계 DB | Neon 운영 DB |
| **GA4 · Amplitude** | 수집하지 않음 | 개발계 전용 수집처에 수집 | 운영 수집처에 수집 |
| **화면 표시** | 데모 안내 · 데모 상태 전환 도구 | 상단 **개발계 환경** 안내 | 실제 서비스 화면 |
| **운영 데이터에 영향** | 없음 | 관리자가 운영에 게시한 채용공고·소식만 반영 | 작성·수정·삭제가 실제 반영됨 |

### 데모 — 로그인 없이 화면을 체험하고 싶을 때

[**aha-prototype-zeta.vercel.app**](https://aha-prototype-zeta.vercel.app/)

가상의 수강생·글·공고가 들어 있습니다. 화면의 **데모 전환 도구**에서 비로그인·승인 대기·프로필 미등록·수강생·관리자 상태를 바꾸며 둘러볼 수 있습니다. 변경 내용은 해당 브라우저에만 저장되며, 운영·개발계 DB에는 반영되지 않습니다.

데모는 필요할 때 따로 배포해요. “개발계 전용” 표시가 있는 관리자 기능은 예시로만 보이고 실제 수집이나 운영 게시를 하지 않아요. Google 로그인과 서버 저장은 개발계에서 확인해요.

### 개발계 — 실제 기능을 안전하게 시험하고 싶을 때

[**aha-sesac-dev.vercel.app**](https://aha-sesac-dev.vercel.app/)

개발계는 실제 모드로 동작하며 운영과 **Vercel 프로젝트·DB·인증 비밀 키·OAuth 클라이언트·로그인 세션**을 분리해요. 개발계에서 바꾼 내용은 자동으로 운영에 반영되지 않아요. 이용 통계는 개발계 전용 수집처로만 보내고 `?analytics=off`를 붙이면 보내지 않아요.

**GeekNews와 요즘IT는 개발계에서만 매일 한국 시각 07:00에 자동 수집해요.** 관리자는 수집 현황에서 [지금 읽기]로 다시 읽고 [운영계로 게시하기]로 글을 골라 올릴 수 있어요. 채용공고·소식 관리에서도 한 건씩 또는 여러 건을 선택해 운영에 게시할 수 있어요.

운영 계정으로 로그인했더라도 개발계에서는 별도로 Google 로그인해야 합니다. 처음 관리자는 같은 Google 계정으로 두 환경 모두 관리자 권한을 갖도록 지정했습니다. 프로필·사진·게시물·로그인 세션은 복사하지 않았으므로, 개발계 프로필은 따로 등록합니다.

### 운영 — 실제 서비스에 참여할 때

[**aha-sesac.vercel.app**](https://aha-sesac.vercel.app/)

실제 가입자와 콘텐츠가 저장되는 서비스예요. 운영은 피드를 직접 읽지 않고 개발계에서 게시한 글을 받아요. 관리자는 운영에서 공고와 소식을 직접 등록할 수도 있어요. 테스트용 글쓰기·삭제·권한 변경은 개발계에서 진행해요.

### 이전 개발계 링크와 분석 검증

운영에 `VITE_DEV_URL`이 설정돼 있으면 예전에 안내한 [운영 주소의 `?analytics=off` 링크](https://aha-sesac.vercel.app/?analytics=off#/)도 개발계로 이동해요. 테스트할 때는 개발계 전용 주소를 사용해요.

개발계의 이용 통계는 GA4 속성 `아하 개발계`와 Amplitude 프로젝트 `aha-dev`에서 확인합니다. 운영 통계(`aha-prod`)와 섞이지 않습니다. 자세한 규칙은 [분석 설계](docs/ANALYTICS.md), 환경 설정은 [배포 계획](docs/LIVE-PLAN.md)에 있습니다.

같은 코드에서 데모는 `VITE_APP_MODE=demo`, 개발계·운영은 `VITE_APP_MODE=live`로 구분하고, 개발계와 운영의 차이는 프로젝트별 환경 변수와 DB 연결로 관리합니다.

## 수정과 자동 배포

최신 [`main`](https://github.com/HalamLee/aha/tree/main)에서 작업 브랜치를 만들어요. [`dev`](https://github.com/HalamLee/aha/tree/dev)에 병합해 개발계에서 확인한 뒤, **작업 브랜치에서 `main`으로 PR**을 열어요. 여러 작업을 함께 배포할 때는 배포용 브랜치에서 PR을 열어요. `dev`에는 보류 중인 작업도 있어 `dev`에서 `main`으로 PR을 열지 않아요.

| 브랜치 | 반영 방법 | 자동 배포 대상 |
| --- | --- | --- |
| `dev` | 작업 브랜치 또는 배포용 브랜치를 merge commit으로 병합한 뒤 push | 개발계(`aha-sesac-dev`) |
| `main` | 작업 브랜치 또는 배포용 브랜치에서 보낸 PR을 merge commit으로 병합 | 운영(`aha-sesac`) |

`main`에 직접 push하지 않아요. 운영 반영 후에는 `main`을 `dev`에 병합해요. 데모(`aha-prototype`)는 자동 배포하지 않아요. 자세한 절차는 [저장소 작업 규칙](AGENTS.md)을 참고해요.

각 배포는 **타입 검사 → 테스트 → 해당 환경 DB 마이그레이션 → 화면 빌드**를 실행합니다. 검사나 빌드가 실패하면 기존 배포가 유지되며, 원인을 고친 뒤 다시 push합니다. 코드는 같아도 환경 변수·DB·로그인 설정은 각 프로젝트 설정을 사용합니다.

GA4와 Amplitude는 **운영과 개발계가 서로 다른 수집처**를 써요. 운영 수집처에는 정식 운영 호스트 `aha-sesac.vercel.app`의 기록만 들어가요. 관리자 활동도 `is_admin` 속성과 함께 기록돼요. 분석이 켜진 환경에 `VITE_CLARITY_ID`를 설정하면 Microsoft Clarity로 화면 녹화와 히트맵을 수집해요. 화면에 표시되는 개인정보가 녹화에 담길 수 있어요.

## 기술 구성

| 영역 | 사용 기술 |
| --- | --- |
| 화면 | React 19, TypeScript, Vite 8, CSS 디자인 토큰 |
| 글쓰기 | Tiptap 에디터 |
| 서버 | Hono, Vercel Node.js 함수 |
| 인증 | Better Auth, Google OAuth |
| 데이터 | PostgreSQL · Neon / 로컬 개발은 PGlite |
| 검증 | Zod, Vitest, 서버·화면 테스트, ego lite 브라우저 QA |
| 배포·분석·오류 추적 | Vercel, GA4, Amplitude, Microsoft Clarity, Sentry |

화면의 버튼 표시뿐 아니라 API에서도 권한을 검사합니다. 글 본문 정리, 개인정보 속성의 분석 전송 제한, 검색 엔진 수집 차단을 적용했습니다.

## 로컬에서 실행하기

**Node.js 24.x · pnpm 10.14.0**을 사용합니다.

```bash
cd app
pnpm install --frozen-lockfile
pnpm dev
```

`http://localhost:5190`에서 데모를 열고, 데모 전환 도구로 비로그인·승인 대기·프로필 미등록·수강생·관리자 화면을 확인할 수 있습니다.

실제 API 흐름을 로컬에서 확인하려면 터미널 두 개를 사용합니다. 로컬 서버는 가짜 구글 로그인과 PGlite를 사용하므로 운영 계정 키 없이 실행할 수 있습니다.

```bash
# 터미널 1: API + 로컬 DB
cd app
pnpm dev:server
```

```bash
# 터미널 2: 실제 API를 사용하는 화면
cd app
pnpm dev:live
```

로컬 DB 대신 **개발계 DB**로 띄우려면 터미널 1에서 `pnpm dev:server` 대신 `pnpm dev:server:devdb`를 실행합니다. `app/.env.devdb.local`(저장소에 올라가지 않음)에 `APP_URL=http://localhost:5192`, `BETTER_AUTH_SECRET`(아무 32자 이상), 개발계의 `DATABASE_URL`(Neon 콘솔), `GOOGLE_CLIENT_ID`·`GOOGLE_CLIENT_SECRET`(Google Cloud 콘솔)을 넣고, 개발계 OAuth 클라이언트의 승인된 리디렉션 URI에 `http://localhost:5192/api/auth/callback/google`을 추가합니다. 화면에서 바꾼 내용은 개발계에 그대로 남습니다.

화면은 `http://localhost:5192`입니다. 운영 환경 변수의 이름은 [`.env.example`](app/.env.example), 배포 절차는 [LIVE-PLAN](docs/LIVE-PLAN.md)을 참고하세요. 환경 변수 값과 로컬 DB는 저장소·배포 업로드에 포함하지 않습니다.

### 확인 명령

`app/`에서 실행합니다.

```bash
pnpm typecheck             # 화면·서버 타입 검사
pnpm test                  # 회귀 테스트
pnpm build                 # 데모 빌드
VITE_APP_MODE=live pnpm build  # 실제 모드 빌드
```

브라우저 QA는 ego lite로 진행해요. 자동 테스트와 실제 Google 계정으로 진행하는 검수 결과는 [QA 문서](docs/QA.md)에서 구분해 확인해요.

## 저장소 안내

```text
aha/
├── app/          # React 앱, API, DB 마이그레이션, 테스트
├── design/       # HTML 시안, 공통 컴포넌트, 디자인 토큰, 스크린샷
├── docs/         # 기획·기능·IA·분석·운영·QA 문서
├── site/         # 기획 문서를 브라우저에서 보는 뷰어
└── DESIGN.md     # 디자인 규칙과 결정 근거
```

| 궁금한 것 | 문서 |
| --- | --- |
| 누구를 위해, 어떤 문제를 푸는가 | [PRD](docs/PRD.md) |
| 기능과 권한은 어떻게 동작하는가 | [SPEC](docs/SPEC.md) |
| 어떤 화면이 있고 어떻게 이동하는가 | [IA](docs/IA.md) |
| 시안과 컴포넌트의 기준은 무엇인가 | [DESIGN](DESIGN.md) |
| 채용공고·뉴스레터를 어떻게 모으고 관리하는가 | [CONTENT-SOURCES](docs/CONTENT-SOURCES.md) · [GeekNews·요즘IT 자동 수집](docs/GEEKNEWS.md) |
| 로그인·DB·운영 배포는 어떻게 구성하는가 | [LIVE-PLAN](docs/LIVE-PLAN.md) |
| 통계를 어떻게 수집하고 검수하는가 | [ANALYTICS](docs/ANALYTICS.md) |
| 오류 수집과 Slack 알림은 어떻게 동작하는가 | [MONITORING](docs/MONITORING.md) |
| 무엇을 테스트했는가 | [QA](docs/QA.md) · [보안 검토](docs/SECURITY-REVIEW.md) |
