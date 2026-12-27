# 시안 캡처 도구

실행 중인 **데모 앱의 화면(DOM)을 정적 HTML로 저장**하고 데스크톱(1280)·모바일(375) 스크린샷을 찍어요. `design/pages/*.html`과 `design/screens/*.png`를 만드는 도구예요. 마크업을 손으로 다시 쓰지 않아서 시안이 앱과 어긋나지 않아요.

## 준비물

- **데모 앱 실행**: `cd app && pnpm dev` (`http://localhost:5190`). 데모 모드가 아니면 도구가 실행을 거부해요. 실제 모드 화면을 뜨면 실제 회원 데이터가 시안에 남을 수 있어서예요.
- **ego 브라우저**: `ego-browser` 명령을 쓸 수 있어야 해요(ego lite). Chrome이나 Playwright는 쓰지 않아요.
- Node.js(앱과 같은 버전). `pnpm install`이나 별도 서버는 필요 없어요. 스크린샷은 `file://`로 열어요.
- Python 3: `tools/`의 도구를 쓸 때만. `sheet.py`만 Pillow가 더 필요해요.

## 실행

저장소 루트에서 실행해요.

```sh
# 전체: 화면 93개 HTML + 스크린샷 (약 3~4분)
node scripts/design-capture/run.mjs

# 골라서: 이름은 시안 파일 이름(확장자 없이)이에요
node scripts/design-capture/run.mjs --only SCR-JOB-01-jobs,CMP-DRAWER
ONLY=SCR-JOB-01-jobs,CMP-DRAWER node scripts/design-capture/run.mjs

node scripts/design-capture/run.mjs --list        # 화면 이름 목록
node scripts/design-capture/run.mjs --no-shots    # HTML만
node scripts/design-capture/run.mjs --shots-only  # 이미 있는 HTML의 스크린샷만

# 다른 주소의 앱, 다른 출력 폴더 (시안을 덮어쓰지 않고 비교할 때)
DESIGN_CAPTURE_APP=http://localhost:5195 DESIGN_CAPTURE_OUT=/tmp/design-check \
  node scripts/design-capture/run.mjs
```

| 환경 변수 | 기본값 | 뜻 |
|---|---|---|
| `DESIGN_CAPTURE_APP` | `http://localhost:5190` | 데모 앱 주소 |
| `DESIGN_CAPTURE_OUT` | `design/` | 출력 폴더. `pages/`와 `screens/`가 이 아래에 생겨요 |
| `ONLY` | (없음) | `--only`와 같아요. 둘 다 있으면 `--only`를 써요 |

`ego-browser`에 넘기는 스크립트는 환경 변수를 읽지 못해요. 그래서 `run.mjs`(일반 Node)가 환경 변수와 옵션을 읽고, 설정값을 적어 넣은 스크립트를 `ego-browser nodejs`의 표준 입력으로 보내요. `ego-browser`를 직접 부를 필요는 없어요.

출력 폴더가 `design/`이 아니면 `tokens.css`·`components.css`를 그 폴더에 복사해요(이미 있으면 그대로 둬요).

전체 실행은 `pages/`에 있는 손으로 만든 시안의 스크린샷도 다시 찍어요.

화면 하나가 실패해도 나머지는 계속 찍고, 마지막에 실패 목록을 보여 주며 종료 코드 1로 끝나요.

## 시간을 2026-12-18 23:00(KST)으로 고정하는 이유

데모 시드 데이터(게시글·댓글·공고·소식)가 2026-12-18까지의 날짜로 적혀 있어요. 실제 오늘 날짜로 찍으면 D-day, NEW 배지, "오후 2:20" 같은 상대 표시, 마감 여부가 날마다 달라져요. 페이지의 `Date`를 시드의 마지막 시각 바로 뒤로 바꿔서, 언제 실행해도 같은 화면이 나오게 해요(`lib/capture.mjs`의 `FREEZE`).

또 화면마다 데모 저장소(`localStorage`)를 비우고 시작해요. 그래서 골라서 실행해도 전체 실행과 같은 HTML이 나와요. **ego 브라우저에서 같은 주소의 데모에 저장해 둔 내용은 지워져요.**

## 구성

| 파일 | 하는 일 |
|---|---|
| `run.mjs` | 진입점. 옵션·환경 변수 처리, 데모 앱 확인, ego 실행과 정리 |
| `screens/*.mjs` | **캡처할 화면 목록**. `screens/index.mjs`가 모아요 |
| `screens/links.mjs` | 앱 주소 → 시안 파일(시안끼리 링크를 잇는 규칙) |
| `lib/capture.mjs` | 데모 상태 전환, 시간 고정, HTML 저장 |
| `lib/shots.mjs`, `lib/session.mjs` | 스크린샷, ego 안에서 도는 본체 |
| `tools/cmp00.py`, `tools/index_gen.py`, `tools/sheet.py` | 모음 시안·목록 갱신, 접촉 시트 |
| `assets/photo.png` | 사진 맞추기 창 시안에 올리는 테스트 이미지 |

