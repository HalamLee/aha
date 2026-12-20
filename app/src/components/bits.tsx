import type { ReactNode } from 'react'
import { track } from '../lib/analytics'
import { useTrackOnce } from '../lib/useTrackOnce'
import { CATEGORY_NAME, CATEGORY_TAG, jobDomainName, NEWS_CATEGORY_NAME, NEWS_CATEGORY_TAG, type Category, type NewsCategory, type User } from '../mock'
import { deadlineOf } from '../lib/time'
import { memberName } from '../store/selectors'
import { Icon, type IconName } from './Icon'

// 작은 공통 조각: CMP-AVATAR · CMP-TAG · CMP-DEADLINE · CMP-STAFF-BADGE · CMP-EMPTY · CMP-PROFILE-CARD

const TONE = ['', '', 'a2', 'a3', 'a4', 'a5']
type AvatarSize = 'xs' | 'sm' | 'lg' | 'xl' | 'md'

export function Avatar({ user, size = 'md' }: { user?: User; size?: AvatarSize }) {
  const name = memberName(user)
  const tone = !user ? 'a5' : user.profile ? TONE[user.tone] : 'a5'
  const photo = user?.profile?.photo
  const cls = ['avatar', size !== 'md' ? `avatar-${size}` : '', photo ? 'has-photo' : tone].filter(Boolean).join(' ')
  // 프로필 사진이 있으면 사진으로, 없으면(탈퇴·가입 전) 이름 첫 글자로 보여요
  return <span className={cls} aria-hidden="true">{photo ? <img src={photo} alt="" /> : name ? [...name][0] : '?'}</span>
}

export const CatTag = ({ c }: { c: Category }) => <span className={`tag ${CATEGORY_TAG[c]}`}>{CATEGORY_NAME[c]}</span>
export const NewsTag = ({ c }: { c: NewsCategory }) => <span className={`tag ${NEWS_CATEGORY_TAG[c]}`}>{NEWS_CATEGORY_NAME[c]}</span>
/** 채용 카드의 도메인 태그. 기타·빈 값은 보여 주지 않아요(SPEC JOB-01) */
export const DomainTag = ({ domain }: { domain?: string }) => (domain && domain !== 'etc' ? <span className="tag tag-info tag-domain">{jobDomainName(domain)}</span> : null)
// 팀원 공유용 'P1' 표시는 화면에 보이지 않게 해요(자리만 남겨 두어 나중에 다시 켤 수 있어요)
export const P1 = (_: { children?: ReactNode }) => null

export function Dday({ deadline, closed }: { deadline?: string; closed?: boolean }) {
  const d = deadlineOf(deadline, closed)
  const cls = d.kind === 'closed' ? 'closed' : d.kind === 'always' ? 'always' : d.kind === 'open' ? '' : 'soon'
  return <span className={`dday ${cls}`.trim()}>{d.label}</span>
}

export function Empty({ icon, title, desc, action }: { icon: IconName; title: string; desc?: string; action?: ReactNode }) {
  return (
    <div className="empty">
      <span className="empty-mark"><Icon name={icon} size="lg" /></span>
      <h3>{title}</h3>
      {desc && <p>{desc}</p>}
      {action}
    </div>
  )
}

/** 사용자가 쓴 글: HTML로 해석하지 않고, http(s) 주소만 새 탭 링크로 (SPEC 3절) */
export function Linkify({ text }: { text: string }) {
  const parts = text.split(/(https?:\/\/[^\s]+)/g)
  return <>{parts.map((s, i) => (/^https?:\/\//.test(s) ? <a key={i} href={s} target="_blank" rel="noopener noreferrer nofollow">{s}</a> : s))}</>
}

/** 글자 수: 앞뒤 공백을 뺀 뒤, 이모지도 1자 */
export const charLen = (s: string) => [...s.trim()].length

/** 개수 배지(관리자 가입 승인 대기 수 등). 0이면 그리지 않아요 */
export const CountBadge = ({ n, label }: { n: number; label: string }) =>
  n > 0 ? <span className="count-badge" aria-label={`${label} ${n}명`}>{n > 99 ? '99+' : n}</span> : null

/** 승인 대기인 사람에게 막힌 화면(채용·수강생) 위에 띄우는 안내. 잠금 화면(.locked)과 같은 모양이에요 */
export function PendingLock({ grid = 'sk-grid', trigger }: { grid?: 'sk-grid' | 'profile-grid'; trigger: string }) {
  useTrackOnce('pending-lock', () => track('gate_view', { gate_type: 'pending', trigger })) // 잠금 화면이 뜰 때
  return (
    <div className="locked">
      <div className={grid} aria-hidden="true">{Array.from({ length: 6 }, (_, i) => <div key={i} className="sk"><span className="c" /><i /><i /><i /></div>)}</div>
      <div className="lock-card"><div className="dialog">
        <span className="dlg-mark"><Icon name="lock" size="lg" /></span>
        <h2>관리자 승인을 기다리고 있어요</h2>
        <p>승인되면 글쓰기·댓글·수강생·채용이 열려요.</p>
        <div className="dlg-actions"><a className="btn btn-strong btn-lg" href="#/me">내 프로필 보기</a></div>
      </div></div>
    </div>
  )
}
