import { useState } from 'react'
import { track } from '../lib/analytics'
import { useSearchTrack } from '../lib/useEngagement'
import { Empty } from '../components/bits'
import { Icon } from '../components/Icon'
import { pageWindow } from '../lib/paging'
import { PostList } from '../components/PostList'
import SearchBox from '../components/SearchBox'
import { useGuard } from '../components/useGuard'
import { CATEGORY_NAME, type Category } from '../mock'
import { navigate, type Route } from '../lib/router'
import { useStore } from '../store/AppStore'
import { boardList } from '../store/selectors'

// SCR-BOARD-01 게시판 목록 (BOARD-01·02, P1: 11 검색 · 12 공지 고정)

const PER_PAGE = 20
const CATS = ['notice', 'free', 'meetup', 'info', 'promo', 'anon', 'ask'] as const
const EMPTY_DESC: Record<string, string> = {
  all: '첫 글을 남겨 볼까요?',
  notice: '아직 올라온 공지가 없어요.',
  free: '편하게 나누고 싶은 이야기를 먼저 꺼내 보세요.',
  meetup: '점심, 스터디, 주말 만남… 같이 하고 싶은 걸 먼저 제안해 보세요.',
  info: '질문이나 유용한 자료를 먼저 나눠 보세요.',
  promo: '만든 프로젝트나 행사를 먼저 알려 보세요.',
  anon: '이름 없이 편하게 첫 이야기를 남겨 보세요.',
  ask: '불편한 점이나 바라는 기능을 관리자에게 알려 주세요.',
}

export default function Board({ route }: { route: Route }) {
  const { db, state } = useStore()
  const guard = useGuard()
  const raw = route.query.get('category')
  const cat: Category | null = CATS.includes(raw as Category) ? (raw as Category) : null
  const wantPage = Math.max(1, Number(route.query.get('page')) || 1)
  const [q, setQ] = useState('')

  const href = (c: Category | null, p = 1) => `/board?${new URLSearchParams({ ...(c ? { category: c } : {}), ...(p > 1 ? { page: String(p) } : {}) })}`
  const write = () => { const to = `/board/new${cat && cat !== 'notice' ? `?category=${cat}` : ''}`; if (guard('profile', to, undefined, 'post_write')) navigate(to) }
  // 카테고리 탭을 바꿀 때(같은 탭을 다시 눌러도 바뀐 게 아니라서 보내지 않아요)
  const pick = (c: Category | null) => () => { if (c !== cat) track('board_category_select', { post_category: c ?? 'all' }) }

  const term = q.trim()
  const { pinned, normal } = boardList(db, cat, term)
  useSearchTrack('board', term, pinned.length + normal.length)
  const pages = Math.max(1, Math.ceil(normal.length / PER_PAGE))
  const page = Math.min(wantPage, pages) // 쪽 번호가 범위를 넘으면 마지막 쪽으로
  const shown = [...(page === 1 ? pinned : []), ...normal.slice((page - 1) * PER_PAGE, page * PER_PAGE)]
  const catName = cat ? CATEGORY_NAME[cat] : ''
  const noPosts = shown.length === 0 && term.length < 2 // 빈 화면에 [첫 글 쓰기]가 있어요

  return (
    <div className="container page">
      <div className="board-top">
        <h1>게시판</h1>
        {/* 비로그인은 글을 쓸 수 없어서 글쓰기 버튼을 숨겨요. 로그인은 아래 안내 띠 버튼 하나로 해요 */}
        {state === 'guest' || noPosts ? null : state === 'pending'
          ? <div className="write-row hide-mobile"><span className="hint"><Icon name="lock" size="sm" />승인 후 쓸 수 있어요</span><button className="btn btn-primary" onClick={write}><Icon name="pen" />글쓰기</button></div>
          : state === 'noprofile'
          ? <div className="write-row hide-mobile"><span className="hint"><Icon name="lock" size="sm" />프로필 등록 후 쓸 수 있어요</span><button className="btn btn-primary" onClick={write}><Icon name="pen" />글쓰기</button></div>
          : <button className="btn btn-primary hide-mobile" onClick={write}><Icon name="pen" />글쓰기</button>}
      </div>
      <nav className="tabs board-tabs" aria-label="카테고리">
        <a href={href(null)} aria-current={!cat ? 'page' : undefined} onClick={pick(null)}>전체</a>
        {CATS.map((c) => <a key={c} href={href(c)} aria-current={cat === c ? 'page' : undefined} onClick={pick(c)}>{CATEGORY_NAME[c]}</a>)}
      </nav>
      <div className="chip-row scroll only-mobile">
        <a className="chip" href={href(null)} aria-current={!cat ? 'true' : undefined} onClick={pick(null)}>전체</a>
        {CATS.map((c) => <a key={c} className="chip" href={href(c)} aria-current={cat === c ? 'true' : undefined} onClick={pick(c)}>{CATEGORY_NAME[c]}</a>)}
      </div>
      {state === 'guest' && (
        <div className="prompt-banner">
          <span className="pb-icon"><Icon name="user" /></span>
          <div className="pb-text"><strong>로그인하면 글을 읽고 이야기에 참여할 수 있어요</strong><span>지금은 제목만 보여요. 작성자 이름은 수강생끼리만 보여요.</span></div>
          <a className="btn btn-strong btn-sm" href="/login?next=%2Fboard" onClick={() => track('login_click', { entry_point: 'gate' })}>Google로 로그인</a>
        </div>
      )}
      {state !== 'guest' && <SearchBox label="제목 검색" placeholder="제목으로 찾기" value={q} onChange={setQ} />}
      {shown.length > 0 ? <PostList posts={shown} /> : term.length >= 2
        ? <Empty icon="search" title="검색 결과가 없어요" desc="다른 낱말로 찾아보세요." action={<button className="btn btn-secondary" onClick={() => setQ('')}>검색 지우기</button>} />
        : <Empty icon="message" title={`아직 ${catName ? `${catName} ` : ''}글이 없어요`} desc={EMPTY_DESC[cat ?? 'all']}
          action={<button className="btn btn-primary" onClick={write}><Icon name="pen" />{cat === 'meetup' ? '첫 모임 제안하기' : '첫 글 쓰기'}</button>} />}
      {pages > 1 && (
        <nav className="pager" aria-label="페이지">
          {page > 1 && <a href={href(cat, page - 1)} aria-label="이전"><Icon name="chevron-left" size="sm" /></a>}
          {pageWindow(page, pages).map((p) => <a key={p} href={href(cat, p)} aria-current={page === p ? 'page' : undefined}>{p}</a>)}
          {page < pages && <a href={href(cat, page + 1)} aria-label="다음"><Icon name="chevron-right" size="sm" /></a>}
        </nav>
      )}
      {state !== 'guest' && <button className="fab" aria-label="글쓰기" onClick={write}><Icon name="plus" /></button>}
    </div>
  )
}
