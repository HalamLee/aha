# 아하 분석 이벤트 설계 (Tracking Plan)

기준일: 2026-12-19 (처음 쓴 날 2026-12-18, 12-19 사용자 결정 반영 — 노션 구분을 플랫폼으로 바꾸고 알림센터 이벤트를 더함, **사용자 속성 `user_type` 추가·관리자 화면 ID 추가·데모는 분석 꺼짐**) · 도구: **GA4 + Amplitude** (회의 뒤 담당자 요청) · 대상 버전: MVP

어떤 지표를 왜 보는지는 [PRD 4절](PRD.md#4-목표와-성공-지표), 기능 ID는 [SPEC.md](SPEC.md), 화면 ID는 [IA.md](IA.md)에 있어요. 이 문서는 전부 [제안]이에요. 도구를 두 개 쓰는 것만 [회의 뒤 요청]이에요.

## 1. 원칙

1. **두 도구에 같은 이벤트를 같은 이름·같은 속성으로 보내요.** 숫자가 다르면 도구 차이인지 설계 차이인지 헷갈려요. 코드에서는 이벤트를 보내는 곳을 한 군데로 모아 두 도구에 동시에 보내요(10절).
2. **개인을 알아볼 수 있는 정보는 절대 보내지 않아요.** 이름, 이메일, 구글 ID, 사진 주소, 상태 메시지, 성별, 거주지, 글 제목·본문, 댓글 내용, **알림 문구**, 검색어는 보내지 않아요. 회원은 무작위 내부 회원 ID로만 구분해요.
3. **성공한 뒤에 보내요.** 글 등록, 댓글 등록처럼 저장이 필요한 동작은 서버가 성공을 돌려준 뒤에 보내요. 실패한 시도는 세지 않아요.
4. **지표는 "수강생"만 세요.** 사용자 속성 `user_type`이 `student`이고 `is_admin`이 `false`인 회원만 세요. **회원 구분(`user_type`: `student` / `instructor` / `manager`)과 역할(`is_admin`)은 따로예요.** 관리자 역할은 어떤 회원 구분에도 붙을 수 있어서(처음 관리자는 기획·개발에 참여한 수강생 본인) **관리자 본인이 수강생이어도 지표에서는 빠져요.** 강사·매니저와 승인 대기 중인 사람도 `user_type`으로 걸러요(코호트를 따로 만들 필요 없어요). 수강생은 20명, 강사·매니저를 합쳐 약 30명이에요. [사용자 결정, 2026-12-19]
4-1. **데모 배포(`aha-prototype`)에서는 분석이 꺼져 있어요.** 스크립트를 불러오지 않고 아무것도 보내지 않아요. 분석은 **실제 배포(`aha-sesac`)에서만** 켜지고, 켜는 조건은 9.3절에 있어요(실제 모드 + `VITE_ANALYTICS_ENABLED=true` + 키 둘 다 + 운영에서는 정식 호스트).
5. **20명은 아주 작은 표본이에요.** 분석 도구는 "어디서 멈추는가"를 보고, 핵심 숫자(가입·글·댓글 수)는 DB와 맞춰 봐요. 광고 차단 프로그램을 쓰는 사람의 이벤트는 빠질 수 있어요.

## 2. 이름 규칙

| 대상 | 규칙 | 예 |
|---|---|---|
| 이벤트 이름 | 영어 소문자 `snake_case`, **`대상_동작`** 순서, 동작은 현재형 동사 | `post_create`, `like_add` |
| 예외 | GA4가 권장하는 이름이 있으면 그대로 써요 | `page_view`, `login`, `sign_up`, `search` |
| 속성 이름 | 소문자 `snake_case`, 24자 이내 | `post_category`, `is_reply` |
| 속성 값 | 정해진 코드 값(소문자 영어). 화면 글자(한글 이름)는 보내지 않아요 | `free`, `meetup`, `info` |
| 참·거짓 | `is_` 또는 `has_`로 시작, 값은 `true`/`false` | `is_own_content` |
| 길이 | 이벤트 이름 40자, 속성 이름 40자(사용자 속성은 24자), 속성 값 100자(사용자 속성 값은 36자) 이내. 넘으면 GA4가 버려요 | — |
| 금지 | `ga_`, `google_`, `firebase_`로 시작하는 이름, GA4 자동 이벤트 이름(`session_start`, `first_visit`, `user_engagement`) | — |

## 3. 모든 이벤트에 붙는 공통 속성

| 속성 | 값 | 설명 |
|---|---|---|
| `screen_id` | IA의 화면 ID(예: `SCR-BOARD-02`) | 어느 화면에서 일어났는지 |
| `user_state` | `guest` / `no_profile` / `pending` / `member` | 이벤트 시점의 사용자 상태(SPEC 2.1절). `pending`은 강사·매니저 승인 대기. 관리자도 `member`예요. |
| `app_env` | `production` / `local` / `preview` | 운영·로컬 분석 검증을 구분해요. 별도 개발계 프로젝트는 `preview`로 보내며 개발계 전용 수집처에 쌓여요. Vercel Preview 배포도 데모 모드로 분석이 꺼져요 |

**`screen_id`에 새로 생긴 화면 ID** [사용자 결정, 2026-12-19, IA 3절에서 정했어요]: `SCR-ADMIN-07` = 공지 등록·관리(`/admin/notices`), `SCR-ADMIN-08` = 가입 승인(`/admin/approvals`). 2026-12-20에 `SCR-ADMIN-09` = 게시글 관리(`/admin/posts`)를 더했어요. 공지 등록 글쓰기(`/board/new?as=admin`)는 글쓰기 화면과 같은 `SCR-BOARD-03`이에요. 프로토타입 코드(`src/lib/analytics.ts`)는 이 두 화면을 아직 `SCR-ADMIN-NA`로 보내요 — 코드에서 `SCR-ADMIN-07`·`SCR-ADMIN-08`로 바꿔야 해요(문서만 고쳤어요).

## 4. 이벤트 표

`P0`는 월요일 배포에 반드시 들어가야 하는 이벤트예요. P1 기능의 이벤트는 그 기능을 만들 때 함께 넣어요.

### 4.1 방문·가입·로그인

| 이벤트 | 언제 발생 | 속성 | 연결 지표 | 우선 |
|---|---|---|---|---|
| `page_view` | 화면(주소)이 바뀔 때마다 1번 | `page_path`(주소, 쿼리 포함. 단 검색어 `q`는 빼고 보내요. GA4 `page_location`도 같아요), `page_title`(표 아래 메모 참고), 공통 속성 | 방문, 재방문, 리텐션 | P0 |
| `login_click` | 로그인 버튼을 누를 때 | `entry_point`: `header` / `home_hero` / `login_page` / `gate` | 가입 퍼널 | P0 |
| `sign_up` | 첫 로그인 후 가입 동의를 마쳤을 때 | `method`: `google`, **`user_type`: `student` / `instructor` / `manager`(가입 동의 화면에서 고른 회원 구분)** | 가입, 회원 구분별 가입 수 | P0 |
| `approval_resolved` | **관리자가** 가입 승인에서 처리했을 때(서버가 성공을 돌려준 뒤. P1) | `result`: `approve` / `approve_as_student`([수강생으로 바꿔 승인]) / `reject`, `requested_type`: `instructor` / `manager`. 누구인지는 보내지 않아요 | 강사·매니저 승인 대기가 얼마나 걸리는지, 수강생으로 바뀌는 비율 | P1 |
| `login` | 이미 가입한 사람이 로그인에 성공했을 때 | `method`: `google` | 재방문 | P0 |
| `logout` | 로그아웃할 때 | — | — | P0 |
| `withdraw_complete` | 회원 탈퇴가 서버에서 끝났을 때(탈퇴를 누른 때가 아니라 성공한 뒤) | `user_type`: `student` / `instructor` / `manager`(내 정보가 있을 때만). 이름·이메일은 보내지 않아요 | 탈퇴 수, 회원 구분별 이탈 | P1 |
| `gate_view` | 로그인 필요 창·프로필 등록 필요 창·**승인 대기 안내 창**이 뜰 때 | `gate_type`: `login` / `profile` / **`pending`**(승인 대기 안내 창, 강사·매니저 · [사용자 결정, 2026-12-19]), `trigger`: `post_view` / `post_write` / `comment` / `like` / `footer_contact`(푸터 [관리자 문의]) / `scrap`(`scrap_target`: `post` / `job` / `news`을 함께 보내요. 소식 상세·**소식 목록 카드**는 비로그인도 열려서 비로그인이 스크랩을 누르면 이 이벤트로 로그인 유도가 잡혀요) / `member_list` / `author_click`(글쓴이 이름·사진 → 수강생 카드 창) / `my_page` / `job_list` / `job_detail`(채용공고 목록·상세는 비로그인에게 **잠금 화면**이라 잠금 화면이 뜰 때 `gate_type` = `login`으로 보내요, PRD 12절 17번 확정) | 막힌 곳 찾기 | P0 |
| `gate_cta_click` | 그 창의 버튼(로그인·프로필 등록)을 누를 때 | `gate_type`, `trigger` | 게이트 전환율 | P0 |
| `error_view` | 오류 안내가 뜰 때 | `error_type`: `network` / `server` / `not_found` / `forbidden` / `login_failed` | 가드레일 | P0 |

> **화면 제목 메모:** GA4는 브라우저 탭 제목(`page_title`)을 자동으로 모아요. **수강생 목록 화면의 탭 제목에 이름을 넣지 마세요**("수강생 | 아하"로 고정, 카드 강조로 이동해도 같아요). 게시글 상세도 "게시글 | 아하"로 고정하길 권해요(제목에 다른 사람 이름이 들어갈 수 있어요). 채용·소식 상세도 "채용공고 | 아하"·"소식 | 아하"로 고정해요(공고·뉴스레터 제목이 분석 도구에 쌓이지 않게).

### 4.2 프로필·수강생

| 이벤트 | 언제 발생 | 속성 | 연결 지표 | 우선 |
|---|---|---|---|---|
| `profile_start` | 프로필 등록 화면에 들어올 때 | `entry_point`: `onboarding` / `banner` / `gate` / `my_page` | 프로필 등록 퍼널 | P0 |
| `profile_complete` | 프로필 등록 저장에 성공했을 때(처음 1번) | `purpose`, `prev_job_count`, `target_job_count`, `optional_filled_count`(선택 항목을 몇 개 채웠는지, 0~3: 상태 메시지·이전 도메인·희망 도메인. **사진·성별·거주 지역은 필수라 세지 않아요**(거주 지역은 2026-12-19에 필수로 바뀌었어요)). **수강생에게만** 보내요 — 강사·매니저는 사진·이름·상태 메시지만이라 이 값들이 없어요(그때는 `user_type`만) | 프로필 등록 | P0 |
| `profile_photo_upload` | 프로필 사진을 올리려고 파일을 골랐을 때(성공·실패 모두) | `result`: `success` / `invalid_type`(이미지 아님) / `too_large`(5MB 초과) / `upload_error`(저장소 오류), `context`: `onboarding` / `profile_edit`. 파일 이름·주소·크기 값은 보내지 않아요 | 등록 단계별 이탈(사진에서 막히는지) | P0 |
| `profile_skip` | [나중에 하기]를 누를 때 | — | 등록 이탈 | P0 |
| `profile_update` | 프로필 수정 저장에 성공했을 때 | `changed_fields`: 바뀐 항목 **이름**만, 쉼표로(`status_message,target_jobs`). 값은 보내지 않아요 | — | P0 |
| `member_list_view` | 수강생 목록 화면이 열릴 때 | `entry`: `menu` / `home` / `post_author` / `comment_author` / `direct`, `is_focus`: 이름을 눌러 특정 카드로 강조 이동했는지(`true`/`false`) | 서로를 찾아보는가, 교류 퍼널 | P0 |
| `member_list_scroll` | 수강생 목록에서 카드 목록의 50%, 100% 지점을 처음 지나갈 때(한 방문당 각 1번) | `depth_pct`: `50` / `100`, `card_count`(목록에 있던 카드 수) | 서로를 찾아보는가 | P0 |
| `member_card_open` | 게시글 상세·댓글에서 글쓴이 이름·사진을 눌러 **수강생 카드 창(모달)** 이 열릴 때(2026-12-19, 페이지 이동이 없어 `member_list_view`가 생기지 않으므로 "프로필 조회"를 이 이벤트가 대신해요) | `entry`: `post_author` / `comment_author`, `is_own`(내 카드인지, `true`/`false`), **`card_kind`: `student` / `staff`(강사·매니저 간단 카드)**. 누구의 카드인지는 보내지 않아요 | 서로를 찾아보는가, 교류 퍼널 | P0 |

- 누가 누구를 봤는지는 남기지 않아요(`target_member_id` 없음). 강조 이동한 카드가 누구인지도 보내지 않아요. 목록에 들어왔다는 사실, 이름을 눌러 왔는지 여부, 얼마나 내렸는지만 봐요.
- **PRD "수강생 카드 열람" 지표** = 한 수강생이 `member_card_open`(남의 카드, `is_own` = false)을 했거나, 로그인·프로필 등록 뒤 이어져 `member_list_view`(`is_focus` = true)를 했거나 `member_list_scroll`(`depth_pct` = 50 이상)에 도달한 수. 내 이름을 눌러 마이페이지로 간 것은 세지 않아요(수강생 목록으로 가지 않아요).
- 이전의 `member_profile_view`(상세 열람)는 상세 화면 삭제와 함께 없앴어요. `member_filter_apply`(수강생 필터)는 2026-12-19에 수강생 목록의 필터·검색을 없애면서 함께 삭제했어요.

### 4.3 게시판

| 이벤트 | 언제 발생 | 속성 | 연결 지표 | 우선 |
|---|---|---|---|---|
| `board_category_select` | 카테고리 탭을 바꿀 때 | `post_category`: `all` / **`notice`(공지)** / `free` / `meetup` / `info` / `ask`(문의/건의) | 카테고리 관심도 | P0 |
| `post_view` | 게시글 상세를 열 때 | `post_id`, `post_category`, `source`: `home_card` / `board_list` / `my_scraps` / `direct`, `is_own_content`, `author_is_admin` | 읽기, 교류 퍼널 | P0 |
| `post_create` | 글 등록에 성공했을 때 | `post_id`, `post_category`, `title_length`, `body_length`, `has_link`, **`as_admin`**(관리자 모드로 쓴 글인지, 공지 등록 포함) | 첫 참여, 수강생 글 수(`as_admin` = false인 글만) | P0 |
| `post_update` | 글 수정에 성공했을 때 | `post_id`, `post_category` | — | P0 |
| `post_delete` | 글 삭제에 성공했을 때 | `post_id`, `post_category`, `deleted_by`: `author` / `admin`, `comment_count` | 가드레일 | P0 |
| `comment_create` | 댓글·대댓글 등록에 성공했을 때 | `post_id`, `post_category`, `is_reply`, `is_on_own_post`, `post_author_is_admin`, `body_length`, **`as_admin`**(관리자로 단 댓글인지) | 첫 참여, 답이 달린 글, 북극성 | P0 |
| `comment_update` | 댓글 수정에 성공했을 때 | `post_id`, `is_reply` | — | P0 |
| `comment_delete` | 댓글 삭제에 성공했을 때 | `post_id`, `is_reply`, `deleted_by`, `has_replies` | 가드레일 | P0 |
| `like_add` | 좋아요를 켤 때(저장 성공 뒤) | `target_type`: `post` / `comment` / `reply`, `post_id`, `post_category`, `is_own_content` | 북극성 | P0 |
| `like_remove` | 좋아요를 끌 때 | `target_type`, `post_id` | — | P0 |
| `search` | 검색을 실행할 때(입력이 0.8초 멈춘 뒤, 두 글자 이상, 같은 검색어는 1번) | `search_target`: `board` / `job`(채용 목록 검색). 수강생 검색은 화면이 없어 제외했어요, `term_length`, `result_count`. **검색어는 보내지 않아요** | — | P1 |

- `post_id`는 DB의 글 번호예요. 글 제목은 보내지 않고, 필요하면 DB에서 번호로 찾아요.
- **익명·문의/건의(AHA-76):** `post_category` = `anon` / `ask`인 이벤트에는 `post_id`·`target_id`를 보내지 않아요. 댓글 수정·삭제와 글 스크랩에도 `post_category`를 함께 보내요. `board_category_select`에는 `anon` 값이 더해져요.
- 게시글 상세·수정의 `page_path`는 모든 글에서 `/board/:id`이고, `screen_dwell`의 게시글 `content_id`는 보내지 않아요.
- 한계: Clarity는 화면을 녹화하고 내부 회원 ID로 구분해요. 익명 화면의 글자는 `data-clarity-mask`로 가리지만 녹화에 주소(글 ID)는 남을 수 있어요.
- **북극성 "주간 교류 수강생 수"** = 한 주에 `comment_create`(`is_on_own_post` = false) 또는 `like_add`(`is_own_content` = false)를 1번 이상 한 수강생(`is_admin` = `false`) 수.

### 4.4 스크랩·채용·소식·홈

| 이벤트 | 언제 발생 | 속성 | 연결 지표 | 우선 |
|---|---|---|---|---|
| `scrap_add` | 스크랩을 켤 때 | `target_type`: `post` / `job` / `news`, `target_id`, `source`: `post_detail` / `job_detail` / `job_list` / `news_detail` / `news_list`(목록 카드의 스크랩 버튼) | 다시 볼 가치 | P0(글·채용·소식 모두, 2026-12-19 사용자 결정) |
| `scrap_remove` | 스크랩을 끌 때 | `target_type`, `target_id`, `source`: `post_detail` / `job_detail` / `job_list` / `news_detail` / `news_list` / `my_page` | — | P0 |
| `job_view` | 채용공고 상세를 열 때 | `job_id`(아하 내부 번호), `job_role`, `career_level`, `job_domain`(모두 SPEC 8.3절 코드. `career_level`은 연차가 적힌 공고를 `exp` 하나로 보내요), `is_closed`, `has_body`(원문 본문이 있었는지), `job_platform`: `wanted` / `saramin` / `jobkorea` / `remember` / `rocketpunch` / `jumpit` / `company` / `etc`(SPEC 8.3절 플랫폼 코드), `source`: `home_card` / `jobs_page` / `my_scraps` / `direct` | 정보 가치, 상세 열람 | P0 |
| `job_click` | **상세 안에서** 원문 링크를 누를 때(새 탭) | `job_id`, `job_role`, `career_level`, `job_domain`, `is_closed`, `job_platform`(대표 링크의 플랫폼), `link_platform`(상세에서 누른 버튼의 플랫폼, 같은 8개 코드. 링크가 여럿인 공고의 [○○에서 보기]를 구분해요. `my_scraps`에는 없어요, 2026-12-20), **`click_location`**: `detail_top`(위쪽 [원문에서 지원하기]) / `detail_notice`("수집한 내용이에요" 안내의 [원문 보기]) / `detail_bottom`(본문 끝 [원문에서 지원하기]) / `my_scraps`(마이페이지 스크랩 줄의 [원문 보기]) | 정보 가치, 지원 의향 | P0 |
| `news_view` | 소식 상세를 열 때 | `news_id`(아하 내부 번호), `news_category`: `fintech` / `pm` / `dev`, `news_platform`: `email` / `web` / `geeknews` / `etc`, `has_body`(원문 본문이 있었는지), `source`: `home_card` / `news_page` / `my_scraps` / `direct` | 정보 가치, 출처별 반응 | P0 |
| `news_click` | **상세 안에서** 원문 링크를 누를 때(새 탭) | `news_id`, `news_category`, `news_platform`, **`click_location`**: `detail_top` / `detail_bottom` / `my_scraps` | 정보 가치 | P0 |
| `detail_scroll` | 채용·소식 상세의 본문을 50%, 100% 지점까지 읽었을 때(한 번 열 때마다 각 1번) | `content_type`: `job` / `news`, `content_id`, `depth_pct`: `50` / `100`, `is_expanded`("더 보기"를 눌렀는지) | 본문을 실제로 읽는가 | P1 |
| `list_page_change` | 게시판·채용·소식 목록에서 쪽 번호·이전·다음을 눌러 쪽을 바꿀 때(CMP-PAGINATION) | `list_type`: `board` / `job` / `news`, `page`(이동한 쪽, 1부터) | 목록을 어디까지 훑는가 | P1 |
| `news_category_select` | 소식 분류 탭을 바꿀 때 | `news_category` | — | P1 |
| `job_filter_apply` | 채용 **도메인**·**지역** 필터([도메인 ▾]·[지역 ▾] 드롭다운, **여러 개 선택**)를 바꿀 때마다 1번. [모두 지우기]도 1번이에요(직무 필터는 없어요, 2026-12-19 결정. 지역은 2026-12-23에 더했어요. 경력만 바꾸면 보내지 않아요) | `job_domains`(고른 도메인의 SPEC 8.3절 코드 배열, 없으면 빈 배열), `domain_count`(몇 개 골랐는지), **`job_regions`**(고른 공고 지역 코드 배열 `seoul` / `gyeonggi`, 없으면 빈 배열. 공고의 지역이고 회원의 거주지가 아니에요), **`region_count`**(몇 개 골랐는지), `result_count`(바꾼 뒤 보이는 공고 수), `action`: `select` / `remove` / `clear_all`(방금 바꾼 필터가 비었거나 [모두 지우기]). 어느 쪽을 바꿔도 도메인·지역의 지금 선택을 함께 보내요 | — | P1 |
| `home_section_click` | 홈 카드에서 무언가를 누를 때 | `section`: `board_card` / `job_card` / `news_card`, `action`: `item` / `more` | 홈 배치 판단 | P0 |

- 수강생 카드에는 쓴 글 영역이 없어서(2026-12-19 결정) "카드의 쓴 글 클릭" 이벤트는 만들지 않아요. 수강생 카드를 봤는지는 4.2절의 카드 열람 정의로 세요. 내가 쓴 글·댓글 탭(P1)을 열 때의 이벤트는 그 기능을 만들 때 함께 넣어요.
- 목록·홈 카드를 누르는 것은 `home_section_click`(홈) 또는 `job_view`·`news_view`(상세 도착)로 세고, **원문 사이트로 나가는 클릭은 `job_click`·`news_click`만** 세요. 예전에는 목록 카드에서 바로 원문을 열었지만 이제는 상세를 거쳐요.
- 클릭 위치(`click_location`)로 "본문을 읽고 지원하러 갔는지(`detail_bottom`)" 와 "본문을 안 읽고 바로 갔는지(`detail_top`)"를 구분해요.

- 채용·소식은 **Claude가 모아 관리자 등록 폼으로 넣고**(노션 연결 없음), 긱뉴스는 서버가 자동으로 읽어요. 둘 다 수강생이 하는 일이 아니라서 분석 이벤트가 없고, 등록·수집 결과는 DB(SPEC 12절)에 남아요. 관리자의 숨김·등록·수정·[지금 읽기]도 분석 도구로 세지 않아요(수집 현황은 관리자 화면이 DB에서 직접 세요).
- 채용·소식 제목, 회사 이름, 원문 주소, **원문 본문(채용·소식 모두)** 은 보내지 않아요. 필요하면 아하 내부 번호로 DB에서 찾아요.

### 4.4.1 알림센터 (SPEC NOTI-01~03, P1)

알림센터는 P1이라 기능을 붙일 때 함께 넣어요. 알림 제목·글 제목·보낸 사람 이름은 보내지 않아요.

| 이벤트 | 언제 발생 | 속성 | 연결 지표 | 우선 |
|---|---|---|---|---|
| `notification_open` | 헤더 종을 눌러 팝오버를 열 때 | `unread_count`(열 때 안 읽은 개수. 화면 배지는 10 이상이면 "9+"지만 보내는 값은 실제 개수, 99 넘으면 99), `has_unread`(true/false), `device`는 공통 속성 | 알림을 보는 사람 비율, 알림이 방문을 부르는지 | P1 |
| `notification_click` | 알림 항목을 눌러 이동할 때 | `notif_type`: `comment` / `reply` / `deadline`, `deadline_stage`(`d3` / `d1` / `d0`, 마감 알림일 때만), `was_unread`, `list_filter`: `all` / `comment` / `deadline` | 알림 종류별 클릭률, 마감 알림이 공고 상세 방문으로 이어지는지 | P1 |
| `notification_filter` | 팝오버에서 필터 칩을 바꿀 때 | `list_filter`: `all` / `comment` / `deadline` | 필터를 쓰는지(안 쓰면 칩을 없앨 근거) | P1 |
| `notification_read_all` | [모두 읽음]을 누를 때 | `unread_count`(누르기 전 개수) | 알림을 쌓아 두는 정도 | P1 |

- 알림을 눌러 도착한 글·공고 화면은 기존 `post_view`·`job_view`의 `source`에 **`notification`** 값을 더해 구분해요(`source`: `home_card` / … / `notification`). 
- 알림이 만들어지는 일(댓글이 달림, 마감이 다가옴)은 서버에서 일어나서 이벤트가 없어요.
- GA4 사용자 정의 차원은 늘리지 않아요(`notif_type`은 이벤트 매개변수라 필요하면 9.1절 절차로 등록).


### 4.6 머문 시간

| 이벤트 | 언제 발생 | 속성 | 연결 지표 | 우선 |
|---|---|---|---|---|
| `screen_dwell` | 화면을 떠날 때(다른 화면으로 이동, 탭이 숨겨질 때, 창을 닫을 때) | `page_path`(떠난 화면 주소), `duration_sec`(그 화면을 본 시간, 초), `content_type`: `post` / `job` / `news`와 `content_id`(글·공고·소식 상세일 때만, 아하 내부 번호) | 화면별 머문 시간, 본문을 얼마나 보는가 | P1 |

- **보이는 시간만 세요.** 다른 탭에 가 있거나 창을 내려 둔 시간은 빼요.
- 1초 미만은 보내지 않아요. 한 번에 보내는 값은 최대 1800초(30분)예요(켜 둔 채 자리를 비운 경우를 줄이려고).
- 탭을 떠났다 돌아오면 같은 화면에서 여러 번 올 수 있어요. 화면별 머문 시간은 `duration_sec`을 **합산해서** 봐요.

### 4.7 화면 녹화·히트맵 (Microsoft Clarity) [사용자 결정, 2026-12-21]

GA4·Amplitude가 "무엇이 몇 번"이라면 Clarity는 "어디를 누르고 어디서 헤맸는지"를 화면 녹화와 히트맵으로 봐요. 이벤트를 따로 보내지 않고, 켜져 있으면 스스로 기록해요.

| 항목 | 내용 |
|---|---|
| 켜지는 조건 | 위 분석 조건(live·ANALYTICS_ENABLED·정식 주소)에 더해 `VITE_CLARITY_ID`(프로젝트 ID)가 있을 때만. 개발계·운영은 프로젝트를 따로 만들어 환경 변수에 넣어요 |
| 개인정보 | 화면을 코드로 가리지 않아요(실명제 서비스라 사용자가 마스킹 해제를 결정, 2026-12-21). 이름·사진·글·댓글·프로필·관리자 화면(회원 목록·승인 대기자 이름)이 녹화에 보일 수 있어요. 서버는 이메일을 화면 응답에 넣지 않아 이메일은 녹화에 안 보여요. 비밀번호 등 민감 입력란은 Clarity 기본 설정으로 가려져요. 다시 가리려면 `startClarity`에서 `#root`에 `data-clarity-mask="true"`를 걸어요 |
| 사용자 | `identify`에 내부 회원 ID만 넘겨요. 이름·이메일은 보내지 않아요. 로그아웃해도 Clarity는 세션을 끊지 않아서, 같은 컴퓨터에서 다른 사람이 로그인하면 그때 새 ID로 바뀌어요 |
| 보안 정책(CSP) | `script-src`·`connect-src`에 `https://*.clarity.ms`, `connect-src`에 `https://c.bing.com`(app/vercel.json). `img-src`는 늘리지 않았고(imageUrls 테스트가 새 출처를 막아요), 개발계 콘솔에 위반이 나오면 그때 더해요 |
| 보관 | 녹화 30일, 즐겨찾기·표본 녹화·히트맵 최대 9개월(Microsoft Learn 데이터 보관 문서 기준, 2026-12-21 확인. 예전 문서의 13개월은 폐기) |
| 고지 | 처리방침 1·3·5·9절에 사용 사실, 목적, 보관, 국외 이전(Microsoft)을 적었어요. 가입 동의 창에는 따로 넣지 않고 처리방침 고지로 갈음해요 |
| 확인할 것 | 개발계에서 녹화를 재생해 화면이 읽히는지, 화면 이동이 쪽(페이지)별로 잡히는지, 콘솔에 CSP 위반이 없는지 |

### 4.5 GA4에서 "주요 이벤트(전환)"로 표시할 것

`sign_up`, `profile_complete`, `post_create`, `comment_create` 네 개예요. 이벤트가 한 번 들어온 뒤 GA4 관리 화면에서 표시해요(9.1절).

## 5. 사용자 속성 (User Properties)

로그인에 성공하면 설정하고, 프로필을 등록·수정하면 다시 설정해요. 값은 모두 코드 값이에요(SPEC 4.4절 태그 코드). **수강생 항목(`purpose`·직무·도메인 속성)은 `user_type`이 `student`일 때만 보내요.** 강사·매니저는 `user_type`·`is_admin`·`has_profile`·`cohort`·`signup_date`만 보내요.

| 속성 | 값 | GA4 | Amplitude | 설명 |
|---|---|---|---|---|
| `user_type` | `student` / `instructor` / `manager` | O | O | **회원 구분**(가입 동의 화면에서 고른 값. 승인 대기 중에도 고른 값, 관리자가 바꾸면 바뀐 값). **지표는 `student`만 세요.** 프로토타입 코드의 허용 목록에 이미 들어 있어요 [사용자 결정, 2026-12-19] |
| `is_admin` | `true` / `false` | O | O | **관리자 역할 여부**. 회원 구분과는 따로예요(관리자 본인이 수강생일 수 있어요). 지표는 `false`만 세요. 처음 관리자는 개발자가 DB에서 직접 지정해요 |
| `has_profile` | `true` / `false` | O | O | 프로필 등록 여부 |
| `purpose` | `education` / `job` / `both` | O | O | 참여 목적 |
| `prev_job_main` | 첫 번째로 고른 이전 직무 코드(예: `fin_sales`) | O | O | GA4는 값이 36자까지라 대표 하나만 |
| `target_job_main` | 첫 번째로 고른 희망 직무 코드(예: `pm`) | O | O | 〃 |
| `prev_domain_main` | 첫 번째 이전 도메인 코드, 없으면 `none` | O | O | 〃 |
| `target_domain_main` | 첫 번째 희망 도메인 코드, 없으면 `none` | O | O | 〃 |
| `prev_jobs` | 이전 직무 코드 목록(배열) | X | O | Amplitude는 목록을 받을 수 있어요 |
| `target_jobs` | 희망 직무 코드 목록(배열) | X | O | 〃 |
| `prev_domains`, `target_domains` | 도메인 코드 목록(배열) | X | O | 〃 |
| `cohort` | `sesac_ydp_fintech_pm` | O | O | 다음 기수가 생기면 구분용 |
| `signup_date` | `2026-12-21` 형식(한국 날짜) | O | O | 가입 주차별 비교 |

- **보내지 않는 것:** 이름, 이메일, 구글 ID, 사진(파일·주소), 상태 메시지, **성별, 거주지**. 성별·거주 지역은 필수 항목이 됐지만(거주 지역은 2026-12-19에 필수로 바뀜) 공개 부담이 큰 정보라 분석에는 쓰지 않아요.
- "기타(직접 입력)" 태그는 코드 `etc`만 보내고 직접 쓴 글은 보내지 않아요.
- 기획·개발에 참여한 수강생은 관리자 역할을 가지면 `is_admin` = `true`로 빠지고(회원 구분은 `student`), 가입한 강사·매니저는 `user_type`이 `instructor`·`manager`라 `user_type` 필터로 빠져요. 코호트를 따로 만들 필요가 없어요(분석 도구에 이름은 보내지 않아요).

## 6. 사용자 식별

| 시점 | 할 일 |
|---|---|
| 로그인 전 | 두 도구가 브라우저마다 만드는 익명 ID로 모여요 |
| 로그인·가입 성공 | 두 도구에 **사용자 ID = 내부 회원 ID(무작위 문자열)** 를 설정하고, 5절 사용자 속성을 설정해요. 그 전 익명 기록이 같은 사람으로 이어져요. 이메일이나 구글 ID를 사용자 ID로 쓰지 않아요 |
| 프로필 등록·수정 | 사용자 속성을 다시 설정해요 |
| 로그아웃 | GA4 사용자 ID를 비우고 Amplitude는 초기화(reset)해요. 같은 컴퓨터를 다른 사람이 써도 섞이지 않아요 |

- Amplitude 사용자 ID는 5자 이상이어야 해요. 무작위 회원 ID(예: UUID)는 충분히 길어요.

## 7. 퍼널·리텐션 정의

모든 정의는 **`user_type` = `student`**, `is_admin` = `false`, `app_env` = `production`만 세요. 시간 기준은 한국 시간(Asia/Seoul), 주는 월요일~일요일이에요.

### 7.1 핵심 퍼널 (가입 → 프로필 → 첫 글·댓글)

| 단계 | 이벤트 | PRD 지표 |
|---|---|---|
| 1. 방문 | `page_view` | — |
| 2. 로그인 시도 | `login_click` | — |
| 3. 가입 | `sign_up` | 가입 16명 |
| 4. 프로필 등록 시작 | `profile_start` | — |
| 5. 프로필 등록 완료 | `profile_complete` | 프로필 등록 15명 |
| 6. 첫 참여 | `post_create` 또는 `comment_create` 첫 1번 | 첫 참여 10명 |

- 퍼널 기간: 가입부터 14일. 각 단계 사이 이탈이 큰 곳을 보고, 특히 4→5(폼이 너무 긴가)와 5→6(무엇을 써야 할지 모르나)을 봐요.

### 7.2 교류 퍼널

`post_view` → `member_card_open`(`entry` = `post_author` 또는 `comment_author`, 즉 이름을 눌러 카드 창 열기) → `comment_create` 또는 `like_add`, 같은 날 안에.

### 7.3 게이트 퍼널

`gate_view`(`gate_type` = `profile`) → `gate_cta_click` → `profile_complete`. 어느 `trigger`에서 가장 많이 등록으로 이어지는지 봐요.

### 7.4 리텐션

| 이름 | 시작 이벤트 | 돌아온 것으로 보는 이벤트 | 기간 |
|---|---|---|---|
| 방문 리텐션 | `sign_up` | `page_view`(로그인 상태) | 주 단위(1주차 → 2주차) |
| 참여 리텐션 | `post_create` 또는 `comment_create` | `post_create`, `comment_create`, `like_add` 중 하나 | 주 단위 |

- PRD 지표 "2주차 재방문 10명"은 방문 리텐션의 1주차 → 2주차 값이에요.
- 2주 동안은 주 단위 두 칸뿐이라 곡선보다는 **누가 돌아왔고 누가 안 왔는지** 명단 수준으로 봐요(Amplitude의 사용자 목록, 이름 대신 회원 ID → DB에서 확인).

### 7.5 만들어 둘 보드 (Amplitude 기준)

1. 핵심 퍼널(7.1) 2. 주간 교류 수강생 수(북극성) 3. 카테고리별 글·댓글 수 4. 채용·소식 상세 열람·원문 클릭(`click_location`별) vs 게시판 참여 비교 5. 게이트 노출·전환 6. 오류(`error_view`) 수.

## 8. 개인정보 처리방침에 적을 내용 메모

법률 자문이 아니에요. 공개 전에 담당자가 확인하고, 가능하면 법률 검토를 받아요.

| 항목 | 적을 내용(초안) |
|---|---|
| 수집 항목 | (필수) 구글 계정의 이메일, 이름, 구글 고유 식별자 / 이름, 참여 목적, 이전·희망 직무, **프로필 사진 파일(직접 올린 것, 256px로 줄여 저장)**, **성별**, **거주 지역(시/도, 구·시·군)** (선택) 상태 메시지, 이전·희망 도메인 / (자동) 서비스 이용 기록, 접속 일시, 쿠키, 브라우저·기기 정보 |
| 수집 목적 | 회원 식별과 로그인, 수강생 간 프로필 공개와 교류 기능 제공, 게시판 운영, 서비스 개선을 위한 이용 통계 분석 |
| 공개 범위 | 프로필은 **프로필을 등록한 회원에게만** 공개. 게시글 작성자 이름은 로그인한 회원에게 공개. 이메일은 공개하지 않음 |
| 보유 기간 | 탈퇴 시 지체 없이 파기(게시글·댓글은 작성자 표시를 "탈퇴한 수강생"으로 바꿔 남김). 분석 데이터는 각 도구의 보존 기간 설정에 따름(GA4 14개월 제안) |
| 처리 위탁·국외 이전 | Google LLC(구글 로그인, Google Analytics 4, 미국), Amplitude Inc.(Amplitude, 미국 또는 EU 데이터 지역), Vercel Inc.(서비스 호스팅, 미국), DB 서비스 제공자(지역은 선택한 곳). 각 항목에 이전 국가, 이전 일시·방법(서비스 이용 시 네트워크로 전송), 이전 항목, 목적, 보유 기간을 적어요. **분석 도구 사용을 계약 이행에 필요한 위탁으로 볼지, 별도 동의가 필요한지 법률 검토가 필요해요** |
| 분석 도구 거부 방법 | 브라우저 설정에서 쿠키 차단, Google 애널리틱스 차단 브라우저 부가기능 안내. 거부해도 서비스 이용에 불이익 없음 |
| 이용자 권리 | 개인정보 열람·정정·삭제·처리 정지 요구, 동의 철회(탈퇴). 프로필 수정은 마이페이지에서, 그 밖에는 관리자 문의 채널로 |
| 분석 도구로 보내지 않는 것 | 이름, 이메일, 성별, 거주지, 글·댓글 내용은 분석 도구로 보내지 않는다는 문장(신뢰를 주는 문장이라 넣길 권해요) |
| 개인정보 보호책임자 | 직책과 연락 채널(실제 이름·연락처는 담당자가 채움) |
| 기타 | 만 14세 미만은 가입 대상이 아님, 시행일, 변경 시 공지 방법 |

## 9. 사용자가 직접 해야 할 준비

개발 시작 전(12-18 밤~12-19 오전)에 끝내 주세요. 관리자가 함께 쓰는 구글 계정으로 만들고, 개인 계정이면 나중에 다른 담당자를 GA4 관리자로 추가해 두세요.

### 9.1 GA4

1. [analytics.google.com](https://analytics.google.com)에 들어가 **관리 → 만들기 → 속성**을 눌러요.
2. 속성 이름 "아하", **보고 시간대: 대한민국**, 통화: 대한민국 원으로 정해요.
3. 비즈니스 정보와 목표는 아무거나 골라도 돼요(나중에 바꿀 수 있어요).
4. **데이터 스트림 → 웹**을 골라 서비스 주소(Vercel 주소, 아직 없으면 임시 주소 뒤 수정)와 스트림 이름을 넣어요.
5. 만들어진 **측정 ID(`G-`로 시작)** 를 복사해 개발자에게 줘요. → `VITE_GA4_ID`
6. 같은 스트림의 **향상된 측정** 설정에서: "브라우저 기록 이벤트 기반 페이지 변경"을 꺼요(화면 이동은 우리가 직접 `page_view`로 보내요, 두 번 세지 않게). "양식 상호작용"과 "사이트 검색"도 꺼요(입력 내용이 섞일 수 있어요). 스크롤·이탈 클릭은 켜 둬도 돼요.
7. **관리 → 데이터 수집 및 수정 → 데이터 보관**에서 이벤트 데이터 보관을 **14개월**로 바꿔요(기본 2개월).
8. Google 신호 데이터 수집은 켜지 않아요(광고 기능이 필요 없어요).
9. 배포 후 이벤트가 들어오면 **관리 → 맞춤 정의**에서 4절 속성(`post_category`, `source`, `is_reply` 등)을 맞춤 측정기준(이벤트 범위)으로, 5절 속성을 맞춤 측정기준(사용자 범위)으로 등록해요. 등록해야 보고서에서 보여요. 등록 전 데이터는 보고서에 소급되지 않으니 **공개 전에** 미리 등록해 두는 게 좋아요.
10. **관리 → 이벤트**에서 4.5절 네 개를 주요 이벤트로 표시해요.

### 9.2 Amplitude

1. [amplitude.com](https://amplitude.com)에서 가입하고 조직을 만들어요. **데이터 저장 지역(US/EU)은 처음에만 고를 수 있어요.** 특별한 이유가 없으면 US로 하고, 처리방침에 적어요.
2. 프로젝트를 두 개 만들어요: `aha-prod`(운영), `aha-dev`(**개발계 배포와 로컬 확인**에 써요). 개발 중 테스트 이벤트가 운영 데이터에 섞이지 않아요. **미리보기(Preview) 배포는 데모로 빌드돼 분석이 꺼져 있어서 `aha-dev` 키를 넣지 않아요.** [사용자 결정, 2026-12-19, LIVE-PLAN 5.5절]
3. 각 프로젝트의 **설정 → API Key**를 복사해 개발자에게 줘요. → `VITE_AMPLITUDE_KEY`(운영과 개발 값이 달라요)
4. **Secret Key는 절대 주지 마세요.** 화면 코드에 들어가면 안 되는 값이에요. API Key는 브라우저에 보여도 되는 값이에요.
5. 프로젝트 설정에서 시간대를 **Asia/Seoul**로 바꿔요.
6. 무료 요금제로 충분해요(약 30명 규모).

### 9.3 환경 변수 이름 (제안)

| 이름 | 값 | 어디에 |
|---|---|---|
| `VITE_GA4_ID` | GA4 측정 ID (`G-…`) | Vercel 프로젝트 설정 → Environment Variables (Production) |
| `VITE_AMPLITUDE_KEY` | Amplitude API Key | **실제 배포(`aha-sesac`)의 Production**에만 `aha-prod` 값. 개발계(`aha-sesac-dev`)와 로컬에는 `aha-dev` 값(Preview·데모 배포에는 넣지 않아요) |
| `VITE_ANALYTICS_ENABLED` | `true` / `false` | **운영(`aha-sesac`)과 개발계(`aha-sesac-dev`)의 Production은 `true`**, 데모·미리보기·로컬 기본값은 `false`(개발 중 기록이 쌓이지 않게). 켜지는 조건은 **실제 모드(`VITE_APP_MODE=live`) + `true` + 키 둘 다**이고, 하나라도 아니면 스크립트도 불러오지 않아요 |
| `VITE_APP_ENV` | `production` / `local` / `preview` | 운영은 `production`, 로컬 분석 검증은 `local`. 별도 개발계는 `preview`(화면 안내 띠 표시) |

- `VITE_`로 시작하는 값은 브라우저에 그대로 보여요. 위 네 개는 보여도 되는 값이지만, **비밀 값(DB 주소, 구글 로그인 비밀키, Amplitude Secret Key, `CRON_SECRET`)은 절대 `VITE_`로 시작하게 하지 않아요.**
- 로컬에서는 `.env.local` 파일에 넣어요. 이 파일은 저장소에 올라가지 않아요(`.gitignore`에 `.env.*`가 있어요). 저장소에는 값 없이 이름만 적은 `.env.example`을 둬요.

## 10. 개발할 때 설치 순서 (요약, 코드 아님)

1. **보내는 곳을 하나로 모아요.** "분석" 모듈 하나를 두고, 화면 코드는 `이벤트 이름 + 속성`만 넘겨요. 이 모듈이 GA4와 Amplitude에 동시에 보내요. 나중에 도구를 바꾸거나 끄기 쉬워요.
2. **속성 허용 목록을 둬요.** 이 모듈이 4·5절에 적힌 속성 이름만 통과시키고 나머지는 버려요. 실수로 이름·이메일이 섞여 나가는 것을 코드에서 막아요.
3. **GA4 연결:** 구글 태그(gtag.js)를 불러오고 측정 ID로 설정해요. 자동 페이지뷰는 끄고(`send_page_view` 끄기) 우리가 보내는 `page_view`만 써요.
4. **Amplitude 연결:** Amplitude 브라우저 SDK(Browser SDK 2, 패키지 `@amplitude/analytics-browser`)를 설치하고 API Key로 시작해요. **자동 수집(autocapture)은 세션만 켜고, 페이지뷰·클릭·폼 자동 수집은 꺼요.** 클릭 자동 수집은 화면 글자(수강생 이름)를 속성으로 모을 수 있어요. IP 주소 수집을 끄는 옵션(`trackingOptions`)은 설치 시점의 공식 레퍼런스에서 확인해 꺼 둬요. EU 지역을 골랐다면 서버 지역도 EU로 맞춰요.
5. **화면 이동:** 라우터에서 주소가 바뀔 때마다 `page_view`를 1번 보내요.
6. **사용자 식별:** 로그인 성공 시 사용자 ID와 사용자 속성 설정, 로그아웃 시 초기화(6절).
7. **이벤트 넣기:** 4절 P0 이벤트를 서버 성공 응답 뒤에 보내요.
8. **켜고 끄기:** `VITE_ANALYTICS_ENABLED`가 `true`가 아니면 아무것도 보내지 않아요.
9. **확인:** 11절 체크리스트.

## 11. 배포 전 검증 체크리스트

- [ ] GA4 **DebugView** 또는 **실시간** 보고서에서 `page_view`, `sign_up`, `profile_complete`, `post_create`, `comment_create`, `like_add`가 보여요
- [ ] (로컬에서 `aha-dev` 키로 확인) Amplitude `aha-dev` 프로젝트의 사용자 조회(User Lookup)에서 같은 이벤트가 같은 이름·속성으로 보여요
- [ ] 로그인 뒤 두 도구에 사용자 ID가 내부 회원 ID로 보이고, 이메일이 아니에요
- [ ] 이벤트·사용자 속성 어디에도 이름, 이메일, 글 내용, 성별, 거주지가 없어요
- [ ] 수강생 목록 화면(카드 강조로 이동했을 때도)과 채용·소식 상세의 탭 제목이 고정 문구이고 이름·공고 제목이 없어요
- [ ] 채용·소식 상세에서 원문 링크를 누르면 `job_click`/`news_click`이 `click_location`과 함께 1번만 들어와요
- [ ] (알림센터는 프로토타입에 있어요. 붙인다면) 종을 열면 `notification_open`, 항목을 누르면 `notification_click`이 `notif_type`과 함께 1번만 들어오고 알림 문구는 어디에도 없어요
- [ ] 도메인·지역 필터를 여러 개 골라도 `job_filter_apply`가 바꿀 때마다 1번만 들어오고, `job_domains`·`job_regions`에 지금 고른 코드가 담겨요
- [ ] 화면 하나를 열었을 때 `page_view`가 1번만 들어와요(두 번 세지 않음)
- [ ] 관리자 역할 회원의 `is_admin`이 `true`로, 강사·매니저의 `user_type`이 `instructor`·`manager`로 들어오고, 수강생이면서 관리자인 사람은 `user_type` = `student` + `is_admin` = `true`로 들어와요(지표에서 빠져요)
- [ ] **데모 배포(`aha-prototype`)·미리보기에서는 분석 요청이 하나도 나가지 않아요**. 개발계(`aha-sesac-dev`)의 요청은 개발계 GA4 측정 ID와 `aha-dev` 키로만 나가요
- [ ] 로그아웃 뒤 다른 계정으로 로그인하면 다른 사용자로 보여요
- [ ] **운영 프로젝트 `aha-sesac`의 Production**에만 `aha-prod` 키가 들어가 있고, 개발계에는 `aha-dev` 키만 있고 Preview·데모에는 키가 없어요
- [ ] 공개 직전에 개발 중 만든 테스트 계정 기록이 운영 프로젝트에 없어요(있으면 `app_env`나 회원 ID로 걸러요)

참고: GA4 이벤트 수집 제한 — [Google Analytics 도움말 "Event collection limits"](https://support.google.com/analytics/answer/9267744?hl=en), Amplitude Browser SDK 2 — [Amplitude 문서](https://amplitude.com/docs/sdks/analytics/browser/browser-sdk-2) (2026-12-18 확인)

## 운영·개발계 환경 분리

- 운영: `https://aha-sesac.vercel.app/#/` — 운영 DB, GA4·Amplitude 수집.
- 개발계: `https://aha-sesac-dev.vercel.app/#/` — 별도 Neon DB, `VITE_ANALYTICS_ENABLED=true`, GA4 속성 `아하 개발계`(`G-EZ2N4KJVGW`)와 Amplitude `aha-dev`. 운영 분석 키는 없어요.
- 개발계 배포도 같은 코드의 live 모드로 빌드하지만, Vercel 프로젝트·DB·인증 비밀 키·OAuth 클라이언트는 독립적이에요. 각 프로젝트 Production 슬롯을 사용하고 Preview에는 운영/개발계 DB를 연결하지 않아요.
- 운영의 기존 `?analytics=off` 링크는 앱이 화면을 그리기 전에 `VITE_DEV_URL`에 지정한 개발계 주소로 이동해요. 해시 경로와 쿼리는 유지해요. 개발계 프로젝트에는 `VITE_DEV_URL`을 넣지 않아요.
- 브라우저 종류나 localStorage의 이전 개발계 설정은 사용하지 않아요. 환경별로 로그인해야 하고, 계정 권한도 각 DB에서 관리해요.
- 개발계 DB에는 첫 관리자의 계정·Google 연결·회원 역할만 준비했어요. 로그인 세션·글·댓글·프로필·사진은 운영에서 복사하지 않았어요.
- 통계 연결 자체의 검증은 개발계(또는 로컬)의 `aha-dev`로 진행해요. 이미 전송한 기록은 소급 삭제하지 않아요.

### 정식 운영 주소와 현재 구현 범위

운영(`VITE_APP_ENV=production`)에서는 `aha-sesac.vercel.app` 호스트에서만 GA4·Amplitude SDK를 시작하고 이벤트·사용자 속성을 전송해요. 같은 운영 빌드라도 Vercel 개별 배포 주소나 다른 별칭에서는 수집하지 않아요. 로컬 분석 검증 조건은 그대로예요.

현재 실제 호출이 구현된 항목은 화면 방문, 가입·로그인·로그아웃, 프로필 작성·수정·사진 업로드 결과, 회원 목록·스크롤·카드 열기, 게시판·글·댓글·좋아요·스크랩, 채용·소식 상세와 원문 클릭, 홈 섹션 클릭, 이용 제한 안내·CTA, 오류 종류, 관리자 승인 처리예요. 위 이벤트 설계표에는 아직 구현되지 않은 항목도 있으며, 검색·필터·알림 이벤트는 현재 호출하지 않아요.

내부 회원 ID와 회원 구분·관리자 여부·프로필 유무·가입일, 수강생의 기수·참여 목적·직무·도메인 선택 코드를 보내요. 이름·이메일·Google ID·사진 URL·상태 메시지·성별·거주지·글 제목/본문·댓글 내용·검색어는 분석 속성 허용 목록에 없어요. 경로의 `?focus=`에는 내부 회원 ID가 포함될 수 있어요. SDK는 브라우저·기기·세션 정보를 덧붙일 수 있어요. Amplitude IP 수집은 꺼져 있어요.

관리자는 `is_admin`으로 구분하며 자동 제외하지 않아요. 운영에서 하는 검수도 기록되므로 기능 검수는 별도 개발계 URL에서 진행해요.
