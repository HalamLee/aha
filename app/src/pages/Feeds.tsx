import { useState } from 'react'
import { track } from '../lib/analytics'
import { useTrackOnce } from '../lib/useTrackOnce'
import { Dday, DomainTag, Empty, NewsTag } from '../components/bits'
import { GoogleG, Icon } from '../components/Icon'
import { pageWindow } from '../lib/paging'
import CompanyLogo from '../components/CompanyLogo'
import JobFilters from '../components/JobFilters'
import SearchBox from '../components/SearchBox'
import { useUi } from '../components/Ui'
import { useGuard } from '../components/useGuard'
import { careerName, DOMAINS, jobDomainName, jobRoleName, type Job } from '../mock'
import { newsDate, stampTime, withinHours } from '../lib/time'
import { replace, replaceQuery, useRoute, type Route } from '../lib/router'
import { useStore } from '../store/AppStore'
import { isScrapped, jobList, newsList } from '../store/selectors'

// SCR-JOB-01 채용 (JOB-01, P1: JOB-02 필터 · MY-03 스크랩) · SCR-NEWS-01 소식 (NEWS-01, P1: 분류 탭)

// 채용은 서비스 기획·PM·PO 공고만 모아서 직무 필터는 두지 않고 도메인·경력 필터를 둬요 (2026-12-20 사용자 결정)
// 필터 칩에서는 '기타(직접 입력)'를 '기타'로 짧게 보여요
const DOMAIN_CHIPS = DOMAINS.map(([c]) => [c, jobDomainName(c)] as [string, string])
const CAREER_CHIPS: [string, string][] = [['intern', '인턴'], ['new', '신입'], ['exp', '경력'], ['any', '경력무관']]
/** 공고의 경력 코드 → 필터 값. 1~3년·3년↑·상세확인은 '경력'으로 묶어요 */
const careerGroup = (career: string) => (['y1_3', 'y3_plus', 'check'].includes(career) ? 'exp' : career)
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
      <CompanyLogo company={job.company} logoUrl={job.logoUrl} />
      <div className="ic-body">
        <p className="ic-co">{job.company}</p>
        <h3 className="ic-title">{!closed && withinHours(job.collectedAt, 24) && <span className="new-badge">NEW</span>}<a href={`#/jobs/${job.id}`}>{job.title}</a></h3>
        <div className="ic-tags">
          <span className="tag tag-job">{jobRoleName(job.role)}</span>
          <span className="tag tag-outline">{careerName(job.career)}</span>
          <DomainTag domain={job.domain} />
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
  const { db } = useStore()
  // 고른 필터·검색어·쪽 번호는 주소에 남겨요(/jobs?domain=fintech&career=new,exp&q=토스&page=2). 뒤로 가기로 보던 목록에 돌아와요
  const { query } = useRoute()
  const picked = (key: string, chips: [string, string][]) => (query.get(key) ?? '').split(',').filter((v) => chips.some(([c]) => c === v))
  const domains = picked('domain', DOMAIN_CHIPS)
  const careers = picked('career', CAREER_CHIPS)
  const q = query.get('q') ?? ''
  // 입력 칸은 자기 값을 따로 가져야 한글 조합이 끊기지 않아요. 주소가 바뀌면(뒤로 가기 등) 맞춰요
  const [text, setText] = useState(q)
  const [seen, setSeen] = useState(q)
  if (q !== seen) { setSeen(q); setText(q) }
  const term = text.trim().length >= 2 ? text.trim().toLowerCase() : '' // 게시판 검색과 같이 두 글자부터

  const { open, closed } = jobList(db)
  const pick = ({ job }: { job: Job }) =>
    (!domains.length || domains.includes(job.domain)) && (!careers.length || careers.includes(careerGroup(job.career))) &&
    (!term || job.company.toLowerCase().includes(term) || job.title.toLowerCase().includes(term))
  const domainCounts: Record<string, number> = {}
  const careerCounts: Record<string, number> = {}
  for (const { job } of [...open, ...closed]) {
    domainCounts[job.domain] = (domainCounts[job.domain] ?? 0) + 1
    careerCounts[careerGroup(job.career)] = (careerCounts[careerGroup(job.career)] ?? 0) + 1
  }
  const openF = open.filter(pick)
  const closedF = closed.filter(pick)
  // 진행 중(마감 임박순) 다음에 마감된 공고가 이어지고, 10개씩 쪽으로 나눠요
  const all = [...openF, ...closedF]
  const pages = Math.max(1, Math.ceil(all.length / PAGE))
  const cur = Math.min(Math.max(1, Number(query.get('page')) || 1), pages)
  const start = (cur - 1) * PAGE
  const pageOpen = openF.slice(start, start + PAGE)
  const pageClosed = closedF.slice(Math.max(0, start - openF.length), Math.max(0, start + PAGE - openF.length))
  const to = (p: number, next: { domain?: string[]; career?: string[]; q?: string } = {}) => {
    const v = { domain: domains, career: careers, q: text, ...next }
    const qs = [
      v.domain.length ? `domain=${v.domain.join(',')}` : '', v.career.length ? `career=${v.career.join(',')}` : '',
      v.q.trim() ? `q=${encodeURIComponent(v.q)}` : '', p > 1 ? `page=${p}` : '',
    ].filter(Boolean).join('&')
    return `/jobs${qs ? `?${qs}` : ''}`
  }
  // 필터·검색을 바꾸면 1쪽으로. 뒤로 가기 기록은 늘리지 않아요
  const search = (v: string) => { setText(v); replaceQuery(to(1, { q: v })) }
  const clearFilters = () => replace(to(1, { domain: [], career: [] }))
  const filtered = domains.length + careers.length > 0
  const clearButton = <button className="btn btn-secondary btn-sm" onClick={clearFilters}>필터 지우기</button>

  return (
    <div className="container page">
      <div className="page-head"><div><h1>채용공고</h1></div></div>
      {open.length + closed.length === 0 ? (
        <Empty icon="briefcase" title="곧 공고를 모아 올게요" desc="매일 아침 7시와 11시에 새 공고를 확인해요. 좋은 공고를 보셨다면 게시판 ‘정보’에 나눠 주세요."
          action={<a className="btn btn-secondary" href="#/board?category=info">게시판 정보 글 보기</a>} />
      ) : (
        <>
          <SearchBox label="회사명·공고 제목 검색" placeholder="회사명·공고 제목으로 찾기" value={text} onChange={search} />
          <JobFilters
            groups={[
              { key: 'domain', label: '도메인', options: DOMAIN_CHIPS, counts: domainCounts, value: domains },
              { key: 'career', label: '경력', options: CAREER_CHIPS, counts: careerCounts, value: careers },
            ]}
            onChange={(key, value) => replace(to(1, { [key]: value }))}
            onClear={clearFilters}
          />
          {all.length === 0 && (term
            ? <Empty icon="search" title="검색 결과가 없어요" desc={filtered ? '검색어나 필터를 바꿔 보세요.' : '다른 낱말로 찾아보세요.'}
              action={<div className="empty-actions"><button className="btn btn-secondary btn-sm" onClick={() => search('')}>검색 지우기</button>{filtered && clearButton}</div>} />
            : <div className="filter-empty"><p className="help">고른 조건에 맞는 공고가 없어요.</p>{clearButton}</div>)}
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
