import { useEffect, useState, type MouseEvent, type ReactNode } from 'react'
import { hintEntry, track } from '../lib/analytics'
import { currentHref, navigate } from '../lib/router'
import { SIGNUP_KEY, useStore } from '../store/AppStore'
import { USER_TYPE_NAME } from '../mock'
import { displayName, failedSources, isConvertedToStudent, pendingUsers, typeOf } from '../store/selectors'
import { Avatar, CountBadge } from './bits'
import { Icon, LogoMark, type IconName } from './Icon'
import { NotificationCenter } from './NotificationCenter'
import { PENDING_DESC, PENDING_TITLE, useUi } from './Ui'
import { useGuard } from './useGuard'

// CMP-HEADER · CMP-BANNER-PROFILE · 승인 대기 띠 · 메뉴 서랍 · CMP-FOOTER

const MENU: [string, string, IconName][] = [['/board', '게시판', 'message'], ['/members', '수강생', 'users'], ['/jobs', '채용', 'briefcase'], ['/news', '소식', 'news']]

function useMenuClick() {
  const { state } = useStore()
  const ui = useUi()
  return (to: string) => (e: MouseEvent) => {
    if (to === '/members' && state === 'guest') {
      e.preventDefault()
      ui.gate('login', '/members', '수강생 프로필은 SeSAC 핀테크 기획자 과정 수강생끼리만 봐요.', 'member_list')
    }
    // 프로필 미등록은 메뉴에서 등록 창(주소로 직접 오면 등록 안내 화면)
    if (to === '/members' && state === 'noprofile') {
      e.preventDefault()
      ui.gate('profile', '/members', undefined, 'member_list')
    }
    // 승인 대기 중에는 수강생·채용이 막혀 있어요
    if ((to === '/members' || to === '/jobs') && state === 'pending') {
      e.preventDefault()
      ui.gate('pending', to, undefined, to === '/members' ? 'member_list' : 'job_list')
    }
  }
}

/** 구글 계정은 골랐지만 가입 동의 전이에요. 화면에서는 비로그인처럼 다루되 [로그인]은 보이지 않아요 */
const signingUp = (path: string) => path === '/signup' || sessionStorage.getItem(SIGNUP_KEY) === '1'

export function useLogout() {
  const { act } = useStore()
  // 먼저 홈으로 옮긴 뒤 로그아웃해요. 순서가 바뀌면 지금 화면이 "로그인 필요"를 보고 로그인 화면으로 끼어들어요.
  return () => {
    if (currentHref() === '/') return void act.signOut()
    window.addEventListener('hashchange', () => void act.signOut(), { once: true })
    navigate('/')
  }
}

function MeMenu({ onClose }: { onClose: () => void }) {
  const { me, state, db } = useStore()
  const logout = useLogout()
  const dot = state === 'admin' && failedSources(db).length > 0
  const waiting = state === 'admin' ? pendingUsers(db).length : 0
  useEffect(() => {
    const close = () => onClose()
    window.addEventListener('click', close)
    return () => window.removeEventListener('click', close)
  }, [onClose])
  return (
    <div className="me-menu" role="menu" onClick={(e) => e.stopPropagation()}>
      <div className="me-menu-head"><b>{displayName(me)}</b><span>{state === 'pending' ? `${USER_TYPE_NAME[typeOf(me)]} · 승인 대기` : state === 'noprofile' ? '프로필 미등록' : `${state === 'admin' ? '관리자 · ' : ''}${USER_TYPE_NAME[typeOf(me)]}`}</span></div>
      <a role="menuitem" href="#/me" onClick={onClose}><Icon name="user" size="sm" />{state === 'pending' ? '내 프로필' : '마이페이지'}</a>
      {state === 'admin' && <a role="menuitem" href={waiting ? '#/admin/approvals' : '#/admin'} onClick={onClose}><Icon name="settings" size="sm" />관리자<CountBadge n={waiting} label="가입 승인 대기" />{dot && <span className="alert-dot static" aria-label="수집 실패 알림" />}</a>}
      <button role="menuitem" onClick={() => { onClose(); logout() }}><Icon name="logout" size="sm" />로그아웃</button>
    </div>
  )
}

