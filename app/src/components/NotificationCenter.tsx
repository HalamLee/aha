import { hintEntry, track } from '../lib/analytics'
import { useEffect, useId, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type MouseEvent } from 'react'
import { createPortal } from 'react-dom'
import { currentHref } from '../lib/router'
import { focusComment, inFilter, computeNotifications, type Notif, type NotifFilter } from '../lib/notifications'
import { listDate } from '../lib/time'
import { useStore } from '../store/AppStore'
import { Dday } from './bits'
import { Icon, type IconName } from './Icon'

// 헤더 알림센터: 종 아이콘 + 안 읽은 개수, 누르면 팝오버(핸드폰은 화면 거의 전체 시트).
// 알림 종류: 댓글(내 글의 댓글 · 내 댓글의 답글) / 마감(스크랩한 공고).

const TABS: [NotifFilter, string][] = [['all', '전체'], ['comment', '댓글'], ['deadline', '마감']]
const KIND_ICON: Record<Notif['kind'], IconName> = { comment: 'message', reply: 'reply', deadline: 'briefcase' }
const FOCUSABLE = 'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])'
const isMobile = () => window.matchMedia('(max-width: 640px)').matches

const EMPTY: Record<NotifFilter, [string, string]> = {
  all: ['아직 알림이 없어요', '내 글에 댓글이 달리거나, 스크랩한 공고의 마감이 다가오면 여기서 알려 드려요.'],
  comment: ['새 댓글 알림이 없어요', '내 글에 댓글이 달리거나 내 댓글에 답글이 달리면 보여요.'],
  deadline: ['곧 마감되는 스크랩 공고가 없어요', '스크랩한 공고가 마감 3일 전이 되면 보여요.'],
}

function Item({ n, unread, onGo }: { n: Notif; unread: boolean; onGo: (e: MouseEvent, n: Notif) => void }) {
  const urgent = n.kind === 'deadline' && (n.days ?? 9) <= 0
  return (
    <li>
      <a className="notif-item" href={`${n.to}`} data-unread={unread || undefined} onClick={(e) => onGo(e, n)}>
        <span className={`notif-ic k-${n.kind}${urgent ? ' urgent' : ''}`}><Icon name={KIND_ICON[n.kind]} size="sm" /></span>
        <span className="notif-text">
          <span className="notif-lead"><b>{n.who}</b>{n.lead}</span>
          <span className="notif-snip">{n.snippet}</span>
          <span className="notif-meta">
            <span className="ctx">{n.context}</span>
            {n.kind === 'deadline' ? <Dday deadline={n.deadline} /> : <time dateTime={n.at}>{listDate(n.at)}</time>}
          </span>
        </span>
        {unread && <><span className="notif-dot" aria-hidden="true" /><span className="sr-only">안 읽음</span></>}
      </a>
    </li>
  )
}

interface PanelProps {
  id: string
  style: CSSProperties
  all: Notif[]
  read: Set<string>
  filter: NotifFilter
  setFilter: (f: NotifFilter) => void
  panelRef: React.RefObject<HTMLDivElement | null>
  onClose: () => void
  onReadAll: () => void
  onGo: (e: MouseEvent, n: Notif) => void
}

