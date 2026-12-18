import type { ReactNode } from 'react'
import { Avatar, Dday, NewsTag, P1 } from '../components/bits'
import { Icon } from '../components/Icon'
import { useUi } from '../components/Ui'
import { jobPlatformName, JOB_PLATFORMS, newsPlatformName, NEWS_PLATFORMS } from '../mock'
import { dateOnly, deadlineOf, stampTime } from '../lib/time'
import { useStore } from '../store/AppStore'
import { collectNow, deleteJob, deleteNews, deletePost, setJobHidden, setNewsHidden, setPinned, setUserStatus } from '../store/actions'
import { displayName, failedSources, visiblePosts } from '../store/selectors'
import { Head, JobForm, NewsForm } from './AdminForms'

// SCR-ADMIN-01~06 관리자 (ADMIN-01·02·04·06, SRC-05·06). 관리자가 아니면 App에서 404를 보여 줘요.
// 채용·뉴스레터는 관리자가 직접 등록해요(붙여 넣기, 또는 Claude가 이 폼을 채워요). GeekNews만 공식 피드로 자동 수집해요.

const short = stampTime // 26.12.18 07:03
const WEEK_MS = 7 * 24 * 60 * 60_000
const COOLDOWN_MS = 10 * 60_000

function AdminShell({ path, children }: { path: string; children: ReactNode }) {
  const { db } = useStore()
  const failed = failedSources(db).length > 0
  const link = (to: string, icon: 'settings' | 'briefcase' | 'news' | 'users' | 'pen', label: string, extra?: ReactNode) => (
    <a href={`#${to}`} aria-current={(to === '/admin' ? path === to : path.startsWith(to)) ? 'page' : undefined}><Icon name={icon} size="sm" />{label}{extra}</a>
  )
  return (
    <div className="container page">
      <div className="admin">
        <nav className="admin-nav" aria-label="관리자 메뉴">
          <p className="cap">관리자</p>
          {link('/admin', 'settings', '수집 현황', failed && <span className="alert-dot static" aria-label="실패한 피드 있음" />)}
          {link('/admin/jobs', 'briefcase', '채용 공고')}
          {link('/admin/news', 'news', '소식')}
          {link('/admin/notices', 'pen', '공지 등록')}
          {link('/admin/users', 'users', '회원 관리', <P1 />)}
        </nav>
        <section>
          <span className="admin-badge"><Icon name="lock" size="sm" />관리자만 볼 수 있어요 · 데스크톱 기준</span>
          {children}
        </section>
      </div>
    </div>
  )
}

type Row = { platform: string; platformEtc?: string; collectedAt: string; deletedAt?: string }

/** 플랫폼별 등록 현황: 전체 수 · 최근 7일 등록 수 · 마지막 등록 시각 */
function PlatformTable({ title, list, items, name }: { title: string; list: [string, string][]; items: Row[]; name: (c: string) => string }) {
  const live = items.filter((x) => !x.deletedAt)
  const since = Date.now() - WEEK_MS
  return (
    <section className="plat-block">
      <h2>{title}</h2>
      <div className="table-scroll"><table className="data-table">
        <thead><tr><th>플랫폼</th><th>전체</th><th>최근 7일 등록</th><th>마지막 등록</th></tr></thead>
        <tbody>{list.map(([code]) => {
          const mine = live.filter((x) => x.platform === code)
          const last = mine.map((x) => x.collectedAt).sort().at(-1)
          const recent = mine.filter((x) => new Date(x.collectedAt).getTime() >= since).length
          return (
            <tr key={code}>
              <td className="t">{name(code)}</td>
              <td>{mine.length ? `${mine.length}건` : <span className="muted">-</span>}</td>
              <td>{recent ? `${recent}건` : <span className="muted">-</span>}</td>
              <td className="muted">{last ? short(last) : '아직 없어요'}</td>
            </tr>
          )
        })}</tbody>
      </table></div>
    </section>
  )
}

