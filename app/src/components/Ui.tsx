import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { hintEntry, track } from '../lib/analytics'
import { currentHref, navigate } from '../lib/router'
import { useStore } from '../store/AppStore'
import { GoogleG, Icon } from './Icon'
import { MemberCard } from './MemberCard'
import { USER_TYPE_NAME, type User } from '../mock'

// 공통 창과 토스트: CMP-GATE-LOGIN · CMP-GATE-PROFILE · 승인 대기 안내 · CMP-CONFIRM · CMP-TOAST · 수강생 카드 창

interface ToastOpt { msg: string; link?: { href: string; label: string }; error?: boolean }
interface ConfirmOpt { title: string; desc?: string; ok?: string; danger?: boolean; onOk: () => void }
type Gate = { kind: 'login' | 'profile' | 'pending'; next: string; text?: string; trigger?: string; scrapTarget?: string }

interface Ui {
  toast: (msg: string, link?: ToastOpt['link']) => void
  /** trigger: 무엇을 하려다 막혔는지(이용 통계 gate_view의 trigger 코드. ANALYTICS 4.1) */
  gate: (kind: Gate['kind'], next?: string, text?: string, trigger?: string, scrapTarget?: string) => void
  confirm: (opt: ConfirmOpt) => void
  /** 글쓴이 이름을 누르면 카드를 창으로 띄워요(수강생은 전체 카드, 매니저·강사는 간단한 카드) */
  member: (user: User, entry: 'post_author' | 'comment_author') => void
}

/** 승인 대기 띠·안내 창의 문구(2.6절 변경 상자 9번) */
export const PENDING_TITLE = '관리자 승인을 기다리고 있어요'
export const PENDING_DESC = '승인되면 글쓰기·댓글·수강생·채용이 열려요.'

const Ctx = createContext<Ui | null>(null)