export function Header({ path }: { path: string }) {
  const { me, state, db } = useStore()
  const [menu, setMenu] = useState(false)
  const [drawer, setDrawer] = useState(false)
  const onMenu = useMenuClick()
  const dot = state === 'admin' && (failedSources(db).length > 0 || pendingUsers(db).length > 0)
  // 주소가 바뀌면 서랍과 내 메뉴를 닫아요
  useEffect(() => { setDrawer(false); setMenu(false) }, [path])
  const current = (to: string) => (path === to || path.startsWith(`${to}/`) ? 'page' : undefined)

  const onMe = (e: MouseEvent) => {
    e.preventDefault()
    e.stopPropagation()
    if (window.matchMedia('(max-width: 767px)').matches) navigate('/me')
    else setMenu((v) => !v)
  }

  return (
    <>
      <header className="site-header">
        <div className="container">
          <a className="logo" href="#/" aria-label="아하 홈"><span>아하</span><LogoMark /></a>
          <nav className="nav" aria-label="주 메뉴">
            {MENU.map(([to, label]) => <a key={to} href={`#${to}`} aria-current={current(to)} onClick={onMenu(to)}>{label}</a>)}
          </nav>
          <div className="header-actions">
            {/* 승인 대기는 종은 보이되 알림이 비어 있어요(2.6절 변경 상자 10번 ④) */}
            {state !== 'guest' && <NotificationCenter path={path} />}
            {state === 'guest'
              // 화면 안에 로그인 입구가 있는 곳(홈 로그인 카드, 게시판 안내 띠, 채용 잠금 화면, 로그인 화면)에서는 숨기고, 나머지(소식 등)에서만 보여요
              ? (signingUp(path) || ['/', '/board', '/jobs', '/login'].includes(path) ? null : <a className="btn btn-primary btn-sm" href={`#/login?next=${encodeURIComponent(path)}`} onClick={() => track('login_click', { entry_point: 'header' })}>로그인</a>)
              : (
                <div className="me-wrap">
                  <a className="me-button" href="#/me" onClick={onMe} aria-haspopup="menu" aria-expanded={menu} aria-label={`내 메뉴: 마이페이지${state === 'admin' ? ', 관리자' : ''}, 로그아웃`}>
                    <Avatar user={me} size="xs" /><span className="me-name">{displayName(me)}</span><Icon name="chevron-down" size="sm" />
                    {dot && <span className="alert-dot" aria-label="관리자 확인할 일 있음" />}
                  </a>
                  {menu && <MeMenu onClose={() => setMenu(false)} />}
                </div>
              )}
            <button className="menu-btn" aria-label="메뉴 열기" onClick={() => setDrawer(true)}><Icon name="menu" /></button>
          </div>
        </div>
      </header>
      {/* 거절된 사람은 구분을 다시 고르는 화면에 있어서 띠를 보이지 않아요 */}
      {me?.approval === 'pending' && <PendingStrip path={path} />}
      {state === 'noprofile' && path !== '/onboarding/profile' && <ProfileStrip converted={isConvertedToStudent(me)} />}
      {drawer && <Drawer path={path} onClose={() => setDrawer(false)} />}
    </>
  )
}

