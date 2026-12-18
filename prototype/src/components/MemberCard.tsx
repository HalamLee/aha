import { domainName, GENDER_NAME, GOAL_NAME, jobName, USER_TYPE_NAME, USER_TYPE_TAG, type User } from '../mock'
import { typeOf } from '../store/selectors'
import { Avatar } from './bits'
import { Icon } from './Icon'

// 수강생 카드(전체 정보): 상세 페이지 없이 목록 카드 하나에 공개 항목을 모두 보여 줘요. 쓴 글은 마이페이지 '내 활동'에서 봐요.
// 매니저·강사 카드(간단): 사진 · 이름 · 유형 배지 · 상태 메시지만 보여요. 글·댓글의 이름을 누르면 창으로 떠요.

// 고른 게 없으면 희망은 "미정", 이전은 "없음"으로 보여요
const tags = (codes: string[], cls: string, name: (c: string) => string, empty: string) =>
  codes.length ? codes.map((c) => <span key={c} className={`tag ${cls}`}>{name(c)}</span>) : <span className="tag tag-empty">{empty}</span>

export function MemberCard({ user, mine, highlight }: { user: User; mine?: boolean; highlight?: boolean }) {
  const p = user.profile
  if (!p) return null
  const type = typeOf(user)
  if (type !== 'STUDENT') {
    return (
      <article id={`member-${user.id}`} className={`member-card simple${highlight ? ' is-focus' : ''}`} aria-label={`${p.name} ${USER_TYPE_NAME[type]} 카드`}>
        <div className="mc-top">
          <Avatar user={user} size="lg" />
          <div className="mc-who">
            <h2 className="mc-name">{p.name}{mine && <span className="badge-author">나</span>}</h2>
            <span className={`tag ${USER_TYPE_TAG[type]}`}>{USER_TYPE_NAME[type]}</span>
          </div>
        </div>
        {p.status ? <p className="status">{p.status}</p> : <p className="status none">아직 상태 메시지가 없어요</p>}
      </article>
    )
  }
  return (
    <article id={`member-${user.id}`} className={`member-card${highlight ? ' is-focus' : ''}`} aria-label={`${p.name} 수강생 카드`}>
      <div className="mc-top">
        <Avatar user={user} size="lg" />
        <div className="mc-who">
          <h2 className="mc-name">{p.name}{mine && <span className="badge-author">나</span>}</h2>
          {p.goal && <span className="goal">{GOAL_NAME[p.goal]}</span>}
        </div>
      </div>
      {p.status ? <p className="status">{p.status}</p> : <p className="status none">아직 상태 메시지가 없어요</p>}
      <div className="mc-groups">
        <section className="mc-group">
          <h3>이전 경험</h3>
          <dl>
            <dt>직무</dt><dd>{tags(p.prevJobs ?? [], 'tag-outline', (c) => jobName(c, p.prevJobEtc), '없음')}</dd>
            <dt>도메인</dt><dd>{tags(p.prevDomains ?? [], 'tag-outline', (c) => domainName(c, p.prevDomainEtc), '없음')}</dd>
          </dl>
        </section>
        <section className="mc-group want">
          <h3>희망 분야</h3>
          <dl>
            <dt>직무</dt><dd>{tags(p.wantJobs ?? [], 'tag-job', (c) => jobName(c, p.wantJobEtc), '미정')}</dd>
            <dt>도메인</dt><dd>{tags(p.wantDomains ?? [], 'tag-job', (c) => domainName(c, p.wantDomainEtc), '미정')}</dd>
          </dl>
        </section>
      </div>
      <dl className="mc-rows">
        <dt>거주 지역</dt><dd>{p.sido ? <span className="mc-loc"><Icon name="pin" size="sm" />{p.sido} {p.sigungu ?? ''}</span> : <span className="tag tag-empty">미입력</span>}</dd>
        <dt>성별</dt><dd>{p.gender ? GENDER_NAME[p.gender] : <span className="tag tag-empty">미입력</span>}</dd>
      </dl>
    </article>
  )
}
