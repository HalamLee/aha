"""CMP-00-components.html(공통 요소 모음 시안)의 구성 요소 절을 갱신해요.

캡처해 둔 시안에서 마크업 조각을 잘라 와서 아래 SECTIONS의 절을 만들어요.
절이 이미 있으면 바꾸고, 없으면 CMP-EMPTY 절 앞에 넣어요. 다시 실행해도 안전해요.
SECTIONS에 없는 나머지 절은 손으로 관리해요.

    python3 scripts/design-capture/tools/cmp00.py
"""
import os
import re
from pathlib import Path

OUT = Path(os.environ.get('DESIGN_CAPTURE_OUT') or Path(__file__).resolve().parents[3] / 'design')
PAGES = OUT / 'pages'


def rd(name):
    return (PAGES / f'{name}.html').read_text(encoding='utf-8')


def balanced(s, start, tag='div'):
    """start에서 시작하는 태그를, 같은 태그의 중첩을 세어 닫는 위치까지 잘라요."""
    depth = 0
    for m in re.finditer(r'<(/?)%s\b[^>]*>' % tag, s[start:]):
        depth += -1 if m.group(1) else 1
        if depth == 0:
            return s[start:start + m.end()]
    raise ValueError('닫는 태그가 없어요')


def grab(s, pattern, tag='div'):
    m = re.search(pattern, s)
    assert m, f'시안에서 못 찾았어요: {pattern}'
    return balanced(s, m.start(), tag)


sort = rd('SCR-JOB-01-jobs-sort')
table = rd('SCR-JOB-01-jobs-table')
jobs = rd('SCR-JOB-01-jobs')
tip = rd('SCR-JOB-01-jobs-tooltip')
ed = rd('SCR-BOARD-03-write-editor')

dd_open = grab(sort, r'<div class="dd right"><button[^>]*aria-expanded="true"')
dd_closed = grab(jobs, r'<div class="dd right">')
controls = grab(table, r'<div class="view-controls"><div class="dd right"><button[^>]*aria-label="한 페이지에 볼 개수"')
dfilter = grab(jobs, r'<div class="dfilter"')
search = re.search(r'<label class="search">.*?</label>', jobs, re.S).group(0)
rte = grab(ed, r'<div class="rte-bar"')
tipanchor = re.search(r'<span class="tooltip-anchor"><button type="button" class="tip-btn".*?</span>', tip, re.S).group(0)
tipanchor = re.sub(r' aria-describedby="[^"]*"', '', tipanchor)
tipbody = re.search(r'<span id="[^"]*" role="tooltip" class="tooltip"[^>]*>(.*?)</span>', tip, re.S).group(1)

