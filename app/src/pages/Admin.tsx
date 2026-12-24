import { useEffect, useState, type MouseEvent as ReactMouseEvent, type ReactNode } from 'react'
import { Avatar, CatTag, CountBadge, Dday, Empty, NewsTag, P1 } from '../components/bits'
import { Icon } from '../components/Icon'
import { Pager, usePaged } from '../components/Pager'
import { useUi } from '../components/Ui'
import { isAutoNews, jobPlatformName, lacksInsight, jobRegionName, JOB_PLATFORMS, newsPlatformName, NEWS_PLATFORMS, USER_TYPE_NAME, USER_TYPE_TAG, type Job, type UserType } from '../mock'
import { track } from '../lib/analytics'
import { navigate } from '../lib/router'
import { dateOnly, deadlineOf, fullTime, stampTime } from '../lib/time'
import { useStore } from '../store/AppStore'
import { hasStudentFields } from '../store/actions'
import { displayName, failedSources, authorName, memberName, memberStatusName, pendingUsers, recentSignups, typeOf, visiblePosts, type JobSortMode } from '../store/selectors'
import type { ApprovalDecision } from '../store/types'
import { Head, JobForm, NewsForm } from './AdminForms'
import { LiveGeekNewsActions } from './AdminGeeknews'
import { PublishBar, PublishButton, PublishCell, PublishCheck, PublishHead, PublishHeadStatus, usePublish } from './AdminPublish'

// SCR-ADMIN-01~06 관리자 (ADMIN-01·02·04·06, SRC-05·06). 관리자가 아니면 App에서 404를 보여 줘요.
// 채용·뉴스레터는 관리자가 직접 등록해요(붙여 넣기, 또는 Claude가 이 폼을 채워요). GeekNews만 공식 피드로 자동 수집해요.

const short = stampTime // 26.12.18 07:03
const WEEK_MS = 7 * 24 * 60 * 60_000
const COOLDOWN_MS = 10 * 60_000