function Drawer({ path, onClose }: { path: string; onClose: () => void }) {
  const { state, db } = useStore()
  const onMenu = useMenuClick()
  const logout = useLogout()
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  return (
    <>
      <div className="drawer-scrim" onClick={onClose} />
      <aside className="drawer" role="dialog" aria-modal="true" aria-label="메뉴">
        <div className="drawer-head">
          <a className="logo" href="#/"><span>아하</span><LogoMark /></a>
          <button className="menu-btn" style={{ display: 'inline-grid' }} aria-label="메뉴 닫기" onClick={onClose}><Icon name="x" /></button>
        </div>
        <nav>
          {MENU.map(([to, label, icon]) => (
            <a key={to} href={`#${to}`} aria-current={path.startsWith(to) ? 'page' : undefined} onClick={(e) => { onMenu(to)(e); onClose() }}><Icon name={icon} />{label}</a>
          ))}
        </nav>
        <div className="drawer-foot">
          {state === 'guest'
            ? (signingUp(path) ? null : <a className="btn btn-primary btn-block" href="#/login" onClick={() => track('login_click', { entry_point: 'header' })}>로그인</a>)
            : <>
              <a className="btn btn-secondary btn-block" href="#/me"><Icon name="user" />{state === 'pending' ? '내 프로필' : '마이페이지'}</a>
              {state === 'admin' && <a className="btn btn-secondary btn-block" href="#/admin"><Icon name="settings" />관리자<CountBadge n={pendingUsers(db).length} label="가입 승인 대기" /></a>}
              <button className="btn btn-ghost btn-block" onClick={() => { onClose(); logout() }}><Icon name="logout" />로그아웃</button>
            </>}
        </div>
      </aside>
    </>
  )
}

const STRIP_KEY = 'aha:strip-closed'

/** 강사·매니저 승인 대기 띠. 닫지 않아요(승인되면 사라져요) */
function PendingStrip({ path }: { path: string }) {
  const { me } = useStore()
  return (
    <div className="profile-strip" role="region" aria-label="가입 승인 안내">
      <div className="container">
        <Icon name="lock" />
        <p>{PENDING_TITLE}. {PENDING_DESC}</p>
        {!me?.profile && path !== '/onboarding/profile' && <a className="btn btn-strong btn-sm" href="#/onboarding/profile" onClick={() => hintEntry('banner')}>프로필 미리 등록</a>}
      </div>
    </div>
  )
}

/** converted: 강사·매니저로 신청했는데 관리자가 수강생으로 바꿔 승인한 사람 */
function ProfileStrip({ converted }: { converted: boolean }) {
  const [closed, setClosed] = useState(() => sessionStorage.getItem(STRIP_KEY) === '1')
  if (closed && !converted) return null
  return (
    <div className="profile-strip" role="region" aria-label="프로필 등록 안내">
      <div className="container">
        <Icon name="idcard" />
        <p>{converted ? '수강생으로 가입됐어요. 수강생 프로필을 채우면 글을 쓰고 수강생을 볼 수 있어요' : '프로필을 등록하면 글을 쓰고 수강생을 볼 수 있어요'}</p>
        <a className="btn btn-strong btn-sm" href="#/onboarding/profile" onClick={() => hintEntry('banner')}>등록하기</a>
        <button className="close" aria-label="안내 닫기" onClick={() => { sessionStorage.setItem(STRIP_KEY, '1'); setClosed(true) }}><Icon name="x" size="sm" /></button>
      </div>
    </div>
  )
}

export function Footer() {
  const guard = useGuard()
  // 관리자 문의 = 게시판 문의/건의 글쓰기. 비로그인·프로필 미등록이면 로그인·프로필 안내를 먼저 띄워요
  const ask = (e: MouseEvent) => { e.preventDefault(); const to = '/board/new?category=ask'; if (guard('profile', to, undefined, 'footer_contact')) navigate(to) }
  return (
    <footer className="site-footer">
      <div className="container">
        <nav style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
          <a href="#/privacy" style={{ color: 'inherit', fontWeight: 600 }}>개인정보 처리방침</a>
          <a href="#/terms" style={{ color: 'inherit' }}>이용약관</a>
          <a href="#/board/new?category=ask" onClick={ask} style={{ color: 'inherit' }}>관리자 문의</a>
        </nav>
      </div>
    </footer>
  )
}

export const Page = ({ children, narrow }: { children: ReactNode; narrow?: boolean }) => (
  <div className={`container page${narrow ? ' container-narrow' : ''}`}>{children}</div>
)