function Panel({ id, style, all, read, filter, setFilter, panelRef, onClose, onReadAll, onGo }: PanelProps) {
  const shown = all.filter((n) => inFilter(n, filter))
  const unreadOf = (f: NotifFilter) => all.filter((n) => inFilter(n, f) && !read.has(n.id)).length
  const [emptyTitle, emptyDesc] = EMPTY[filter]

  // 팝오버 안에서만 Tab이 돌아요(화면 맨 뒤에 붙어 있어서, 안 그러면 Tab이 팝오버 밖으로 나가요)
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'Tab') return
    const items = [...(panelRef.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? [])]
    if (items.length === 0) return
    const first = items[0], last = items[items.length - 1]
    const at = document.activeElement
    if (e.shiftKey && (at === first || at === panelRef.current)) { e.preventDefault(); last.focus() }
    else if (!e.shiftKey && at === last) { e.preventDefault(); first.focus() }
  }

  // 탭: 좌우 화살표로 옮겨요
  const onTabKey = (e: KeyboardEvent<HTMLButtonElement>) => {
    const i = TABS.findIndex(([k]) => k === filter)
    const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0
    if (!step) return
    e.preventDefault()
    const next = TABS[(i + step + TABS.length) % TABS.length][0]
    setFilter(next)
    requestAnimationFrame(() => panelRef.current?.querySelector<HTMLElement>(`#${CSS.escape(`${id}-tab-${next}`)}`)?.focus())
  }

  return (
    <>
      <div className="notif-scrim" onClick={onClose} />
      <div id={id} ref={panelRef} className="notif-panel" role="dialog" aria-label="알림" tabIndex={-1} style={style} onKeyDown={onKeyDown}>
        <div className="notif-head">
          <h2>알림</h2>
          <button type="button" className="notif-readall" disabled={unreadOf('all') === 0} onClick={onReadAll}><Icon name="check" size="sm" />모두 읽음</button>
          <button type="button" className="notif-close" aria-label="알림 닫기" onClick={onClose}><Icon name="x" /></button>
        </div>
        <div className="notif-tabs" role="tablist" aria-label="알림 종류">
          {TABS.map(([k, label]) => {
            const n = unreadOf(k)
            return (
              <button key={k} type="button" role="tab" id={`${id}-tab-${k}`} aria-selected={filter === k} aria-controls={`${id}-list`} tabIndex={filter === k ? 0 : -1}
                onClick={() => setFilter(k)} onKeyDown={onTabKey}>
                {label}{n > 0 && <span className="cnt" aria-label={`, 안 읽음 ${n}개`}>{n}</span>}
              </button>
            )
          })}
        </div>
        <div className="notif-body" role="tabpanel" id={`${id}-list`} aria-labelledby={`${id}-tab-${filter}`}>
          {shown.length > 0
            ? <ul>{shown.map((n) => <Item key={n.id} n={n} unread={!read.has(n.id)} onGo={onGo} />)}</ul>
            : <div className="notif-empty"><span className="mark"><Icon name="bell" size="lg" /></span><b>{emptyTitle}</b><p>{emptyDesc}</p></div>}
        </div>
        <p className="notif-foot">마감 알림은 스크랩한 공고가 마감 3일 전이 되면 보여요.</p>
      </div>
    </>
  )
}