function Collect() {
  const { db, update } = useStore()
  const ui = useUi()
  const failed = failedSources(db)
  const live = (s: 'job' | 'news') => (s === 'job' ? db.jobs : db.news).filter((x) => !x.deletedAt)
  const count = (s: 'job' | 'news') => ({ on: live(s).filter((x) => !x.hidden).length, off: live(s).filter((x) => x.hidden).length })
  const run = () => {
    const last = db.lastCollectAt ? new Date(db.lastCollectAt).getTime() : 0
    const wait = Math.ceil((COOLDOWN_MS - (Date.now() - last)) / 60_000)
    if (wait > 0) return ui.toast(`지금 모으기는 10분에 한 번 쓸 수 있어요. ${wait}분 뒤에 다시 눌러 주세요`)
    update(collectNow)
    ui.toast('GeekNews 피드를 다시 읽었어요 (프로토타입은 결과를 흉내만 내요)')
  }
  return (
    <>
      <Head title="수집 현황" desc="채용 공고와 뉴스레터는 직접 등록해요. 개발 소식(GeekNews)만 공식 피드로 자동으로 들어와요." />
      {failed.length > 0 && (
        <div className="fail-box" role="alert">
          <h2><Icon name="alert" size="sm" />읽어 오지 못한 피드가 있어요</h2>
          <ul>{failed.map((s) => (
            <li key={s.key}><b>{s.name}</b><span>{s.error ?? '피드를 읽지 못했어요. 지난 소식은 그대로 보여 주고 있어요.'}</span>
              <span className="when">실패 {short(s.lastTriedAt)} · 마지막 성공 {short(s.lastSuccessAt)}</span></li>
          ))}</ul>
        </div>
      )}
      <PlatformTable title="채용 공고 · 플랫폼별 등록" list={JOB_PLATFORMS} items={db.jobs} name={(c) => jobPlatformName(c)} />
      <PlatformTable title="소식 · 플랫폼별 등록" list={NEWS_PLATFORMS} items={db.news} name={(c) => newsPlatformName(c)} />
      <section className="plat-block">
        <h2>GeekNews 자동 수집</h2>
        <div className="collect-bar">
          <p>매일 <b>07:00</b>에 GeekNews 공식 피드를 읽어 와요. 지금 모으기는 10분에 한 번 쓸 수 있어요.</p>
          <button className="btn btn-strong" onClick={run}><Icon name="refresh" size="sm" />지금 모으기</button>
        </div>
        <div className="table-scroll"><table className="data-table">
          <thead><tr><th>피드</th><th>상태</th><th>마지막 성공</th><th>마지막 시도</th><th>읽은 건수</th><th>실패 이유</th></tr></thead>
          <tbody>{db.sources.map((s) => (
            <tr key={s.key}>
              <td className="t">{s.name}</td>
              <td><span className={`status${s.status === 'fail' ? ' stop' : ''}`}>{s.status === 'fail' ? '실패' : '정상'}</span></td>
              <td>{short(s.lastSuccessAt)}</td><td className="muted">{short(s.lastTriedAt)}</td>
              <td>{s.status === 'fail' ? '-' : `${s.count}건`}</td>
              <td>{s.error ?? <span className="muted">-</span>}</td>
            </tr>
          ))}</tbody>
        </table></div>
      </section>
      <div className="quick-links">
        <a href="#/admin/jobs"><Icon name="briefcase" />채용 공고 관리<span>게시 중 {count('job').on} · 숨김 {count('job').off}</span></a>
        <a href="#/admin/news"><Icon name="news" />소식 관리<span>게시 중 {count('news').on} · 숨김 {count('news').off}</span></a>
      </div>
    </>
  )
}

function useHide() {
  const ui = useUi()
  return (hidden: boolean, apply: () => void) => {
    if (hidden) { apply(); ui.toast('다시 보이게 했어요'); return }
    ui.confirm({ title: '숨길까요?', desc: '수강생 화면에서 바로 사라져요. 언제든 다시 보이게 할 수 있어요.', ok: '숨김', onOk: () => { apply(); ui.toast('숨겼어요') } })
  }
}
function useRemove() {
  const ui = useUi()
  return (apply: () => void) => ui.confirm({ title: '삭제할까요?', desc: '목록에서 사라지고 되돌릴 수 없어요. 잠시 내리려면 ‘숨김’을 써 주세요.', ok: '삭제', onOk: () => { apply(); ui.toast('삭제했어요') } })
}

function JobsAdmin() {
  const { db, update } = useStore()
  const hide = useHide()
  const remove = useRemove()
  const rows = db.jobs.filter((j) => !j.deletedAt).sort((a, b) => b.collectedAt.localeCompare(a.collectedAt))
  return (
    <>
      <Head title="채용 공고 관리" desc="채용 플랫폼에서 모은 공고를 등록하고, 숨기거나 고쳐요." action={<a className="btn btn-strong" href="#/admin/jobs/new"><Icon name="plus" />새 공고</a>} />
      <div className="table-scroll"><table className="data-table">
        <thead><tr><th>회사</th><th>공고 제목</th><th>마감</th><th>플랫폼</th><th>상태</th><th>등록 시각</th><th /></tr></thead>
        <tbody>{rows.map((j) => {
          const closed = deadlineOf(j.deadline, j.recruitClosed).closed
          return (
            <tr key={j.id} className={j.hidden ? 'hidden-row' : ''}>
              <td>{j.company}</td><td className="t">{j.title}</td>
              <td><Dday deadline={j.deadline} closed={j.recruitClosed} /></td>
              <td><span className="src-pill">{jobPlatformName(j.platform, j.platformEtc)}</span></td>
              <td><span className={`status${j.hidden || closed ? ' off' : ''}`}>{j.hidden ? '숨김' : closed ? '마감' : '게시 중'}</span></td>
              <td className="muted">{short(j.collectedAt)}</td>
              <td style={{ whiteSpace: 'nowrap' }}>
                <button className={`btn ${j.hidden ? 'btn-secondary' : 'btn-ghost'} btn-sm`} onClick={() => hide(j.hidden, () => update((d) => setJobHidden(d, j.id, !j.hidden)))}>{j.hidden ? '다시 보이기' : '숨김'}</button>
                <a className="btn btn-ghost btn-sm" href={`#/admin/jobs/${j.id}/edit`}>수정</a>
                <button className="btn btn-danger btn-sm" onClick={() => remove(() => update((d) => deleteJob(d, j.id)))}>삭제</button>
              </td>
            </tr>
          )
        })}</tbody>
      </table></div>
      <p className="help" style={{ marginTop: 12 }}>‘숨김’은 수강생 화면에서만 내려가요. 내용이 틀리면 ‘수정’에서 원문 본문을 다시 붙여 넣어 주세요.</p>
    </>
  )
}

