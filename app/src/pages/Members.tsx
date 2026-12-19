import { useEffect, useRef, useState } from 'react'
import { hintEntry, memberEntryOf, track } from '../lib/analytics'
import { useTrackOnce } from '../lib/useTrackOnce'
import { Empty, PendingLock } from '../components/bits'
import { Icon } from '../components/Icon'
import { MemberCard } from '../components/MemberCard'
import { useUi } from '../components/Ui'
import { replace, type Route } from '../lib/router'
import { useStore } from '../store/AppStore'
import { memberList } from '../store/selectors'

// SCR-MEM-01 수강생 목록 (MEM-01) — 상세 페이지 없이 카드에 모든 정보를 보여 줘요.
// 글·댓글의 작성자 이름은 #/members?focus=<id> 로 와서 그 사람 카드로 스크롤해요.

const PAGE = 9 // 한 번에 보여 주는 카드 수. 아래로 내리면 더 불러와요(무한 스크롤)

/** 비로그인은 로그인으로 보내요 (AUTH-04) */
function useNeedLogin(next: string) {
  const { state } = useStore()
  useEffect(() => { if (state === 'guest') replace(`/login?next=${encodeURIComponent(next)}`) }, [state, next])
  return state !== 'guest'
}

function LockedGrid({ next }: { next: string }) {
  useTrackOnce('members-lock', () => track('gate_view', { gate_type: 'profile', trigger: 'member_list' })) // 프로필 등록 잠금 화면이 뜰 때
  return (
    <div className="locked">
      <div className="profile-grid" aria-hidden="true">
        {Array.from({ length: 6 }, (_, i) => <div key={i} className="sk"><span className="c" /><i /><i /><i /></div>)}
      </div>
      <div className="lock-card"><div className="dialog">
        <span className="dlg-mark"><Icon name="users" /></span>
        <h2>프로필을 등록하면 수강생을 볼 수 있어요</h2>
        <p>나를 먼저 소개한 사람끼리 서로의 카드를 봐요. 필수 항목만 채우면 1분이면 끝나요.</p>
        <a className="btn btn-strong btn-lg" href={`#/onboarding/profile?next=${encodeURIComponent(next)}`} onClick={() => { track('gate_cta_click', { gate_type: 'profile', trigger: 'member_list' }); hintEntry('gate') }}>프로필 등록하기</a>
      </div></div>
    </div>
  )
}

export function Members({ route }: { route: Route }) {
  const { db, me, state } = useStore()
  const ok = useNeedLogin(route.href)
  const [lit, setLit] = useState<string | null>(null)
  const [shown, setShown] = useState(PAGE)
  const more = useRef<HTMLDivElement>(null)
  const focus = route.query.get('focus')
  const ready = ok && state !== 'noprofile' && state !== 'pending'

  // 작성자 이름을 눌러 왔으면 그 카드로 스크롤하고 잠깐 강조해요
  const list = memberList(db, me?.id)
  const focusAt = focus ? list.findIndex((u) => u.id === focus) : -1
  useEffect(() => { if (focusAt >= shown) setShown(focusAt + 1) }, [focusAt]) // eslint-disable-line react-hooks/exhaustive-deps
  const focusReady = focusAt >= 0 && focusAt < shown
  // 목록에 없는 사람(정지·탈퇴·없는 번호)이면 강조 없이 맨 위에서 알려요(SPEC MEM-03)
  const ui = useUi()
  useEffect(() => { if (ready && focus && focusAt < 0) ui.toast('찾을 수 없는 수강생이에요') }, [ready, focus]) // eslint-disable-line react-hooks/exhaustive-deps
  // 목록이 열릴 때 1번. 누구 카드인지는 보내지 않고 이름을 눌러 왔는지(is_focus)만 봐요
  useTrackOnce(ready ? 'members' : null, () => track('member_list_view', { entry: memberEntryOf(), is_focus: !!focus }))
  // 카드 목록의 50%·100% 지점을 처음 지나갈 때(한 방문에 각 1번). 아래로 내리면 카드가 더 붙어서 100%는 끝까지 불러온 뒤에만 세요
  const grid = useRef<HTMLDivElement>(null)
  const depth = useRef({ d50: false, d100: false })
  const total = list.length
  useEffect(() => {
    if (!ready || total === 0) return
    const check = () => {
      const el = grid.current
      if (!el) return
      const r = el.getBoundingClientRect()
      const seen = (window.innerHeight - r.top) / r.height // 화면 아래 끝이 카드 목록의 어디까지 왔는지
      if (!depth.current.d50 && seen >= 0.5) { depth.current.d50 = true; track('member_list_scroll', { depth_pct: 50, card_count: total }) }
      if (!depth.current.d100 && seen >= 1 && shown >= total) { depth.current.d100 = true; track('member_list_scroll', { depth_pct: 100, card_count: total }) }
    }
    check()
    window.addEventListener('scroll', check, { passive: true })
    return () => window.removeEventListener('scroll', check)
  }, [ready, total, shown])
  useEffect(() => {
    if (!ready || !focus || !focusReady) return
    const el = document.getElementById(`member-${focus}`)
    if (!el) return
    const raf = requestAnimationFrame(() => el.scrollIntoView({ block: 'center', behavior: 'auto' }))
    setLit(focus)
    const t = setTimeout(() => setLit(null), 2800)
    return () => { cancelAnimationFrame(raf); clearTimeout(t) }
  }, [ready, focus, focusReady])

  // 맨 아래 표시가 보이면 다음 카드를 더 보여 줘요
  useEffect(() => {
    const el = more.current
    if (!el || shown >= list.length) return
    const io = new IntersectionObserver((es) => { if (es[0].isIntersecting) setShown((n) => n + PAGE) }, { rootMargin: '300px' })
    io.observe(el)
    return () => io.disconnect()
  }, [shown, list.length, state])
  if (!ok) return null

  return (
    <div className="container page">
      <div className="page-head"><div><h1>수강생</h1></div></div>
      {state === 'pending' ? <PendingLock grid="profile-grid" trigger="member_list" /> : state === 'noprofile' ? <LockedGrid next={route.href} /> : (
        <>
          <p className="result">수강생 {list.length}명</p>
          {list.length === 0 ? <Empty icon="users" title="아직 등록된 수강생이 없어요" desc="프로필을 등록한 수강생이 여기에 보여요." /> : <div className="member-grid" ref={grid}>{list.slice(0, shown).map((u) => <MemberCard key={u.id} user={u} mine={u.id === me?.id} highlight={lit === u.id} />)}</div>}
          {shown < list.length && <div ref={more} className="grid-more" aria-hidden="true" />}
        </>
      )}
    </div>
  )
}