## 화면 새로 추가하기

1. `screens/`의 알맞은 파일에 한 줄을 더해요.

   ```js
   { file: 'SCR-XXX-01-name', title: 'SCR-XXX-01 화면 이름', who: 'member', path: '/주소' }
   ```

   - `who`: 데모 상태. `guest`(비로그인)·`pending`(승인 대기)·`noprofile`(프로필 미등록)·`member`(수강생)·`admin`(관리자)
   - `before({ page, app })`: 이동하기 전에 데모 저장소를 고칠 때(`editStore`, `loginAs`)
   - `after({ page, app })`: 창을 열거나 입력하는 것처럼 찍기 전에 할 일
   - `width`: 모바일 폭으로 HTML을 뜰 때(기본 1280)
2. 새 주소면 `screens/links.mjs`에도 규칙을 더해요.
3. `--only SCR-XXX-01-name`으로 찍어 확인해요.
4. 아래처럼 `index.html`에 넣어요.

`page`는 ego의 Page예요. Playwright와 달라서 `ego-browser skill` 안내에 있는 API만 써요.

## `index.html`과 `CMP-00-components` 갱신

두 파일은 `run.mjs`가 만들지 않아요.

**목록 `design/index.html`**: 새 시안을 `tools/index_entries.json`에 적고 실행해요. 이미 있는 항목의 설명은 `index.html`이 원본이라 그대로 둬요. 목록과 `pages/`의 파일이 안 맞으면 고치지 않고 알려 줘요. 적을 것이 없으면 장수만 다시 계산해요.

```json
{ "SCR-XXX-01-name": { "sid": "SCR-XXX-01", "name": "화면 이름", "state": "상태(없으면 빼요)", "desc": "한 줄 설명", "after": "SCR-XXX-01-바로-앞에-올-시안" } }
```

```sh
python3 scripts/design-capture/tools/index_gen.py
```

**모음 시안 `design/pages/CMP-00-components.html`**: 캡처해 둔 시안에서 조각을 잘라 와 `cmp00.py`의 `SECTIONS`에 있는 절(드롭다운·보기 전환·필터·툴팁·홍보 태그·편집기·사진 맞추기)을 바꿔요. 새 컴포넌트는 `SECTIONS`에 더해요. 나머지 절은 손으로 관리해요. 다시 실행해도 안전해요.

```sh
python3 scripts/design-capture/tools/cmp00.py
node scripts/design-capture/run.mjs --shots-only --only CMP-00-components
```

두 Python 도구도 `DESIGN_CAPTURE_OUT`을 따라요.

**접촉 시트(선택)**: 스크린샷을 모아 훑어볼 때 써요.

```sh
python3 scripts/design-capture/tools/sheet.py desktop /tmp/sheet.png        # 처음 12장
python3 scripts/design-capture/tools/sheet.py mobile /tmp/sheet.png 12 24   # 13번째부터 24장
```

## 알려진 한계

- **`design/components.css`는 자동으로 안 맞춰져요.** `app/src/styles/`를 이어 붙인 사본이라, 앱 스타일이 바뀌면 손으로 옮겨야 스크린샷에 반영돼요.
- **손으로 만든 시안은 캡처하지 않아요.** `CMP-00-components`와 `SCR-ADMIN-01-jobs-dev`·`SCR-ADMIN-03-news-dev`·`SCR-ADMIN-06-collect-dev`예요. 데모가 개발계 전용 기능의 모양을 보여 주게 되면서 `SCR-ADMIN-01-jobs`·`-03-news`·`-06-collect`에도 같은 기능이 찍혀요.
- `SCR-MEM-01-members-empty`는 데모에 수강생이 항상 있어서 빈 상태 마크업을 스크립트가 넣어요. 앱의 `Empty` 컴포넌트나 문구가 바뀌면 `screens/profile-members.mjs`도 고쳐요.
- 버튼 글자·클래스 이름으로 요소를 찾아요. 앱에서 이름이 바뀌면 그 화면이 `FAIL`로 나와요.
- **스크린샷 PNG는 다시 찍으면 일부가 바이트 단위로 달라져요.** 글자 가장자리 같은 렌더링 잡음이에요(HTML은 같아요). 바뀐 화면만 `--only`로 찍으면 불필요한 변경이 줄어요.
- **진행 상황은 실행이 끝난 뒤 한꺼번에 보여요.** `ego-browser`가 출력을 모았다가 내보내요.
- ego 창이 가려져 있으면 전체 페이지 스크린샷이 15초 초과로 멈출 수 있어서, `lib/shots.mjs`가 찍는 동안 화면 녹화(`Page.startScreencast`)를 켜고 실패하면 세 번까지 다시 시도해요.
- 도중에 멈추면 ego에 `aha design capture (…)` 작업 공간이 남을 수 있어요. 다음 실행이 그 공간을 다시 써요.