export function UiProvider({ children }: { children: ReactNode }) {
  const { me } = useStore()
  const meId = useRef<string | undefined>(undefined)
  meId.current = me?.id
  const [toast, setToast] = useState<ToastOpt | null>(null)
  const [gate, setGate] = useState<Gate | null>(null)
  const [confirm, setConfirm] = useState<ConfirmOpt | null>(null)
  const [member, setMember] = useState<User | null>(null)
  const timer = useRef<number>(undefined)

  const api = useMemo<Ui>(() => ({
    toast: (msg, link) => {
      window.clearTimeout(timer.current)
      setToast({ msg, link })
      timer.current = window.setTimeout(() => setToast(null), 3000)
    },
    gate: (kind, next, text, trigger, scrapTarget) => {
      setGate({ kind, next: next ?? currentHref(), text, trigger, scrapTarget })
      track('gate_view', { gate_type: kind, trigger, ...(trigger === 'scrap' ? { scrap_target: scrapTarget } : {}) })
    },
    confirm: (opt) => setConfirm(opt),
    member: (user, entry) => {
      setMember(user)
      // 누구의 카드인지는 보내지 않아요(is_own·card_kind만)
      track('member_card_open', { entry, is_own: user.id === meId.current, card_kind: (user.type ?? 'STUDENT') === 'STUDENT' ? 'student' : 'staff' })
    },
  }), [])

  const closeGate = useCallback(() => setGate(null), [])
  // 다른 화면으로 가면 열려 있던 안내·확인 창은 닫아요 (뒤로 가기 포함)
  useEffect(() => {
    const off = () => { setGate(null); setConfirm(null); setMember(null) }
    window.addEventListener('popstate', off)
    return () => window.removeEventListener('popstate', off)
  }, [])
  const go = (to: string) => { setGate(null); navigate(to) }
  const cta = () => { if (gate) track('gate_cta_click', { gate_type: gate.kind, trigger: gate.trigger }) }

  return (
    <Ctx.Provider value={api}>
      {children}
      {member && (
        <Dialog onClose={() => setMember(null)} labelId="mc-dlg" wide>
          <span id="mc-dlg" className="sr-only">{member.profile?.name} {USER_TYPE_NAME[member.type ?? 'STUDENT']} 카드</span>
          <MemberCard user={member} />
        </Dialog>
      )}
      {gate?.kind === 'login' && (
        <Dialog onClose={closeGate} labelId="gl-t">
          <span className="dlg-mark"><Icon name="user" size="lg" /></span>
          <h2 id="gl-t">로그인이 필요해요</h2>
          <div className="dlg-actions">
            <button className="google-button" onClick={() => { cta(); track('login_click', { entry_point: 'gate' }); go(`/login?next=${encodeURIComponent(gate.next)}`) }}><GoogleG />Google로 계속하기</button>
          </div>
        </Dialog>
      )}
      {gate?.kind === 'profile' && (
        <Dialog onClose={closeGate} labelId="gp-t">
          <span className="dlg-mark"><Icon name="idcard" size="lg" /></span>
          <h2 id="gp-t">프로필을 등록하면 함께할 수 있어요</h2>
          <p>서로 알아야 교류가 시작돼요.</p>
          <div className="dlg-actions">
            <button className="btn btn-strong btn-lg" onClick={() => { cta(); hintEntry('gate'); go(`/onboarding/profile?next=${encodeURIComponent(gate.next)}`) }}>프로필 등록하기</button>
            <button className="btn btn-ghost" onClick={closeGate}>다음에 할게요</button>
          </div>
        </Dialog>
      )}
      {gate?.kind === 'pending' && (
        <Dialog onClose={closeGate} labelId="gw-t">
          <span className="dlg-mark"><Icon name="lock" size="lg" /></span>
          <h2 id="gw-t">{PENDING_TITLE}</h2>
          <p>{PENDING_DESC}</p>
          <div className="dlg-actions">
            <button className="btn btn-strong btn-lg" onClick={() => { cta(); closeGate() }}>확인</button>
          </div>
        </Dialog>
      )}
      {confirm && (
        <Dialog onClose={() => setConfirm(null)} labelId="cf-t" confirm>
          <h2 id="cf-t">{confirm.title}</h2>
          {confirm.desc && <p>{confirm.desc}</p>}
          <div className="dlg-actions row2">
            <button className="btn btn-secondary btn-lg" onClick={() => setConfirm(null)}>취소</button>
            <button className={`btn btn-lg ${confirm.danger === false ? 'btn-strong' : 'btn-danger-fill'}`} onClick={() => { setConfirm(null); confirm.onOk() }}>{confirm.ok ?? '삭제'}</button>
          </div>
        </Dialog>
      )}
      {toast && (
        <div className="toast-dock">
          <div className={`toast${toast.error ? ' error' : ''}`} role="status">
            <Icon name="check" size="sm" />{toast.msg}
            {toast.link && <a href={`${toast.link.href}`} style={{ pointerEvents: 'auto' }}>{toast.link.label}</a>}
          </div>
        </div>
      )}
    </Ctx.Provider>
  )
}

export function Dialog({ children, onClose, labelId, confirm, wide, className }: { children: ReactNode; onClose: () => void; labelId: string; confirm?: boolean; wide?: boolean; className?: string }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  return (
    <div className="scrim" onClick={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div className={`dialog${confirm ? ' confirm' : ''}${wide ? ' member-dlg' : ''}${className ? ` ${className}` : ''}`} role={confirm ? 'alertdialog' : 'dialog'} aria-modal="true" aria-labelledby={labelId}>
        {!confirm && <button className="dlg-close" aria-label="닫기" onClick={onClose}><Icon name="x" /></button>}
        {children}
      </div>
    </div>
  )
}

export function useUi(): Ui {
  const v = useContext(Ctx)
  if (!v) throw new Error('UiProvider 안에서만 쓸 수 있어요')
  return v
}