SECTIONS = [
    ('CMP-DROPDOWN', '단일 선택 드롭다운',
     '정렬·한 페이지에 볼 개수·회원 구분처럼 하나만 고르는 곳. 눌러 펼치고, 고른 값에 체크. 모바일은 아래에서 올라오는 시트로 열려요(제목 줄 포함). 여러 개를 고르는 도메인·경력·지역 필터는 CMP-FILTER.',
     f'<p class="cmp-lab">닫힘</p><div class="cmp-row">{dd_closed}</div><p class="cmp-lab">열림</p><div style="min-height:150px;padding-top:4px">{dd_open}</div><p class="help"><a href="SCR-JOB-01-jobs-sort.html">채용공고 정렬</a> · <a href="SCR-ADMIN-01-jobs-pagesize.html">관리자 표 개수</a> · <a href="SCR-ADMIN-05-users-dropdown.html">관리자 회원 구분</a></p>'),
    ('CMP-VIEW-TOGGLE', '보기 전환 · 표 개수',
     '채용공고·소식 목록(768px 이상). [카드 보기]·[표 보기] 아이콘 버튼(aria-pressed). 표 보기에서는 [10·20·50·100개씩] 드롭다운(기본 20).',
     f'<div class="cmp-row">{controls}</div><p class="help"><a href="SCR-JOB-01-jobs-table.html">채용공고 표 보기</a> · <a href="SCR-NEWS-01-news-table.html">소식 표 보기</a></p>'),
    ('CMP-FILTER', '검색창 · 다중 선택 필터',
     '검색창 한 줄 아래에 [도메인][경력][지역] 알약 버튼. 여러 개 고를 수 있고, 고르면 개수 배지와 칩이 붙어요. 모바일은 아래 시트.',
     f'<div style="max-width:560px">{search}</div><div style="margin-top:12px">{dfilter}</div><p class="help"><a href="SCR-JOB-01-jobs-domain.html">도메인 열림</a> · <a href="SCR-JOB-01-jobs-region.html">지역 열림</a> · <a href="SCR-JOB-01-jobs-filtered.html">필터 적용</a> · <a href="SCR-NEWS-01-news-search.html">소식 검색 + 매체 필터</a></p>'),
    ('CMP-TOOLTIP', '툴팁',
     '마우스를 올리거나 키보드로 초점이 가면 뜨는 짧은 설명. 터치 화면에서는 누르면 떠요(tap). 화면 가장자리에서는 안쪽으로 밀려요.',
     f'<div class="cmp-row" style="gap:8px;align-items:center"><b>채용공고</b>{tipanchor}</div><p class="cmp-lab">뜬 모양</p><span class="tooltip" role="tooltip" style="position:static;display:inline-block;max-width:360px">{tipbody}</span><p class="help"><a href="SCR-JOB-01-jobs-tooltip.html">채용공고 지역 안내</a> · <a href="SCR-BOARD-03-write-editor.html">글쓰기 편집기 도구 설명</a></p>'),
    ('CMP-TAG-PROMO', '홍보 태그',
     '게시판 카테고리 "홍보"(AHA-47). 보라 계열(violet-50 면, violet-700 글자 6.34:1).',
     '<div class="cmp-row"><span class="tag tag-promo">홍보</span></div><p class="help"><a href="SCR-BOARD-01-board-promo.html">게시판 목록(홍보 글)</a></p>'),
    ('CMP-RTE', '글 편집기 도구줄',
     '굵게·기울임·취소선·제목·글자색·하이라이트·목록·인용·코드·링크·구분선·표·콜아웃·되돌리기. 본문 10,000자까지. 표 안에서는 행·열 도구가 더 나와요.',
     f'<div class="rte" style="max-width:760px">{rte}</div><p class="help"><a href="SCR-BOARD-03-write-editor.html">표·콜아웃 넣은 모습</a> · <a href="SCR-BOARD-03-write-editor-color.html">글자색 고르기</a></p>'),
    ('CMP-PHOTO-CROP', '프로필 사진 맞추기 창',
     '사진을 올리면 열려요. 원형 가이드 안에서 끌어서 위치를 옮기고 막대로 크기를 조절한 뒤 [적용]. 저장은 256px 정사각형.',
     '<p class="help"><a href="SCR-PROF-01-onboarding-photo-crop.html">프로필 등록(사진 자르기 창 열림)</a></p>'),
]

s = rd('CMP-00-components')
missing = ''
for cid, title, note, demo in SECTIONS:
    section = f'<section class="cmp-sec" id="{cid}"><h2><span class="cid">{cid}</span>{title}</h2><p class="cmp-note">{note}</p><div class="cmp-demo">{demo}</div></section>'
    head = f'<section class="cmp-sec" id="{cid}">'
    if head in s:
        s = s.replace(balanced(s, s.index(head), 'section'), section, 1)
    else:
        missing += section
if missing:
    anchor = '<section class="cmp-sec" id="CMP-EMPTY">'
    assert anchor in s, 'CMP-EMPTY 절을 못 찾았어요'
    s = s.replace(anchor, missing + anchor, 1)

# 드롭다운 예시 링크 목록에 두 시안을 더해요(이미 있으면 그대로)
if 'SCR-JOB-01-jobs-sort.html">정렬 드롭다운' not in s:
    s = s.replace('<li><a href="SCR-JOB-01-jobs-domain.html">도메인 드롭다운(채용공고 목록)</a></li>',
                  '<li><a href="SCR-JOB-01-jobs-domain.html">도메인 드롭다운(채용공고 목록)</a></li><li><a href="SCR-JOB-01-jobs-sort.html">정렬 드롭다운(채용공고 목록)</a></li><li><a href="SCR-PROF-01-onboarding-photo-crop.html">프로필 사진 맞추기 창</a></li>', 1)

(PAGES / 'CMP-00-components.html').write_text(s, encoding='utf-8')
print(f'CMP-00-components 갱신: 절 {len(SECTIONS)}개, {len(s)}자')