export function NotificationCenter({ path }: { path: string }) {
  const { db, me, act, state, notifRead: read } = useStore()
  const uid = me?.id ?? ''
  const [open, setOpen] = useState(false)
  const [filter, setFilterRaw] = useState<NotifFilter>('all')
  const [pos, setPos] = useState({ top: 72, right: 16 })
  const btnRef = useRef<HTMLButtonElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const panelId = useId()

  useEffect(() => { setOpen(false) }, [path, uid]) // 화면이 바뀌거나 계정이 바뀌면 닫아요
  // 열 때마다 새로 계산해요(마감일은 날짜가 바뀌면 달라져요)
  // 승인 대기 회원은 종은 보이되 알림이 비어 있어요(2.6절 변경 상자 10번 ④)
  const all = useMemo(() => (me && state !== 'pending' ? computeNotifications(db, me) : []), [db, me, state, open]) // eslint-disable-line react-hooks/exhaustive-deps
  const unread = all.filter((n) => !read.has(n.id)).length

  const close = (refocus: boolean) => { setOpen(false); if (refocus) btnRef.current?.focus() }

  // 열려 있는 동안: 위치 맞추기 · 첫 초점 · Esc · 바깥 클릭 · (핸드폰) 뒤 화면 스크롤 잠금
  useEffect(() => {
    if (!open) return
    const place = () => {
      const bar = btnRef.current?.closest('.header-actions')?.getBoundingClientRect()
      const btn = btnRef.current?.getBoundingClientRect()
      if (bar && btn) setPos({ top: Math.round(btn.bottom + 8), right: Math.max(12, Math.round(window.innerWidth - bar.right)) })
    }
    place()
    panelRef.current?.focus({ preventScroll: true })
    const onKey = (e: globalThis.KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); close(true) } }
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node
      if (panelRef.current?.contains(t) || btnRef.current?.contains(t)) return
      if ((t as Element).closest?.('.notif-scrim')) return // 핸드폰: 어두운 바탕은 누른 뒤 뗄 때(click) 닫아요
      close(false)
    }
    const lock = isMobile()
    const prev = document.body.style.overflow
    if (lock) document.body.style.overflow = 'hidden'
    document.addEventListener('keydown', onKey)
    document.addEventListener('pointerdown', onDown)
    window.addEventListener('resize', place)
    window.addEventListener('scroll', place, { passive: true })
    return () => {
      document.body.style.overflow = prev
      document.removeEventListener('keydown', onKey)
      document.removeEventListener('pointerdown', onDown)
      window.removeEventListener('resize', place)
      window.removeEventListener('scroll', place)
    }
  }, [open]) // eslint-disable-line react-hooks/exhaustive-deps

  const mark = (ids: string[]) => {
    act.markRead(ids)
  }
  // 분석(ANALYTICS 4.4.1): 열기·항목 클릭·필터 바꾸기·모두 읽음. 알림 내용(누가·무슨 글)은 보내지 않아요
  const toggle = () => {
    if (!open) track('notification_open', { unread_count: Math.min(unread, 99), has_unread: unread > 0 })
    setOpen((v) => !v)
  }
  const setFilter = (f: NotifFilter) => {
    if (f !== filter) track('notification_filter', { list_filter: f })
    setFilterRaw(f)
  }
  const readAll = () => {
    track('notification_read_all', { unread_count: Math.min(unread, 99) })
    mark(all.map((n) => n.id))
  }

  const go = (e: MouseEvent, n: Notif) => {
    hintEntry('notification') // 도착한 글·공고 상세의 source = notification
    track('notification_click', {
      notif_type: n.kind, was_unread: !read.has(n.id), list_filter: filter,
      ...(n.kind === 'deadline' ? { deadline_stage: (n.days ?? 3) <= 0 ? 'd0' : n.days === 1 ? 'd1' : 'd3' } : {}),
    })
    mark([n.id])
    setOpen(false)
    // 이미 그 글을 보고 있으면 주소가 안 바뀌어서, 댓글 위치로만 옮겨요
    if (n.commentId && currentHref() === n.to) { e.preventDefault(); focusComment(n.commentId) }
    window.setTimeout(() => document.getElementById('main')?.focus({ preventScroll: true }), 0)
  }

  if (!me) return null
  return (
    <div className="notif-wrap">
      <button ref={btnRef} type="button" className="notif-btn" aria-haspopup="dialog" aria-expanded={open} aria-controls={open ? panelId : undefined}
        aria-label={unread > 0 ? `알림, 안 읽은 알림 ${unread}개` : '알림'} onClick={toggle}>
        <Icon name="bell" />
        {unread > 0 && <span className="notif-badge" aria-hidden="true">{unread > 9 ? '9+' : unread}</span>}
      </button>
      {open && createPortal(
        <Panel id={panelId} style={{ '--notif-top': `${pos.top}px`, '--notif-right': `${pos.right}px` } as CSSProperties}
          all={all} read={read} filter={filter} setFilter={setFilter} panelRef={panelRef}
          onClose={() => close(true)} onReadAll={readAll} onGo={go} />,
        document.body,
      )}
    </div>
  )
}