function NewsAdmin() {
  const { db, update } = useStore()
  const hide = useHide()
  const remove = useRemove()
  const rows = db.news.filter((n) => !n.deletedAt).sort((a, b) => b.publishedAt.localeCompare(a.publishedAt))
  return (
    <>
      <Head title="소식 관리" desc="뉴스레터·블로그 글을 등록하고, 숨기거나 고쳐요. 개발 소식(GeekNews)은 자동으로 들어와요." action={<a className="btn btn-strong" href="#/admin/news/new"><Icon name="plus" />새 소식</a>} />
      <div className="table-scroll"><table className="data-table">
        <thead><tr><th>제목</th><th>뉴스레터·매체</th><th>분류</th><th>발행일</th><th>플랫폼</th><th>상태</th><th /></tr></thead>
        <tbody>{rows.map((n) => (
          <tr key={n.id} className={n.hidden ? 'hidden-row' : ''}>
            <td className="t">{n.title}</td><td>{n.outlet}</td><td><NewsTag c={n.category} /></td>
            <td>{dateOnly(n.publishedAt)}</td>
            <td><span className="src-pill">{newsPlatformName(n.platform, n.platformEtc)}</span></td>
            <td><span className={`status${n.hidden ? ' off' : ''}`}>{n.hidden ? '숨김' : '게시 중'}</span></td>
            <td style={{ whiteSpace: 'nowrap' }}>
              <button className={`btn ${n.hidden ? 'btn-secondary' : 'btn-ghost'} btn-sm`} onClick={() => hide(n.hidden, () => update((d) => setNewsHidden(d, n.id, !n.hidden)))}>{n.hidden ? '다시 보이기' : '숨김'}</button>
              {n.platform !== 'geeknews' && <>
                <a className="btn btn-ghost btn-sm" href={`#/admin/news/${n.id}/edit`}>수정</a>
                <button className="btn btn-danger btn-sm" onClick={() => remove(() => update((d) => deleteNews(d, n.id)))}>삭제</button>
              </>}
            </td>
          </tr>
        ))}</tbody>
      </table></div>
      <p className="help" style={{ marginTop: 12 }}>GeekNews에서 자동으로 들어온 소식은 숨기기만 할 수 있어요. 나머지는 ‘수정’으로 고칠 수 있어요.</p>
    </>
  )
}

const PIN_LIMIT = 3

