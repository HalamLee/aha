# 아하 작업 완료와 자동 배포

## GitHub 반영

- 작업은 `main`에서 딴 작업 브랜치(Jira 이슈 번호 이름, 예: `AHA-40`)에서 한다. 이슈 번호가 없으면 용도가 드러나는 이름을 쓴다. 사용자가 별도로 보류하라고 하지 않는 한, 요청받은 수정은 검증 후 범위에 맞게 작업 브랜치에 커밋하고 push한다.
- 개발계 확인: 작업 브랜치를 `dev`에 병합(merge commit)해 push하면 개발계에 배포된다. `dev`는 개발계에서 확인하는 용도의 통합 브랜치이고, 아직 운영에 올리지 않을 작업이 들어 있을 수 있다.
- 운영 반영: 개발계에서 확인한 뒤 **작업 브랜치를 `main`으로 PR**한다. `dev` → `main` PR은 만들지 않는다(`dev`에 운영에 올리지 않을 작업이 섞여 같이 올라가기 때문이다). 운영에 올리지 않을 작업은 `dev`에만 병합하고 `main` PR을 열지 않는다. PR은 사용자가 요청할 때만 병합하며, squash·rebase 대신 merge commit을 쓴다.
- `main`에는 직접 push하지 않는다(GitHub 브랜치 보호로 막혀 있다). 보호 설정을 끄거나 우회하지 않는다.
- `main`에 병합한 뒤에는 `main`을 `dev`에 병합해 두 브랜치가 어긋나지 않게 한다. 보류한 작업을 나중에 올릴 때는 먼저 `main`을 그 작업 브랜치에 병합해 충돌과 마이그레이션 번호 겹침(`app/migrations/`)을 확인한 뒤 PR한다.
- 로컬 수정이나 Vercel 수동 배포만으로 완료했다고 보고하지 않는다. push 후 원격 커밋 일치 여부를 확인한다.
- 작업 범위 밖의 기존 변경과 `.bkit/` 같은 사용자 미추적 파일은 커밋하지 않는다.
- Jira 이슈 작업은 브랜치 이름이나 PR 제목에 이슈 번호(예: `AHA-40`)를 넣는다. PR이 열리거나 고쳐지거나 병합되면 `.github/workflows/jira-pr-sync.yml`이 그 이슈 본문 끝의 "PR #N · 제목" 구역에 PR 링크·상태·본문을 자동으로 넣고 갱신한다(AI 없이 스크립트 `app/scripts/jiraPrSync.ts`로). 저장소 비밀 값 `JIRA_EMAIL`·`JIRA_API_TOKEN`(토큰 `aha-github-pr-sync`, 2027-12-20 만료)이 필요하다.
- 이슈 번호가 있는 브랜치에 push하면 그 이슈 댓글에, 작업 브랜치를 `dev`에 병합해 push하면 이슈 본문 끝의 "개발계 반영" 구역에 자동으로 기록된다(스크립트 `app/scripts/jiraPushSync.ts`, 워크플로 `.github/workflows/jira-push-sync.yml`, 같은 비밀 값 사용). PR은 위처럼 "PR #N" 구역에 따로 기록된다.
- 코드 변경은 `app/`에서 타입 검사와 관련 테스트를 실행한다. 문서 변경은 링크·서식 등 적절한 검사만 실행한다.

## 배포

- `HalamLee/aha`에 연결된 Vercel 프로젝트 중 개발계와 운영이 자동 배포한다. 모두 Root Directory는 `app`이다.
- 개발계: `dev` push(작업 브랜치를 병합한 뒤) → `aha-sesac-dev` → `https://aha-sesac-dev.vercel.app`, live 모드·별도 개발계 DB·분석은 개발계 전용 수집처(GA4 `아하 개발계`, Amplitude `aha-dev`)로만.
- 운영: 작업 브랜치 PR을 `main`에 병합 → `aha-sesac` → `https://aha-sesac.vercel.app`, live 모드·운영 DB·정식 운영 호스트에서만 분석 수집.
- 데모: `aha-prototype` → `https://aha-prototype-zeta.vercel.app`, demo 모드·분석 꺼짐·실제 DB 없음. 자동 배포하지 않고 필요할 때만 수동 배포한다.
- 브랜치 분리: 각 Vercel 프로젝트의 Ignored Build Step으로 `dev` push는 개발계만, `main` 병합은 운영만 빌드한다. 다른 프로젝트에 취소(Canceled)로 표시되는 것은 정상이다.
- `app/vercel.json`의 빌드는 타입 검사 → 테스트 → 해당 환경 마이그레이션 → 화면 빌드 순서다. 실패하면 원인을 해결하고 다시 push한다. 검증을 건너뛰어 배포하지 않는다.
- push·병합 후 그 브랜치가 배포하는 프로젝트의 해당 커밋 배포 상태를 확인하고 결과를 보고한다.
- 일반 수정은 Git 연결로 배포한다. 로컬 `.vercel/project.json`은 데모 연결이므로 운영·개발계용으로 덮어쓰지 않는다. 수동 배포가 꼭 필요하면 프로젝트 및 Root Directory를 확인한 뒤 수행한다.
- 운영·개발계 DB 연결과 인증 비밀 키는 Vercel에만 둔다. `.env.local`, `.local-data/`, `.vercel/`을 커밋하거나 배포에 포함하지 않는다.

## 브라우저

브라우저 열람·QA는 `ego-browser` 스킬을 읽고 ego lite로 진행한다. 사용자가 지정하지 않은 Chrome·Playwright·내장 브라우저로 대체하지 않는다.