function AdminShell({ path, children }: { path: string; children: ReactNode }) {
  const { db } = useStore()
  const failed = failedSources(db).length > 0
  const waiting = pendingUsers(db).length
  const link = (to: string, icon: 'settings' | 'briefcase' | 'news' | 'users' | 'pen' | 'idcard' | 'message', label: string, extra?: ReactNode) => (
    <a href={`${to}`} aria-current={(to === '/admin' ? path === to : path.startsWith(to)) ? 'page' : undefined}><Icon name={icon} size="sm" />{label}{extra}</a>
  )
  return (
    <div className={`container page${/^\/admin\/(jobs|news)\/?$/.test(path) ? ' admin-wide' : ''}`}>
      <div className="admin">
        <nav className="admin-nav" aria-label="관리자 메뉴">
          <p className="cap">관리자</p>
          {link('/admin', 'settings', '수집 현황', failed && <span className="alert-dot static" aria-label="실패한 피드 있음" />)}
          {link('/admin/jobs', 'briefcase', '채용공고')}
          {link('/admin/news', 'news', '소식')}
          {link('/admin/posts', 'message', '게시글 관리')}
          {link('/admin/notices', 'pen', '공지 등록')}
          {link('/admin/approvals', 'idcard', '가입 승인', <CountBadge n={waiting} label="승인 대기" />)}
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

/** 목록 행을 눌러도 우리 서비스의 상세 화면으로 간다. 행 안의 링크·버튼·체크박스는 제 동작대로 둔다 */
const rowToDetail = (href: string) => (e: ReactMouseEvent) => {
  if (!(e.target as HTMLElement).closest('a, button, input, label')) navigate(href)
}

type Row = { platform: string; platformEtc?: string; collectedAt: string; hidden: boolean; deletedAt?: string }

/** 플랫폼별 등록 현황: 게시 중 건수(숨긴 것 빼고) · 최근 7일 등록 수 · 마지막 등록 시각(SPEC ADMIN-05) */
function PlatformTable({ title, list, items, name }: { title: string; list: [string, string][]; items: Row[]; name: (c: string) => string }) {
  const live = items.filter((x) => !x.deletedAt)
  const since = Date.now() - WEEK_MS
  return (
    <section className="plat-block">
      <h2>{title}</h2>
      <div className="table-scroll"><table className="data-table">
        <thead><tr><th>플랫폼</th><th>게시 중</th><th>최근 7일 등록</th><th>마지막 등록</th></tr></thead>
        <tbody>{list.map(([code]) => {
          const mine = live.filter((x) => x.platform === code)
          const last = mine.map((x) => x.collectedAt).sort().at(-1)
          const recent = mine.filter((x) => new Date(x.collectedAt).getTime() >= since).length
          const on = mine.filter((x) => !x.hidden).length
          return (
            <tr key={code}>
              <td className="t">{name(code)}</td>
              <td>{mine.length ? `${on}건` : <span className="muted">-</span>}</td>
              <td>{recent ? `${recent}건` : <span className="muted">-</span>}</td>
              <td className="muted">{last ? short(last) : '아직 없어요'}</td>
            </tr>
          )
        })}</tbody>
      </table></div>
    </section>
  )
}

/** 최근 7일 새 가입자: 수강생은 승인 없이 들어와서, 모르는 사람은 회원 관리로 넘어가 정지해요. 이메일은 보이지 않아요 */
function NewMembers() {
  const { db } = useStore()
  const rows = recentSignups(db)
  return (
    <section className="card new-members" aria-labelledby="new-members-title">
      <h2 id="new-members-title">최근 7일 새 가입자 <span>{rows.length}명</span></h2>
      {rows.length === 0 ? <p className="help empty-inline">최근 7일 동안 새로 가입한 사람이 없어요</p> : (
        <ul>{rows.map((u) => {
          const type = typeOf(u)
          const status = memberStatusName(u)
          return (
            <li key={u.id}>
              <Avatar user={u} size="sm" />
              <div className="who">
                <b>{displayName(u)}</b>
                <span>
                  <span className={`tag ${USER_TYPE_TAG[type]}`}>{USER_TYPE_NAME[type]}</span>
                  {status !== '이용 중' && <span className="status stop">{status}</span>}
                  가입 {fullTime(u.consentedAt!)}
                </span>
              </div>
              <a className="btn btn-secondary btn-sm" href={`/admin/users?focus=${u.id}`}>회원 관리에서 보기</a>
            </li>
          )
        })}</ul>
      )}
    </section>
  )
}

function Collect() {
  const { db, demo, mode } = useStore()
  const ui = useUi()
  const failed = failedSources(db)
  const waiting = pendingUsers(db).length
  const live = (s: 'job' | 'news') => (s === 'job' ? db.jobs : db.news).filter((x) => !x.deletedAt)
  const count = (s: 'job' | 'news') => ({ on: live(s).filter((x) => !x.hidden).length, off: live(s).filter((x) => x.hidden).length })
  const run = () => {
    const last = db.lastCollectAt ? new Date(db.lastCollectAt).getTime() : 0
    const wait = Math.ceil((COOLDOWN_MS - (Date.now() - last)) / 60_000)
    if (wait > 0) return ui.toast(`지금 읽기는 10분에 한 번 쓸 수 있어요. ${wait}분 뒤에 다시 눌러 주세요`)
    demo?.collectNow()
    ui.toast('GeekNews 피드를 다시 읽었어요 (프로토타입은 결과를 흉내만 내요)')
  }
  return (
    <>
      <Head title="수집 현황" desc="채용공고와 뉴스레터는 직접 등록해요. GeekNews·요즘IT만 공식 피드로 자동으로 들어와요." />
      {waiting > 0 && (
        <div className="prompt-banner" role="status" style={{ marginBottom: 20 }}>
          <span className="pb-icon"><Icon name="idcard" /></span>
          <div className="pb-text"><strong>가입 승인을 기다리는 사람이 {waiting}명 있어요</strong><span>강사·매니저로 신청한 사람이에요. 승인하면 글쓰기·댓글·수강생·채용이 열려요.</span></div>
          <a className="btn btn-strong btn-sm" href="/admin/approvals">가입 승인 보기</a>
        </div>
      )}
      {failed.length > 0 && (
        <div className="fail-box" role="alert">
          <h2><Icon name="alert" size="sm" />읽어 오지 못한 피드가 있어요</h2>
          <ul>{failed.map((s) => (
            <li key={s.key}><b>{s.name}</b><span>{s.error ?? '피드를 읽지 못했어요. 지난 소식은 그대로 보여 주고 있어요.'}</span>
              <span className="when">실패 {short(s.lastTriedAt)} · 마지막 성공 {short(s.lastSuccessAt)}</span></li>
          ))}</ul>
        </div>
      )}
      <NewMembers />
      <PlatformTable title="채용공고 · 플랫폼별 등록" list={JOB_PLATFORMS} items={db.jobs} name={(c) => jobPlatformName(c)} />
      <PlatformTable title="소식 · 플랫폼별 등록" list={NEWS_PLATFORMS} items={db.news} name={(c) => newsPlatformName(c)} />
      <section className="plat-block">
        <h2>GeekNews·요즘IT 자동 수집</h2>
        <div className="collect-bar">
          {mode === 'live'
            ? <p>GeekNews와 요즘IT는 <b>개발계에서만</b> 매일 07:00에 자동으로 읽어 와요. 운영에는 <b>운영계로 게시하기</b>로 GeekNews와 요즘IT를 올려요. 지금 읽기는 10분에 한 번 쓸 수 있어요.</p>
            : <p>매일 <b>07:00</b>에 GeekNews 공식 피드를 읽어 와요. 지금 읽기는 10분에 한 번 쓸 수 있어요.</p>}
          {mode === 'live'
            ? <LiveGeekNewsActions />
            : <button className="btn btn-strong" onClick={run}><Icon name="refresh" size="sm" />지금 읽기</button>}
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
        <a href="/admin/jobs"><Icon name="briefcase" />채용공고 관리<span>게시 중 {count('job').on} · 숨김 {count('job').off}</span></a>
        <a href="/admin/news"><Icon name="news" />소식 관리<span>게시 중 {count('news').on} · 숨김 {count('news').off}</span></a>
      </div>
    </>
  )
}

/** 성공 토스트는 저장이 끝난 뒤에 띄워요. 실패하면 저장소가 실패 토스트 하나만 띄워요(데모는 바로 성공) */
function useAfter() {
  const ui = useUi()
  return (work: Promise<unknown>, msg: string) => { work.then(() => ui.toast(msg), () => {}) }
}
function useHide() {
  const ui = useUi()
  const after = useAfter()
  return (hidden: boolean, apply: () => Promise<void>) => {
    if (hidden) return after(apply(), '다시 보이게 했어요')
    ui.confirm({ title: '숨길까요?', desc: '수강생 화면에서 바로 사라져요. 언제든 다시 보이게 할 수 있어요.', ok: '숨김', onOk: () => after(apply(), '숨겼어요') })
  }
}
function useRemove() {
  const ui = useUi()
  const after = useAfter()
  return (apply: () => Promise<void>) => ui.confirm({ title: '삭제할까요?', desc: '목록에서 사라지고 되돌릴 수 없어요. 잠시 내리려면 ‘숨김’을 써 주세요.', ok: '삭제', onOk: () => after(apply(), '삭제했어요') })
}

// AHA-23: 관리자 화면도 사용자 화면과 같은 두 정렬(마감 임박순·최신 업로드순)을 써요
const JOB_SORTS: [JobSortMode, string][] = [['latest', '최신 업로드순'], ['deadline', '마감 임박순']]

/** 마감 임박순: 마감 안 된 것(마감일 빠른 순, 상시는 맨 뒤) → 마감된 것(최근 마감 순). 최신 업로드순: 등록 시각 최신 순 */
function sortJobsAdmin(list: Job[], sort: JobSortMode): Job[] {
  const byLatest = (a: Job, b: Job) => b.collectedAt.localeCompare(a.collectedAt)
  if (sort === 'latest') return [...list].sort(byLatest)
  const withDl = list.map((j) => ({ job: j, dl: deadlineOf(j.deadline, j.recruitClosed) }))
  const open = withDl.filter((x) => !x.dl.closed).sort((a, b) => a.dl.days - b.dl.days || byLatest(a.job, b.job))
  const closed = withDl.filter((x) => x.dl.closed).sort((a, b) => (b.job.deadline ?? '').localeCompare(a.job.deadline ?? ''))
  return [...open, ...closed].map((x) => x.job)
}

function JobsAdmin() {
  const { db, act } = useStore()
  const hide = useHide()
  const remove = useRemove()
  const [sort, setSort] = useState<JobSortMode>('latest')
  const all = sortJobsAdmin(db.jobs.filter((j) => !j.deletedAt), sort)
  const pg = usePaged(all, sort)
  const rows = pg.items
  const pub = usePublish('job', rows.map((j) => j.id))
  return (
    <>
      <Head title="채용공고 관리" desc="채용 플랫폼에서 모은 공고를 등록하고, 숨기거나 고쳐요." action={
        <div className="view-controls">
          <select className="select sel-sm" aria-label="정렬" value={sort} onChange={(e) => setSort(e.target.value === 'deadline' ? 'deadline' : 'latest')}>
            {JOB_SORTS.map(([v, label]) => <option key={v} value={v}>{label}</option>)}
          </select>
          <a className="btn btn-strong" href="/admin/jobs/new"><Icon name="plus" />새 공고</a>
        </div>
      } />
      <PublishBar pub={pub} />
      <div className="table-scroll sticky-head"><table className="data-table nowrap">
        <thead><tr><PublishHead pub={pub} /><th>회사</th><th>공고 제목</th><th>지역</th><th>마감</th><th>플랫폼</th><th>상태</th><PublishHeadStatus pub={pub} /><th>등록 시각</th><th /></tr></thead>
        <tbody>{rows.length === 0 && <tr><td colSpan={8 + pub.extraCols} className="empty-inline-cell"><p className="empty-inline">아직 등록한 채용공고가 없어요.</p></td></tr>}{rows.map((j) => {
          const closed = deadlineOf(j.deadline, j.recruitClosed).closed
          return (
            <tr key={j.id} className={`row-click${j.hidden ? ' hidden-row' : ''}`} onClick={rowToDetail(`/jobs/${j.id}`)}>
              <PublishCheck pub={pub} id={j.id} />
              <td>{j.company}</td><td className="t"><a href={`/jobs/${j.id}`}>{j.title}</a></td>
              <td>{jobRegionName(j)}</td>
              <td><Dday deadline={j.deadline} closed={j.recruitClosed} /></td>
              <td><span className="src-pill">{jobPlatformName(j.platform, j.platformEtc)}{j.links?.length ? ` +${j.links.length}` : ''}</span></td>
              <td><span className={`status${j.hidden || closed ? ' off' : ''}`}>{j.hidden ? '숨김' : closed ? '마감' : '게시 중'}</span></td>
              <PublishCell pub={pub} id={j.id} />
              <td className="muted">{short(j.collectedAt)}</td>
              <td style={{ whiteSpace: 'nowrap' }}>
                <PublishButton pub={pub} id={j.id} />
                <button className={`btn ${j.hidden ? 'btn-secondary' : 'btn-ghost'} btn-sm`} onClick={() => hide(j.hidden, () => act.setJobHidden(j.id, !j.hidden))}>{j.hidden ? '다시 보이기' : '숨김'}</button>
                <a className="btn btn-ghost btn-sm" href={`/admin/jobs/${j.id}/edit`}>수정</a>
                <button className="btn btn-danger btn-sm" onClick={() => remove(() => act.deleteJob(j.id))}>삭제</button>
              </td>
            </tr>
          )
        })}</tbody>
      </table></div>
      <Pager {...pg} shown={rows.length} />
      <p className="help" style={{ marginTop: 12 }}>‘숨김’은 수강생 화면에서만 내려가요. 내용이 틀리면 ‘수정’에서 원문 본문을 다시 붙여 넣어 주세요.</p>
    </>
  )
}

function NewsAdmin() {
  const { db, act } = useStore()
  const hide = useHide()
  const remove = useRemove()
  const all = db.news.filter((n) => !n.deletedAt).sort((a, b) => b.publishedAt.localeCompare(a.publishedAt))
  const pg = usePaged(all)
  const rows = pg.items
  const pub = usePublish('news', rows.map((n) => n.id))
  return (
    <>
      <Head title="소식 관리" desc="뉴스레터·블로그 글을 등록하고, 숨기거나 고쳐요. GeekNews·요즘IT는 자동으로 들어와요." action={<a className="btn btn-strong" href="/admin/news/new"><Icon name="plus" />새 소식</a>} />
      <PublishBar pub={pub} />
      <div className="table-scroll sticky-head"><table className="data-table nowrap">
        <thead><tr><PublishHead pub={pub} /><th>제목</th><th>뉴스레터·매체</th><th>분류</th><th>발행 시각</th><th>플랫폼</th><th>상태</th><PublishHeadStatus pub={pub} /><th /></tr></thead>
        <tbody>{rows.length === 0 && <tr><td colSpan={7 + pub.extraCols} className="empty-inline-cell"><p className="empty-inline">아직 등록한 소식이 없어요.</p></td></tr>}{rows.map((n) => (
          <tr key={n.id} className={`row-click${n.hidden ? ' hidden-row' : ''}`} onClick={rowToDetail(`/news/${n.id}`)}>
            <PublishCheck pub={pub} id={n.id} />
            <td className="t"><a href={`/news/${n.id}`}>{n.title}</a></td><td>{n.outlet}</td><td><NewsTag c={n.category} /></td>
            <td>{stampTime(n.publishedAt)}</td>
            <td><span className="src-pill">{newsPlatformName(n.platform, n.platformEtc)}</span>{lacksInsight(n) && <span className="src-pill no-insight">인사이트 없음</span>}</td>
            <td><span className={`status${n.hidden ? ' off' : ''}`}>{n.hidden ? '숨김' : '게시 중'}</span></td>
            <PublishCell pub={pub} id={n.id} />
            <td style={{ whiteSpace: 'nowrap' }}>
              <PublishButton pub={pub} id={n.id} />
              <button className={`btn ${n.hidden ? 'btn-secondary' : 'btn-ghost'} btn-sm`} onClick={() => hide(n.hidden, () => act.setNewsHidden(n.id, !n.hidden))}>{n.hidden ? '다시 보이기' : '숨김'}</button>
              {!isAutoNews(n.platform) && <>
                <a className="btn btn-ghost btn-sm" href={`/admin/news/${n.id}/edit`}>수정</a>
                <button className="btn btn-danger btn-sm" onClick={() => remove(() => act.deleteNews(n.id))}>삭제</button>
              </>}
            </td>
          </tr>
        ))}</tbody>
      </table></div>
      <Pager {...pg} shown={rows.length} />
      <p className="help" style={{ marginTop: 12 }}>GeekNews·요즘IT에서 자동으로 들어온 소식은 숨기기만 할 수 있어요. 나머지는 ‘수정’으로 고칠 수 있어요.</p>
    </>
  )
}

/** ADMIN-03: 남의 글 삭제는 게시판이 아니라 여기서 해요. 공지도 함께 보여요 */
function PostsAdmin() {
  const { db, me, act } = useStore()
  const ui = useUi()
  const [q, setQ] = useState('')
  const term = q.trim()
  const all = visiblePosts(db).filter((p) => p.title.includes(term))
  const pg = usePaged(all, term)
  const rows = pg.items
  const remove = (p: (typeof all)[number]) => ui.confirm({
    title: '글을 삭제할까요?', desc: '댓글도 함께 보이지 않게 돼요. 삭제한 글은 되돌릴 수 없어요.',
    onOk: () => {
      const by = p.authorId === me?.id ? 'author' : 'admin'
      const comments = db.comments.filter((c) => c.postId === p.id && !c.deletedAt).length
      act.deletePost(p.id, by).then(() => {
        track('post_delete', { post_id: p.id, post_category: p.category, deleted_by: by, comment_count: comments })
        ui.toast('삭제했어요')
      }, () => {})
    },
  })
  return (
    <>
      <Head title="게시글 관리" desc="게시판에 올라온 글을 제목으로 찾아 삭제해요." />
      <label className="search" style={{ display: 'block', marginBottom: 16 }}><span className="sr-only">제목 검색</span><Icon name="search" /><input className="input" placeholder="제목으로 찾기" value={q} onChange={(e) => setQ(e.target.value)} /></label>
      <div className="table-scroll sticky-head"><table className="data-table">
        <thead><tr><th>분류</th><th>제목</th><th>작성자</th><th>작성일</th><th /></tr></thead>
        <tbody>{rows.length === 0 && <tr><td colSpan={5} className="empty-inline-cell"><p className="empty-inline">{term ? '검색 결과가 없어요.' : '아직 올라온 글이 없어요.'}</p></td></tr>}{rows.map((p) => (
          <tr key={p.id}>
            <td><CatTag c={p.category} /></td>
            <td className="t"><a href={`/board/${p.id}`}>{p.title}</a></td>
            <td>{authorName(db, p)}</td>
            <td className="muted">{dateOnly(p.createdAt)}</td>
            <td style={{ whiteSpace: 'nowrap' }}><button className="btn btn-danger btn-sm" onClick={() => remove(p)}>삭제</button></td>
          </tr>
        ))}</tbody>
      </table></div>
      <Pager {...pg} shown={rows.length} />
    </>
  )
}

const PIN_LIMIT = 3

/** 관리자 모드 글쓰기 = 공지 등록. 공지는 게시판에 다른 글과 함께 보이고, 고정은 선택이에요. */
function NoticesAdmin() {
  const { db, act } = useStore()
  const ui = useUi()
  const rows = visiblePosts(db).filter((p) => p.category === 'notice')
  const pinnedCount = rows.filter((p) => p.pinned).length
  const after = useAfter()
  const pin = (id: string, on: boolean) => after(act.setPinned(id, on), on ? '게시판 맨 위에 고정했어요' : '고정을 풀었어요')
  const remove = (id: string) => ui.confirm({
    title: '공지를 삭제할까요?', desc: '댓글도 함께 보이지 않게 돼요. 삭제한 글은 되돌릴 수 없어요.',
    onOk: () => after(act.deletePost(id, 'admin'), '삭제했어요'),
  })
  return (
    <>
      <Head title="공지 등록·관리" desc="공지는 ‘관리자’ 이름으로 올라가고, 게시판에 다른 글과 함께 최신순으로 보여요." action={<a className="btn btn-strong" href="/board/new?as=admin"><Icon name="plus" />공지 등록</a>} />
      {pinnedCount > PIN_LIMIT && (
        <div className="fail-box" role="status">
          <h2><Icon name="alert" size="sm" />고정한 공지가 {pinnedCount}개예요</h2>
          <ul><li><span>게시판 맨 위가 공지로 가득 차지 않게 {PIN_LIMIT}개 이하로 두는 걸 권해요. 오래된 공지의 고정을 풀어 주세요.</span></li></ul>
        </div>
      )}
      {rows.length === 0 ? <p className="help empty-inline">아직 등록한 공지가 없어요. [공지 등록]으로 첫 공지를 올려 보세요.</p> : (
        <div className="table-scroll"><table className="data-table">
          <thead><tr><th>제목</th><th>작성일</th><th>고정</th><th /></tr></thead>
          <tbody>{rows.map((p) => (
            <tr key={p.id}>
              <td className="t"><a href={`/board/${p.id}`}>{p.title}</a></td>
              <td className="muted">{dateOnly(p.createdAt)}</td>
              <td>{p.pinned ? <span className="tag tag-notice"><Icon name="pushpin" size="sm" />고정 중</span> : <span className="muted">-</span>}</td>
              <td style={{ whiteSpace: 'nowrap' }}>
                <button className={`btn ${p.pinned ? 'btn-secondary' : 'btn-ghost'} btn-sm`} onClick={() => pin(p.id, !p.pinned)}>{p.pinned ? '고정 끄기' : '고정 켜기'}</button>
                <a className="btn btn-ghost btn-sm" href={`/board/${p.id}/edit`}>수정</a>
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

const TYPES: UserType[] = ['STUDENT', 'INSTRUCTOR', 'MANAGER']

function UsersAdmin({ focus }: { focus?: string }) {
  const { db, me, act } = useStore()
  const ui = useUi()
  const after = useAfter()
  const rows = db.users.filter((u) => u.consentedAt).sort((a, b) => b.joinedAt.localeCompare(a.joinedAt))
  // 첫 화면 새 가입자에서 넘어오면 그 줄로 이동해요(강조는 CSS tr.is-focus)
  const found = rows.some((u) => u.id === focus)
  useEffect(() => {
    if (!found) return
    const raf = requestAnimationFrame(() => document.getElementById(`user-${focus}`)?.scrollIntoView?.({ block: 'center' }))
    return () => cancelAnimationFrame(raf)
  }, [focus, found])
  const toggle = (id: string, name: string, active: boolean) => {
    if (!active) return after(act.updateUser(id, { status: 'active' }), `${name}님의 정지를 풀었어요`)
    ui.confirm({ title: `${name}님을 정지할까요?`, desc: '정지하면 바로 로그아웃되고 다시 로그인할 수 없어요. 쓴 글은 남아요.', ok: '정지', onOk: () => after(act.updateUser(id, { status: 'suspended' }), '정지했어요') })
  }
  // 관리자가 바꾼 구분은 승인된 것으로 봐요(승인 대기·거절이던 사람도 바로 승인돼요)
  const changeType = (id: string, name: string, type: UserType, profile: (typeof rows)[number]['profile']) => {
    const apply = () => after(act.updateUser(id, { type }), `${name}님의 회원 구분을 ${USER_TYPE_NAME[type]}(으)로 바꿨어요`)
    if (type === 'STUDENT' && profile && !hasStudentFields(profile)) {
      ui.confirm({ title: `${name}님을 수강생으로 바꿀까요?`, desc: '수강생 항목(참여 목적 등)이 없어서 프로필 미등록 상태가 돼요. 다음 접속 때 본인이 채우면 다시 등록돼요.', ok: '바꾸기', danger: false, onOk: apply })
    } else apply()
  }
  const changeRole = (id: string, name: string, admin: boolean) => ui.confirm({
    title: admin ? `${name}님의 관리자 역할을 해제할까요?` : `${name}님을 관리자로 지정할까요?`,
    desc: admin ? '관리자 화면과 공지 등록·모든 글 삭제 권한이 없어져요.' : '관리자 화면, 공지 등록, 모든 글·댓글 삭제 권한이 생겨요. 회원 구분은 그대로예요.',
    ok: admin ? '해제' : '지정', danger: admin,
    onOk: () => after(act.updateUser(id, { role: admin ? 'MEMBER' : 'ADMIN' }), admin ? '관리자 역할을 해제했어요' : '관리자로 지정했어요'),
  })
  return (
    <>
      <Head title="회원 관리" desc="회원 구분과 관리자 역할을 바꾸고, 정지할 수 있어요. 정지하면 바로 로그아웃되고 다시 로그인할 수 없어요. 쓴 글은 남아요." />
      <div className="table-scroll"><table className="data-table">
        <thead><tr><th>이름</th><th>회원 구분</th><th>역할</th><th>가입일</th><th>프로필</th><th>상태</th><th /></tr></thead>
        <tbody>{rows.length === 0 && <tr><td colSpan={7} className="empty-inline-cell"><p className="empty-inline">아직 가입한 회원이 없어요.</p></td></tr>}{rows.map((u) => {
          const active = u.status === 'active'
          const self = u.id === me?.id
          const name = displayName(u)
          return (
            <tr key={u.id} id={`user-${u.id}`} className={[active ? '' : 'hidden-row', u.id === focus ? 'is-focus' : ''].join(' ').trim()}>
              <td className="t"><span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}><Avatar user={u} size="xs" />{name}</span></td>
              <td>{u.type
                ? <select className="select sel-sm" aria-label={`${name} 회원 구분`} value={u.type} disabled={!u.profile} onChange={(e) => changeType(u.id, name, e.target.value as UserType, u.profile)}>
                    {TYPES.map((t) => <option key={t} value={t}>{USER_TYPE_NAME[t]}</option>)}
                  </select>
                : <span className="muted">-</span>}</td>
              <td>{u.isAdmin ? <span className="tag tag-outline">관리자</span> : <span className="muted">일반</span>}</td>
              <td className="muted">{dateOnly(u.joinedAt)}</td>
              <td>{u.profile ? '등록' : <span className="muted">미등록</span>}</td>
              <td><span className={`status${active && u.approval !== 'rejected' ? '' : ' stop'}`}>{memberStatusName(u)}</span></td>
              <td style={{ whiteSpace: 'nowrap' }}>
                {!self && <button className="btn btn-ghost btn-sm" onClick={() => changeRole(u.id, name, u.isAdmin)}>{u.isAdmin ? '관리자 해제' : '관리자 지정'}</button>}
                {!self && !u.isAdmin && <button className={`btn ${active ? 'btn-danger' : 'btn-secondary'} btn-sm`} onClick={() => toggle(u.id, name, active)}>{active ? '정지' : '정지 풀기'}</button>}
                {!self && !u.isAdmin && <button className="btn btn-danger btn-sm" onClick={() => ui.confirm({ title: `${name}님을 탈퇴 처리할까요?`, desc: '프로필·로그인 정보·스크랩·좋아요가 지워져요. 쓴 글과 댓글은 ‘탈퇴한 회원’으로 남아요. 되돌릴 수 없어요.', ok: '탈퇴', onOk: () => after(act.deleteUser(u.id), '탈퇴 처리했어요') })}>탈퇴</button>}
              </td>
            </tr>
          )
        })}</tbody>
      </table></div>
      <p className="help" style={{ marginTop: 12 }}>관리자는 정지할 수 없어요. 먼저 관리자 역할을 해제해 주세요. 회원 구분은 프로필을 등록한 회원만 바꿀 수 있어요.</p>
    </>
  )
}

/** 가입 승인(2.6절 변경 상자 9번): 강사·매니저로 신청한 사람을 [승인] · [수강생으로 바꿔 승인] · [거절]해요. 알림센터에는 넣지 않아요 */
function ApprovalsAdmin() {
  const { db, act } = useStore()
  const ui = useUi()
  const after = useAfter()
  const rows = pendingUsers(db)
  /** who는 "김하늘님"처럼 토스트·확인 창에 들어가는 말 */
  const decide = (id: string, who: string, decision: ApprovalDecision) => {
    const u = rows.find((r) => r.id === id)
    // 처리가 서버에서 끝난 뒤에만. 누구인지는 보내지 않고 결과와 신청한 구분만 보내요(ANALYTICS 4.1 approval_resolved)
    const sent = (work: Promise<unknown>, result: string) => work.then(() => track('approval_resolved', { result, requested_type: (u?.requestedType ?? u?.type ?? '').toLowerCase() }), () => {})
    const done = { approve: `${who}을 승인했어요`, student: `${who}을 수강생으로 바꿔 승인했어요`, reject: `${who}의 신청을 거절했어요` }[decision]
    if (decision !== 'reject') {
      const work = act.decideApproval(id, decision)
      sent(work, decision === 'student' ? 'approve_as_student' : 'approve')
      return after(work, done)
    }
    ui.confirm({ title: `${who}의 신청을 거절할까요?`, desc: '거절하면 본인이 회원 구분을 다시 골라요. 수강생을 고르면 바로 가입돼요.', ok: '거절', onOk: () => { const work = act.decideApproval(id, 'reject'); sent(work, 'reject'); after(work, done) } })
  }
  return (
    <>
      <Head title="가입 승인" desc="강사·매니저로 신청한 사람이에요. 승인하면 글쓰기·댓글·수강생·채용이 열려요. 수강생이라면 [수강생으로 바꿔 승인]을 눌러 주세요." />
      {rows.length === 0 ? (
        <Empty icon="idcard" title="승인을 기다리는 사람이 없어요" desc="강사·매니저로 가입 신청이 오면 여기에 보여요." />
      ) : (
        <ul className="approval-list">{rows.map((u) => {
          const name = memberName(u)
          const who = name ? `${name}님` : '프로필 등록 전 회원'
          const status = u.profile?.status.trim()
          const t = u.requestedType ?? typeOf(u)
          return (
            <li key={u.id} className="card">
              <Avatar user={u} size="sm" />
              <div className="who">
                <b style={name ? undefined : { color: 'var(--color-text-muted)' }}>{displayName(u)}</b>
                <span><span className={`tag ${USER_TYPE_TAG[t]}`}>{USER_TYPE_NAME[t]}</span>{u.requestedAt ? `신청 ${short(u.requestedAt)}` : ''}</span>
                {status && <span>{status}</span>}
              </div>
              <div className="acts">
                <button className="btn btn-primary btn-sm" onClick={() => decide(u.id, who, 'approve')}>승인</button>
                <button className="btn btn-secondary btn-sm" onClick={() => decide(u.id, who, 'student')}>수강생으로 바꿔 승인</button>
                <button className="btn btn-ghost btn-sm" onClick={() => decide(u.id, who, 'reject')}>거절</button>
              </div>
            </li>
          )
        })}</ul>
      )}
    </>
  )
}

export default function Admin({ path, id, focus }: { path: string; id?: string; focus?: string }) {
  let body: ReactNode
  if (path === '/admin') body = <Collect />
  else if (path === '/admin/jobs') body = <JobsAdmin />
  else if (path === '/admin/jobs/new' || (id && path.startsWith('/admin/jobs/'))) body = <JobForm key={path} id={id} />
  else if (path === '/admin/posts') body = <PostsAdmin />
  else if (path === '/admin/notices') body = <NoticesAdmin />
  else if (path === '/admin/approvals') body = <ApprovalsAdmin />
  else if (path === '/admin/news') body = <NewsAdmin />
  else if (path === '/admin/news/new' || (id && path.startsWith('/admin/news/'))) body = <NewsForm key={path} id={id} />
  else body = <UsersAdmin focus={focus} />
  return <AdminShell path={path}>{body}</AdminShell>
}
