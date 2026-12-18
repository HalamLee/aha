import { track } from '../lib/analytics'
import { useTrackOnce } from '../lib/useTrackOnce'
import { Dday, Empty, NewsTag, PendingLock } from '../components/bits'
import { GoogleG, Icon } from '../components/Icon'
import { pageWindow } from '../lib/paging'
import DomainFilter from '../components/DomainFilter'
import { useUi } from '../components/Ui'
import { useGuard } from '../components/useGuard'
import { careerName, DOMAINS, jobRoleName, type Job } from '../mock'
import { newsDate, stampTime, withinHours } from '../lib/time'
import { replace, useRoute, type Route } from '../lib/router'
import { useStore } from '../store/AppStore'
import { isScrapped, jobList, newsList } from '../store/selectors'

// SCR-JOB-01 채용 (JOB-01, P1: JOB-02 필터 · MY-03 스크랩) · SCR-NEWS-01 소식 (NEWS-01, P1: 분류 탭)

// 채용은 서비스 기획·PM·PO 공고만 모아서 직무 필터는 두지 않고 도메인 필터만 둬요 (2026-12-19 사용자 결정)
// 필터 칩에서는 '기타(직접 입력)'를 '기타'로 짧게 보여요
const DOMAIN_CHIPS = DOMAINS.map(([c, n]) => [c, c === 'etc' ? '기타' : c === 'finance' ? '금융' : n] as [string, string])
const lastUpdate = (iso?: string) => {
  if (!iso) return '-'
  const t = stampTime(iso) // 26.12.18 07:03
  return `${t.slice(0, 2)}. ${t.slice(3, 5)}. ${t.slice(6, 8)}. ${t.slice(9)}`
}

function JobCard({ job }: { job: Job }) {
  const { db, me, act } = useStore()
  const ui = useUi()
  const guard = useGuard()
  const closed = job.recruitClosed || (job.deadline ? new Date(`${job.deadline}T23:59:59+09:00`).getTime() < Date.now() : false)
  const on = isScrapped(db, me?.id, 'job', job.id)
  const scrap = () => {
    if (!guard('profile', undefined, '스크랩은 SeSAC 핀테크 기획자 과정 수강생만 쓸 수 있어요.', 'scrap', 'job')) return
    const next = !on
    act.setScrap('job', job.id, next).then(() => track(next ? 'scrap_add' : 'scrap_remove', { target_type: 'job', target_id: job.id, source: 'job_list' }), () => {})
    if (on) ui.toast('스크랩을 해제했어요')
    else ui.toast('스크랩했어요. 마이페이지에서 볼 수 있어요', { href: '/me', label: '보기' })
  }
  return (
    <article className={`info-card job${closed ? ' closed' : ''}`}>
      <span className="ic-logo" aria-hidden="true">{job.company[0]}</span>
      <div className="ic-body">
        <p className="ic-co">{job.company}</p>
        <h3 className="ic-title">{!closed && withinHours(job.collectedAt, 24) && <span className="new-badge">NEW</span>}<a href={`#/jobs/${job.id}`}>{job.title}</a></h3>
        <div className="ic-tags">
          <span className="tag tag-job">{jobRoleName(job.role)}</span>
          <span className="tag tag-outline">{careerName(job.career)}</span>
          {job.location && <span className="ic-loc"><Icon name="pin" size="sm" />{job.location}</span>}
        </div>
      </div>
      <div className="ic-side">
        <Dday deadline={job.deadline} closed={job.recruitClosed} />
        <div className="ic-actions">
          {!closed && <button className="icon-btn" aria-label={on ? '스크랩 해제' : '스크랩'} aria-pressed={on} onClick={scrap}><Icon name="bookmark" /></button>}
        </div>
      </div>
    </article>
  )
}