/** 관리자 모드 글쓰기 = 공지 등록. 공지는 게시판에 다른 글과 함께 보이고, 고정은 선택이에요. */
function NoticesAdmin() {
  const { db, update } = useStore()
  const ui = useUi()
  const rows = visiblePosts(db).filter((p) => p.category === 'notice')
  const pinnedCount = rows.filter((p) => p.pinned).length
  const pin = (id: string, on: boolean) => { update((d) => setPinned(d, id, on)); ui.toast(on ? '게시판 맨 위에 고정했어요' : '고정을 풀었어요') }
  const remove = (id: string) => ui.confirm({
    title: '공지를 삭제할까요?', desc: '댓글도 함께 보이지 않게 돼요. 삭제한 글은 되돌릴 수 없어요.',
    onOk: () => { update((d) => deletePost(d, id, 'admin')); ui.toast('삭제했어요') },
  })
  return (
    <>
      <Head title="공지 등록·관리" desc="공지는 ‘관리자’ 이름으로 올라가고, 게시판에 다른 글과 함께 최신순으로 보여요." action={<a className="btn btn-strong" href="#/board/new?as=admin"><Icon name="plus" />공지 등록</a>} />
      {pinnedCount > PIN_LIMIT && (
        <div className="fail-box" role="status">
          <h2><Icon name="alert" size="sm" />고정한 공지가 {pinnedCount}개예요</h2>
          <ul><li><span>게시판 맨 위가 공지로 가득 차지 않게 {PIN_LIMIT}개 이하로 두는 걸 권해요. 오래된 공지의 고정을 풀어 주세요.</span></li></ul>
        </div>
      )}
      {rows.length === 0 ? <p className="help">아직 등록한 공지가 없어요. [공지 등록]으로 첫 공지를 올려 보세요.</p> : (
        <div className="table-scroll"><table className="data-table">
          <thead><tr><th>제목</th><th>작성일</th><th>고정</th><th /></tr></thead>
          <tbody>{rows.map((p) => (
            <tr key={p.id}>
              <td className="t"><a href={`#/board/${p.id}`}>{p.title}</a></td>
              <td className="muted">{dateOnly(p.createdAt)}</td>
              <td>{p.pinned ? <span className="tag tag-notice"><Icon name="pushpin" size="sm" />고정 중</span> : <span className="muted">-</span>}</td>
              <td style={{ whiteSpace: 'nowrap' }}>
                <button className={`btn ${p.pinned ? 'btn-secondary' : 'btn-ghost'} btn-sm`} onClick={() => pin(p.id, !p.pinned)}>{p.pinned ? '고정 끄기' : '고정 켜기'}</button>
                <a className="btn btn-ghost btn-sm" href={`#/board/${p.id}/edit`}>수정</a>
                <button className="btn btn-danger btn-sm" onClick={() => remove(p.id)}>삭제</button>
              </td>
            </tr>
          ))}</tbody>
        </table></div>
      )}
      <p className="help" style={{ marginTop: 12 }}>고정은 게시판 전체·공지 탭 1쪽 맨 위에 핀 표시와 함께 보여요. 댓글·좋아요·수정·삭제는 다른 글과 같아요.</p>
    </>
  )
}

function UsersAdmin() {
  const { db, me, update } = useStore()
  const ui = useUi()
  const rows = db.users.filter((u) => u.consentedAt).sort((a, b) => b.joinedAt.localeCompare(a.joinedAt))
  const toggle = (id: string, name: string, active: boolean) => {
    if (!active) { update((d) => setUserStatus(d, id, 'active')); ui.toast(`${name}님의 정지를 풀었어요`); return }
    ui.confirm({ title: `${name}님을 정지할까요?`, desc: '정지하면 바로 로그아웃되고 다시 로그인할 수 없어요. 쓴 글은 남아요.', ok: '정지', onOk: () => { update((d) => setUserStatus(d, id, 'suspended')); ui.toast('정지했어요') } })
  }
  return (
    <>
      <Head title="회원 관리" desc="정지하면 바로 로그아웃되고 다시 로그인할 수 없어요. 쓴 글은 남아요." />
      <div className="table-scroll"><table className="data-table">
        <thead><tr><th>이름</th><th>관리자</th><th>가입일</th><th>프로필</th><th>상태</th><th /></tr></thead>
        <tbody>{rows.map((u) => {
          const active = u.status === 'active'
          const self = u.id === me?.id
          return (
            <tr key={u.id} className={active ? '' : 'hidden-row'}>
              <td className="t"><span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}><Avatar user={u} size="xs" />{displayName(u)}</span></td>
              <td>{u.isAdmin ? <span className="tag tag-outline">관리자</span> : <span className="muted">-</span>}</td>
              <td className="muted">{dateOnly(u.joinedAt)}</td>
              <td>{u.profile ? '등록' : <span className="muted">미등록</span>}</td>
              <td><span className={`status${active ? '' : ' stop'}`}>{active ? '이용 중' : '정지'}</span></td>
              <td>{!self && !u.isAdmin && <button className={`btn ${active ? 'btn-danger' : 'btn-secondary'} btn-sm`} onClick={() => toggle(u.id, displayName(u), active)}>{active ? '정지' : '정지 풀기'}</button>}</td>
            </tr>
          )
        })}</tbody>
      </table></div>
    </>
  )
}

export default function Admin({ path, id }: { path: string; id?: string }) {
  let body: ReactNode
  if (path === '/admin') body = <Collect />
  else if (path === '/admin/jobs') body = <JobsAdmin />
  else if (path === '/admin/jobs/new' || (id && path.startsWith('/admin/jobs/'))) body = <JobForm key={path} id={id} />
  else if (path === '/admin/notices') body = <NoticesAdmin />
  else if (path === '/admin/news') body = <NewsAdmin />
  else if (path === '/admin/news/new' || (id && path.startsWith('/admin/news/'))) body = <NewsForm key={path} id={id} />
  else body = <UsersAdmin />
  return <AdminShell path={path}>{body}</AdminShell>
}
