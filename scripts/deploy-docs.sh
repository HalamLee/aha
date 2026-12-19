#!/usr/bin/env bash
# 기획 문서 뷰어(aha-docs)를 Vercel에 다시 배포한다.
# 원본은 저장소의 마지막 커밋(HEAD)이다. 작업 중인 편집본은 올라가지 않는다.
# 공개하지 않는 항목(QA, 회의 요약, 화이트보드, LIVE-PLAN, 보안 검토)은 포함하지 않는다.
set -euo pipefail

ROOT="$(git -C "$(dirname "$0")" rev-parse --show-toplevel)"
STAGE="$HOME/Library/Caches/aha-docs-deploy"
mkdir -p "$STAGE"

# 이전 공개 파일만 지운다. .vercel(프로젝트 연결)은 남겨서 같은 aha-docs 프로젝트에 올린다.
rm -rf "$STAGE/site" "$STAGE/docs" "$STAGE/design" "$STAGE/DESIGN.md" "$STAGE/vercel.json" "$STAGE/robots.txt"

# 1) 커밋된 공개 대상만 꺼낸다.
git -C "$ROOT" archive HEAD \
  site/index.html site/viewer.css \
  docs/PRD.md docs/SPEC.md docs/IA.md docs/ANALYTICS.md docs/CONTENT-SOURCES.md \
  DESIGN.md design \
  | tar -x -C "$STAGE"

# 2) 뷰어 목록에서 QA·회의 요약·화이트보드 항목을 뺀다. 검색 차단 메타 태그를 넣는다.
sed -i '' -E -e "/id: '(qa|meeting|whiteboard)'/d" -e "/whiteboard\.jpg/d" "$STAGE/site/index.html"
python3 - "$STAGE/site/index.html" <<'PY'
import sys
p = sys.argv[1]
s = open(p, encoding='utf-8').read()
if 'name="robots"' not in s:
    s = s.replace('<head>', '<head>\n<meta name="robots" content="noindex, nofollow">', 1)
open(p, 'w', encoding='utf-8').write(s)
PY

# 3) 제외 항목이 남았으면 배포하지 않는다.
if grep -q "source/\|id: 'qa'\|id: 'meeting'\|id: 'whiteboard'" "$STAGE/site/index.html"; then
  echo "제외 항목이 뷰어에 남아 있어 배포를 멈춥니다." >&2
  exit 1
fi
if [ "$(grep -c "id: '" "$STAGE/site/index.html")" -ne 6 ]; then
  echo "뷰어 문서 항목 수가 6개가 아니어서 배포를 멈춥니다." >&2
  exit 1
fi

# 4) 검색 차단 설정
cat > "$STAGE/vercel.json" <<'JSON'
{
  "headers": [
    { "source": "/(.*)", "headers": [ { "key": "X-Robots-Tag", "value": "noindex, nofollow" } ] }
  ],
  "redirects": [ { "source": "/", "destination": "/site/", "permanent": false } ]
}
JSON
printf 'User-agent: *\nDisallow: /\n' > "$STAGE/robots.txt"

# 5) 배포 (운영 주소 aha-docs-ten.vercel.app)
cd "$STAGE"
npx --yes vercel@latest deploy --prod --yes --name aha-docs
echo "배포 완료: https://aha-docs-ten.vercel.app/site/"
