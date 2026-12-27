"""design/index.html의 시안 목록(그룹·개수·전체 장수)을 갱신해요.

이미 목록에 있는 항목의 설명은 index.html이 원본이라 그대로 둬요. 새 시안(또는 설명을 바꿀 시안)만
같은 폴더의 index_entries.json에 적고 실행하면 목록에 넣어요. 다시 실행해도 안전해요.

    {"SCR-JOB-01-jobs-map": {"sid": "SCR-JOB-01", "name": "채용공고", "state": "지도 보기",
                             "desc": "지도에 근무지를 표시", "after": "SCR-JOB-01-jobs"}}

state는 없으면 빼요. after는 그 뒤에 넣을 시안 이름이고, 이미 목록에 있는 항목을 고칠 때는 없어도 돼요.

    python3 scripts/design-capture/tools/index_gen.py
"""
import html
import json
import os
import re
import sys
from pathlib import Path

OUT = Path(os.environ.get('DESIGN_CAPTURE_OUT') or Path(__file__).resolve().parents[3] / 'design')
index = OUT / 'index.html'
s = index.read_text(encoding='utf-8')
entries = json.loads(Path(__file__).with_name('index_entries.json').read_text(encoding='utf-8'))
esc = html.escape

SECTION = re.compile(r'<section class="grp" id="(g\d+)"><h2>(.*?)<span>\d+</span></h2><ul class="list">(.*?)</ul></section>', re.S)
ITEM = re.compile(r'<li class="item">.*?</li>', re.S)


def item_name(li):
    return re.search(r'href="pages/([^"]+)\.html"', li).group(1)


def render(page, e):
    state = f'<span class="state">{esc(e["state"])}</span>' if e.get('state') else ''
    return f'''<li class="item">
  <a class="main" href="pages/{page}.html">
    <span class="thumb"><img src="screens/{page}-mobile.png" alt="" loading="lazy"></span>
    <span class="txt"><span class="sid">{esc(e['sid'])}</span><span class="nm">{esc(e['name'])}{state}</span><span class="ds">{esc(e['desc'])}</span></span>
    <svg class="icon " aria-hidden="true"><use href="#i-chevron-right"/></svg>
  </a>
  <div class="pngs"><a href="screens/{page}-desktop.png">데스크톱 PNG</a><a href="screens/{page}-mobile.png">모바일 PNG</a></div>
</li>'''


matches = list(SECTION.finditer(s))
assert matches, 'index.html에서 시안 목록을 못 찾았어요'
groups = [[m.group(1), m.group(2), [(item_name(li), li) for li in ITEM.findall(m.group(3))]] for m in matches]
listed = {name for g in groups for name, _ in g[2]}

added = []
for page, e in entries.items():
    if page in listed:
        for g in groups:
            g[2] = [(n, render(page, e) if n == page else li) for n, li in g[2]]
        continue
    for g in groups:
        names = [n for n, _ in g[2]]
        if e.get('after') in names:
            g[2].insert(names.index(e['after']) + 1, (page, render(page, e)))
            listed.add(page)
            added.append(page)
            break
    else:
        sys.exit(f'{page}: after에 적은 시안이 목록에 없어요: {e.get("after")}')

have = {p.stem for p in (OUT / 'pages').glob('*.html')}
if have - listed:
    sys.exit(f'목록에 없는 시안이 있어요. index_entries.json에 적어 주세요: {sorted(have - listed)}')
if listed - have:
    sys.exit(f'시안 파일이 없는 목록 항목이 있어요: {sorted(listed - have)}')
no_shot = sorted(n for n in listed for size in ('desktop', 'mobile') if not (OUT / 'screens' / f'{n}-{size}.png').exists())
if no_shot:
    print('스크린샷이 없어요(run.mjs로 찍어 주세요):', sorted(set(no_shot)))

main = ''.join(f'<section class="grp" id="{gid}"><h2>{title}<span>{len(items)}</span></h2><ul class="list">{"".join(li for _, li in items)}</ul></section>'
               for gid, title, items in groups)
s = s[:matches[0].start()] + main + s[matches[-1].end():]
s = re.sub(r'(공통 요소까지 시안 )\d+(장이에요)', rf'\g<1>{len(listed)}\2', s, count=1)

# 아래쪽 "IA 화면 ↔ 시안 대응표"에 새 시안 링크를 더해요
for page in added:
    sid = entries[page]['sid']
    m = re.search(r'<tr><td><b>%s</b></td><td>[^<]*</td><td>.*?(</td></tr>)' % re.escape(sid), s)
    if m:
        s = s[:m.start(1)] + f'<a href="pages/{page}.html">{page}</a>' + s[m.start(1):]
    else:
        print(f'대응표에 {sid} 행이 없어요. index.html에 직접 더해 주세요: {page}')

index.write_text(s, encoding='utf-8')
print(f'index.html 갱신: 시안 {len(listed)}장, 새로 넣은 것 {len(added)}개', [(g[0], len(g[2])) for g in groups])