export function JobsLocked({ next = '/jobs', trigger = 'job_list' }: { next?: string; trigger?: 'job_list' | 'job_detail' }) {
  useTrackOnce('jobs-lock', () => track('gate_view', { gate_type: 'login', trigger })) // 잠금 화면이 뜰 때
  return (
    <div className="locked">
      <div className="sk-grid" aria-hidden="true">{Array.from({ length: 6 }, (_, i) => <div key={i} className="sk"><span className="c" /><i /><i /><i /></div>)}</div>
      <div className="lock-card"><div className="dialog">
        {/* 로그인 창(Ui.tsx)과 같은 모양: 사람 아이콘 + "로그인이 필요해요" + 구글 버튼 */}
        <span className="dlg-mark"><Icon name="user" size="lg" /></span>
        <h2>로그인이 필요해요</h2>
        <div className="dlg-actions"><a className="google-button" href={`#/login?next=${encodeURIComponent(next)}`} onClick={() => { track('gate_cta_click', { gate_type: 'login', trigger }); track('login_click', { entry_point: 'gate' }) }}><GoogleG />Google로 계속하기</a></div>
      </div></div>
    </div>
  )
}

const PAGE = 10

export function Jobs() {
  const { db, state } = useStore()
  // 고른 도메인과 쪽 번호는 주소에 남겨요(/jobs?domain=fintech,finance&page=2). 뒤로 가기로 보던 쪽에 돌아와요
  const { query } = useRoute()
  const domains = (query.get('domain') ?? '').split(',').filter((d) => DOMAIN_CHIPS.some(([c]) => c === d))
  const { open, closed } = jobList(db)
  const pick = (x: { job: Job }) => !domains.length || domains.includes(x.job.domain)
  const counts: Record<string, number> = {}
  for (const { job } of [...open, ...closed]) counts[job.domain] = (counts[job.domain] ?? 0) + 1
  const openF = open.filter(pick)
  const closedF = closed.filter(pick)
  // 진행 중(마감 임박순) 다음에 마감된 공고가 이어지고, 10개씩 쪽으로 나눠요
  const all = [...openF, ...closedF]
  const pages = Math.max(1, Math.ceil(all.length / PAGE))
  const cur = Math.min(Math.max(1, Number(query.get('page')) || 1), pages)
  const start = (cur - 1) * PAGE
  const pageOpen = openF.slice(start, start + PAGE)
  const pageClosed = closedF.slice(Math.max(0, start - openF.length), Math.max(0, start + PAGE - openF.length))
  const to = (p: number, d = domains) => {
    const q = [d.length ? `domain=${d.join(',')}` : '', p > 1 ? `page=${p}` : ''].filter(Boolean).join('&')
    return `/jobs${q ? `?${q}` : ''}`
  }
  const setDomains = (d: string[]) => replace(to(1, d)) // 필터를 바꾸면 1쪽으로. 뒤로 가기 기록은 늘리지 않아요

  return (
    <div className="container page">
      <div className="page-head"><div><h1>채용</h1></div></div>
      {state === 'guest' ? <JobsLocked /> : state === 'pending' ? <PendingLock trigger="job_list" /> : open.length + closed.length === 0 ? (
        <Empty icon="briefcase" title="곧 공고를 모아 올게요" desc="매일 아침 7시와 11시에 새 공고를 확인해요. 좋은 공고를 보셨다면 게시판 ‘정보’에 나눠 주세요."
          action={<a className="btn btn-secondary" href="#/board?category=info">게시판 정보 글 보기</a>} />
      ) : (
        <>
          <DomainFilter options={DOMAIN_CHIPS} counts={counts} value={domains} onChange={setDomains} />
          {all.length === 0 && <div className="filter-empty"><p className="help">고른 조건에 맞는 공고가 없어요.</p><button className="btn btn-secondary btn-sm" onClick={() => setDomains([])}>필터 지우기</button></div>}
          {pageOpen.length > 0 && <div className="info-list two">{pageOpen.map(({ job }) => <JobCard key={job.id} job={job} />)}</div>}
          {pageClosed.length > 0 && (
            <>
              <p className="closed-head">마감된 공고</p>
              <div className="info-list two">{pageClosed.map(({ job }) => <JobCard key={job.id} job={job} />)}</div>
            </>
          )}
          {pages > 1 && (
            <nav className="pager" aria-label="페이지">
              {cur > 1 && <a href={`#${to(cur - 1)}`} aria-label="이전"><Icon name="chevron-left" size="sm" /></a>}
              {pageWindow(cur, pages).map((p) => <a key={p} href={`#${to(p)}`} aria-current={cur === p ? 'page' : undefined}>{p}</a>)}
              {cur < pages && <a href={`#${to(cur + 1)}`} aria-label="다음"><Icon name="chevron-right" size="sm" /></a>}
            </nav>
          )}
          <div className="list-foot"><span>마감 뒤 30일이 지나면 목록에서 빠져요.</span>{db.lastCollectAt && <span>마지막 갱신 {lastUpdate(db.lastCollectAt)}</span>}</div>
        </>
      )}
    </div>
  )
}

const NEWS_TABS: [string | null, string][] = [[null, '전체'], ['fintech', '핀테크'], ['pm', 'PM'], ['dev', '개발']]

// 소식 카드의 스크랩 버튼(공고 카드와 같은 모양). 비로그인은 누르면 로그인 창이 떠요
function NewsScrap({ id }: { id: string }) {
  const { db, me, act } = useStore()
  const ui = useUi()
  const guard = useGuard()
  const on = isScrapped(db, me?.id, 'news', id)
  const click = () => {
    if (!guard('profile', undefined, '스크랩은 SeSAC 핀테크 기획자 과정 수강생만 쓸 수 있어요.', 'scrap', 'news')) return
    const next = !on
    act.setScrap('news', id, next).then(() => track(next ? 'scrap_add' : 'scrap_remove', { target_type: 'news', target_id: id, source: 'news_list' }), () => {})
    if (on) ui.toast('스크랩을 해제했어요')
    else ui.toast('스크랩했어요. 마이페이지에서 볼 수 있어요', { href: '/me/scraps/news', label: '보기' })
  }
  return <button className="icon-btn" aria-label={on ? '스크랩 해제' : '스크랩'} aria-pressed={on} onClick={click}><Icon name="bookmark" /></button>
}

export function News({ route }: { route: Route }) {
  const { db } = useStore()
  const raw = route.query.get('category')
  const cat = NEWS_TABS.some(([c]) => c === raw) ? raw : null
  const list = newsList(db, cat)
  const pages = Math.max(1, Math.ceil(list.length / PAGE))
  const page = Math.min(Math.max(1, Number(route.query.get('page')) || 1), pages)
  const href = (p: number) => `#/news?${new URLSearchParams({ ...(cat ? { category: cat } : {}), ...(p > 1 ? { page: String(p) } : {}) })}`
  const shown = list.slice((page - 1) * PAGE, page * PAGE)

  return (
    <div className="container page">
      <div className="page-head"><div><h1>소식</h1></div></div>
      <nav className="tabs" aria-label="분류" style={{ marginBottom: 20 }}>
        {NEWS_TABS.map(([c, n]) => <a key={n} href={c ? `#/news?category=${c}` : '#/news'} aria-current={cat === c ? 'page' : undefined}>{n}</a>)}
      </nav>
      {list.length === 0 ? <Empty icon="news" title="곧 소식을 모아 올게요" desc="좋은 글을 발견하면 게시판 ‘정보’에 먼저 나눠 주세요." /> : (
        <>
          <div className="info-list two">
            {shown.map((n) => (
              <article key={n.id} className="info-card news">
                <div className="ic-body">
                  <p className="ic-co"><NewsTag c={n.category} /><span>{n.outlet}</span><span className="dot">·</span><time dateTime={n.publishedAt}>{newsDate(n.publishedAt)}</time></p>
                  <h3 className="ic-title clamp2">{withinHours(n.collectedAt, 24) && <span className="new-badge">NEW</span>}<a href={`#/news/${n.id}`}>{n.title}</a></h3>
                  {n.summary && <p className="ic-sub">{n.summary}</p>}
                </div>
                <div className="ic-side"><div className="ic-actions"><NewsScrap id={n.id} /></div></div>
              </article>
            ))}
          </div>
          {pages > 1 && (
            <nav className="pager" aria-label="페이지">
              {page > 1 && <a href={href(page - 1)} aria-label="이전"><Icon name="chevron-left" size="sm" /></a>}
              {pageWindow(page, pages).map((p) => <a key={p} href={href(p)} aria-current={page === p ? 'page' : undefined}>{p}</a>)}
              {page < pages && <a href={href(page + 1)} aria-label="다음"><Icon name="chevron-right" size="sm" /></a>}
            </nav>
          )}
        </>
      )}
    </div>
  )
}
