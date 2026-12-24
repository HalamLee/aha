import { useState, type MouseEvent } from 'react'
import { track } from '../lib/analytics'
import { useTrackOnce } from '../lib/useTrackOnce'
import { useSearchTrack } from '../lib/useEngagement'
import { Dday, DomainTag, Empty, NewsTag } from '../components/bits'
import { GoogleG, Icon } from '../components/Icon'
import { pageWindow } from '../lib/paging'
import { useListView, ViewControls } from '../components/ListView'
import JobFilters from '../components/JobFilters'
import { Tooltip } from '../components/Tooltip'
import SearchBox from '../components/SearchBox'
import { useUi } from '../components/Ui'
import { useGuard } from '../components/useGuard'
import { careerName, employmentTag, DOMAINS, JOB_REGIONS, jobDomainName, jobRegion, jobRoleName, type Job, type News as NewsItem } from '../mock'
import { newsDate, stampTime, withinHours } from '../lib/time'
import { navigate, replace, replaceQuery, useRoute, type Route } from '../lib/router'
import { useStore } from '../store/AppStore'
import { isScrapped, jobList, newsList, newsOutlets, type JobSortMode } from '../store/selectors'

// SCR-JOB-01 채용 (JOB-01, P1: JOB-02 필터 · MY-03 스크랩) · SCR-NEWS-01 소식 (NEWS-01, P1: 분류 탭)

// 채용은 서비스 기획·PM·PO 공고만 모아서 직무 필터는 두지 않고 도메인·경력·지역 필터를 둬요 (2026-12-20·23 사용자 결정)
// 필터 칩에서는 '기타(직접 입력)'를 '기타'로 짧게 보여요
const DOMAIN_CHIPS = DOMAINS.map(([c]) => [c, jobDomainName(c)] as [string, string])
const CAREER_CHIPS: [string, string][] = [['intern', '인턴'], ['new', '신입'], ['exp', '경력'], ['any', '경력무관']]
/** 공고의 경력 값 → 걸리는 필터 값. 연차(6년↑)·상세확인은 '경력', 신입~N년은 '신입'에도 걸려요. 값이 없으면 어느 칩에도 걸리지 않아요 */
const careerGroups = (career: string) => (!career ? [] : ['intern', 'new', 'any'].includes(career) ? [career] : career.startsWith('신입~') ? ['new', 'exp'] : ['exp'])
const hasCareer = (picked: string[], career: string) => !picked.length || careerGroups(career).some((g) => picked.includes(g))
const lastUpdate = (iso?: string) => {
  if (!iso) return '-'
  const t = stampTime(iso) // 26.12.18 07:03
  return `${t.slice(0, 2)}. ${t.slice(3, 5)}. ${t.slice(6, 8)}. ${t.slice(9)}`
}

const isClosed = (job: Job) => !!job.recruitClosed || (job.deadline ? new Date(`${job.deadline}T23:59:59+09:00`).getTime() < Date.now() : false)
const isNew = (job: Job) => !isClosed(job) && withinHours(job.collectedAt, 24)

function JobScrap({ job }: { job: Job }) {
  const { db, me, act } = useStore()
  const ui = useUi()
  const guard = useGuard()
  const on = isScrapped(db, me?.id, 'job', job.id)
  const scrap = () => {
    if (!guard('profile', undefined, '스크랩은 SeSAC 핀테크 기획자 과정 수강생만 쓸 수 있어요.', 'scrap', 'job')) return
    const next = !on
    act.setScrap('job', job.id, next).then(() => track(next ? 'scrap_add' : 'scrap_remove', { target_type: 'job', target_id: job.id, source: 'job_list' }), () => {})
    if (on) ui.toast('스크랩을 해제했어요')
    else ui.toast('스크랩했어요. 마이페이지에서 볼 수 있어요', { href: '/me', label: '보기' })
  }
  return <button className="icon-btn" aria-label={on ? '스크랩 해제' : '스크랩'} aria-pressed={on} onClick={scrap}><Icon name="bookmark" /></button>
}

/** 표의 행을 누르면 상세로. 행 안의 링크·버튼은 자기 동작만 해요 */
const openRow = (to: string) => (e: MouseEvent<HTMLTableRowElement>) => { if (!(e.target as Element).closest('a, button')) navigate(to) }

function EmploymentTag({ job }: { job: Job }) {
  const tag = employmentTag(job.employment)
  return tag ? <span className="tag tag-outline">{tag}</span> : null
}

function JobTable({ list }: { list: Job[] }) {
  const row = (job: Job) => (
    <tr key={job.id} className={isClosed(job) ? 'closed' : undefined} onClick={openRow(`/jobs/${job.id}`)}>
      <td>{job.company}</td>
      <td className="t">{isNew(job) && <span className="new-badge">NEW</span>}<a href={`/jobs/${job.id}`}>{job.title}</a> <EmploymentTag job={job} /></td>
      <td className="nw">{jobRoleName(job.role)}</td>
      <td className="nw">{careerName(job.career)}</td>
      <td className="nw">{job.domain && job.domain !== 'etc' ? <DomainTag domain={job.domain} /> : '-'}</td>
      <td>{job.location || '-'}</td>
      <td className="nw"><Dday deadline={job.deadline} closed={job.recruitClosed} /></td>
      <td>{!isClosed(job) && <JobScrap job={job} />}</td>
    </tr>
  )
  return (
    <div className="table-scroll"><table className="data-table list-table">
      <thead><tr>{['회사', '공고 제목', '직무', '경력', '도메인', '근무지', '마감', '스크랩'].map((t) => <th key={t} scope="col">{t}</th>)}</tr></thead>
      <tbody>
        {list.map(row)}
      </tbody>
    </table></div>
  )
}

function JobCard({ job }: { job: Job }) {
  const closed = isClosed(job)
  return (
    <article className={`info-card job${closed ? ' closed' : ''}`}>
      <div className="ic-body">
        <p className="ic-co">{job.company}</p>
        <h3 className="ic-title">{isNew(job) && <span className="new-badge">NEW</span>}<a href={`/jobs/${job.id}`}>{job.title}</a></h3>
        <div className="ic-tags">
          <span className="tag tag-job">{jobRoleName(job.role)}</span>
          <span className="tag tag-outline">{careerName(job.career)}</span>
          <EmploymentTag job={job} />
          <DomainTag domain={job.domain} />
          {job.location && <span className="ic-loc"><Icon name="pin" size="sm" />{job.location}</span>}
        </div>
      </div>
      <div className="ic-side">
        <Dday deadline={job.deadline} closed={job.recruitClosed} />
        <div className="ic-actions">
          {!closed && <JobScrap job={job} />}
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
        <div className="dlg-actions"><a className="google-button" href={`/login?next=${encodeURIComponent(next)}`} onClick={() => { track('gate_cta_click', { gate_type: 'login', trigger }); track('login_click', { entry_point: 'gate' }) }}><GoogleG />Google로 계속하기</a></div>
      </div></div>
    </div>
  )
}

const PAGE = 10

const REGION_NOTICE = '현재 서울 전 지역과 경기 일부 지역(판교)의 채용공고를 수집하고 있어요. 더 필요한 지역이 있다면 건의 게시글로 남겨 주세요.'

// 채용공고 목록 탭(주소의 tab). 앞의 두 탭은 진행 중인 공고만, 마감된 공고는 마감 탭에만 있어요
type JobTab = 'deadline' | 'always' | 'closed'
const JOB_TABS: [JobTab, string, string][] = [
  ['deadline', '마감일 있는 공고', '마감일 있는 공고가 아직 없어요'],
  ['always', '상시 채용', '상시 채용공고가 아직 없어요'],
  ['closed', '마감된 공고', '마감된 공고가 아직 없어요'],
]

// AHA-23: 채용공고 정렬(마감 임박순이 기본, 주소의 sort에 남겨요)
const JOB_SORTS: [JobSortMode, string][] = [['deadline', '마감 임박순'], ['latest', '최신 업로드순']]

export function Jobs() {
  const { db } = useStore()
  const view = useListView('jobs')
  // 탭·필터·검색어·쪽 번호는 주소에 남겨요(/jobs?tab=always&domain=fintech&career=new,exp&region=seoul&q=토스&page=2). 뒤로 가기로 보던 목록에 돌아와요
  const { query } = useRoute()
  const picked = (key: string, chips: [string, string][]) => (query.get(key) ?? '').split(',').filter((v) => chips.some(([c]) => c === v))
  const domains = picked('domain', DOMAIN_CHIPS)
  const careers = picked('career', CAREER_CHIPS)
  const regions = picked('region', JOB_REGIONS)
  const q = query.get('q') ?? ''
  // 입력 칸은 자기 값을 따로 가져야 한글 조합이 끊기지 않아요. 주소가 바뀌면(뒤로 가기 등) 맞춰요
  const [text, setText] = useState(q)
  const [seen, setSeen] = useState(q)
  if (q !== seen) { setSeen(q); setText(q) }
  const term = text.trim().length >= 2 ? text.trim().toLowerCase() : '' // 게시판 검색과 같이 두 글자부터
  const sort: JobSortMode = query.get('sort') === 'latest' ? 'latest' : 'deadline'

  const { open, closed } = jobList(db, sort)
  const filters = { domain: domains, career: careers, region: regions }
  const pickWith = (f: typeof filters) => ({ job }: { job: Job }) =>
    (!f.domain.length || f.domain.includes(job.domain)) && hasCareer(f.career, job.career) &&
    (!f.region.length || f.region.includes(jobRegion(job))) &&
    (!term || job.company.toLowerCase().includes(term) || job.title.toLowerCase().includes(term))
  const pick = pickWith(filters)
  const byTab = { deadline: open.filter((x) => x.job.deadline), always: open.filter((x) => !x.job.deadline), closed }
  const tab: JobTab = JOB_TABS.find(([t]) => t === query.get('tab'))?.[0] ?? 'deadline'
  const domainCounts: Record<string, number> = {}
  const careerCounts: Record<string, number> = {}
  const regionCounts: Record<string, number> = {}
  for (const { job } of byTab[tab]) {
    domainCounts[job.domain] = (domainCounts[job.domain] ?? 0) + 1
    for (const g of careerGroups(job.career)) careerCounts[g] = (careerCounts[g] ?? 0) + 1
    regionCounts[jobRegion(job)] = (regionCounts[jobRegion(job)] ?? 0) + 1
  }
  const all = byTab[tab].filter(pick).map(({ job }) => job)
  // 카드는 10개씩·표는 고른 개수만큼 쪽으로 나눠요
  const size = view.table ? view.size : PAGE
  const pages = Math.max(1, Math.ceil(all.length / size))
  const cur = Math.min(Math.max(1, Number(query.get('page')) || 1), pages)
  const shown = all.slice((cur - 1) * size, cur * size)
  const to = (p: number, next: { tab?: JobTab; domain?: string[]; career?: string[]; region?: string[]; q?: string; sort?: JobSortMode } = {}) => {
    const v = { tab, domain: domains, career: careers, region: regions, q: text, sort, ...next }
    const qs = [
      v.tab === 'deadline' ? '' : `tab=${v.tab}`,
      v.domain.length ? `domain=${v.domain.join(',')}` : '', v.career.length ? `career=${v.career.join(',')}` : '',
      v.region.length ? `region=${v.region.join(',')}` : '',
      v.q.trim() ? `q=${encodeURIComponent(v.q)}` : '', v.sort === 'latest' ? 'sort=latest' : '', p > 1 ? `page=${p}` : '',
    ].filter(Boolean).join('&')
    return `/jobs${qs ? `?${qs}` : ''}`
  }
  // 필터·검색을 바꾸면 1쪽으로. 뒤로 가기 기록은 늘리지 않아요
  const search = (v: string) => { setText(v); replaceQuery(to(1, { q: v })) }
  // 도메인·지역 필터를 바꿀 때만 보낸다(경력 필터는 ANALYTICS 4.4절 범위 밖). 공고 수는 바꾼 뒤 보이게 될 수
  const trackFilter = (next: typeof filters, action: 'select' | 'remove' | 'clear_all') => track('job_filter_apply', {
    job_domains: next.domain, domain_count: next.domain.length, job_regions: next.region, region_count: next.region.length,
    result_count: byTab[tab].filter(pickWith(next)).length, action,
  })
  const clearFilters = () => {
    const none = { domain: [], career: [], region: [] }
    if (domains.length || regions.length) trackFilter(none, 'clear_all')
    replace(to(1, none))
  }
  const changeFilter = (key: string, value: string[]) => {
    if (key === 'domain' || key === 'region') trackFilter({ ...filters, [key]: value }, value.length === 0 ? 'clear_all' : value.length > filters[key].length ? 'select' : 'remove')
    replace(to(1, { [key]: value }))
  }
  useSearchTrack('job', term, all.length)
  const filtered = domains.length + careers.length + regions.length > 0
  const clearButton = <button className="btn btn-secondary btn-sm" onClick={clearFilters}>필터 지우기</button>

  return (
    <div className="container page">
      <div className="page-head">
        <div className="title-tip">
          <h1>채용공고</h1>
          <Tooltip text={REGION_NOTICE} tap><button type="button" className="tip-btn" aria-label="수집 지역 안내"><Icon name="info" /></button></Tooltip>
        </div>
        {open.length + closed.length > 0 && (
          <div className="view-controls">
            <select className="select sel-sm" aria-label="정렬" value={sort}
              onChange={(e) => replace(to(1, { sort: e.target.value === 'latest' ? 'latest' : 'deadline' }))}>
              {JOB_SORTS.map(([v, label]) => <option key={v} value={v}>{label}</option>)}
            </select>
            <ViewControls view={view} onChange={() => replace(to(1))} />
          </div>
        )}
      </div>
      {open.length + closed.length === 0 ? (
        <Empty icon="briefcase" title="곧 공고를 모아 올게요" desc="매일 아침 7시와 11시에 새 공고를 확인해요. 좋은 공고를 보셨다면 게시판 ‘정보’에 나눠 주세요."
          action={<a className="btn btn-secondary" href="/board?category=info">게시판 정보 글 보기</a>} />
      ) : (
        <>
          <nav className="tabs" aria-label="마감 구분" style={{ marginBottom: 20 }}>
            {JOB_TABS.map(([t, name]) => <a key={t} href={`${to(1, { tab: t })}`} aria-current={tab === t ? 'page' : undefined}>{name}<span className="cnt">{byTab[t].filter(pick).length}</span></a>)}
          </nav>
          <SearchBox label="회사명·공고 제목 검색" placeholder="회사명·공고 제목으로 찾기" value={text} onChange={search} />
          <JobFilters
            groups={[
              { key: 'domain', label: '도메인', options: DOMAIN_CHIPS, counts: domainCounts, value: domains },
              { key: 'career', label: '경력', options: CAREER_CHIPS, counts: careerCounts, value: careers },
              { key: 'region', label: '지역', options: JOB_REGIONS, counts: regionCounts, value: regions },
            ]}
            onChange={changeFilter}
            onClear={clearFilters}
          />
          {all.length === 0 && (term
            ? <Empty icon="search" title="검색 결과가 없어요" desc={filtered ? '검색어나 필터를 바꿔 보세요.' : '다른 낱말로 찾아보세요.'}
              action={<div className="empty-actions"><button className="btn btn-secondary btn-sm" onClick={() => search('')}>검색 지우기</button>{filtered && clearButton}</div>} />
            : filtered ? <div className="filter-empty"><p className="help">고른 조건에 맞는 공고가 없어요.</p>{clearButton}</div>
              : <Empty icon="briefcase" title={JOB_TABS.find(([t]) => t === tab)![2]} />)}
          {view.table && all.length > 0 && <JobTable list={shown} />}
          {!view.table && shown.length > 0 && <div className="info-list two">{shown.map((job) => <JobCard key={job.id} job={job} />)}</div>}
          {pages > 1 && (
            <nav className="pager" aria-label="페이지">
              {cur > 1 && <a href={`${to(cur - 1)}`} aria-label="이전"><Icon name="chevron-left" size="sm" /></a>}
              {pageWindow(cur, pages).map((p) => <a key={p} href={`${to(p)}`} aria-current={cur === p ? 'page' : undefined}>{p}</a>)}
              {cur < pages && <a href={`${to(cur + 1)}`} aria-label="다음"><Icon name="chevron-right" size="sm" /></a>}
            </nav>
          )}
          {db.lastCollectAt && <div className="list-foot"><span>마지막 갱신 {lastUpdate(db.lastCollectAt)}</span></div>}
        </>
      )}
    </div>
  )
}

const NEWS_TABS: [string | null, string][] = [[null, '전체'], ['fintech', '핀테크'], ['pm', 'PM'], ['ai', 'AI'], ['dev', '개발']]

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

function NewsTable({ list }: { list: NewsItem[] }) {
  return (
    <div className="table-scroll"><table className="data-table list-table">
      <thead><tr>{['분류', '제목', '매체', '발행일', '스크랩'].map((t) => <th key={t} scope="col">{t}</th>)}</tr></thead>
      <tbody>
        {list.map((n) => (
          <tr key={n.id} onClick={openRow(`/news/${n.id}`)}>
            <td className="nw"><NewsTag c={n.category} /></td>
            <td className="t">{withinHours(n.collectedAt, 24) && <span className="new-badge">NEW</span>}<a href={`/news/${n.id}`}>{n.title}</a></td>
            <td>{n.outlet}</td>
            <td className="nw"><time dateTime={n.publishedAt}>{newsDate(n.publishedAt)}</time></td>
            <td><NewsScrap id={n.id} /></td>
          </tr>
        ))}
      </tbody>
    </table></div>
  )
}

export function News({ route }: { route: Route }) {
  const { db } = useStore()
  const view = useListView('news')
  const raw = route.query.get('category')
  const cat = NEWS_TABS.some(([c]) => c === raw) ? raw : null
  // 검색어·매체(뉴스레터)·분류·쪽 번호는 주소에 남겨요(/news?category=ai&q=neon&outlet=GeekNews&page=2)
  const urlQ = route.query.get('q') ?? ''
  const outlets = newsOutlets(db)
  const rawOutlet = route.query.get('outlet') ?? ''
  const outlet = outlets.includes(rawOutlet) ? rawOutlet : ''
  // 입력 칸은 자기 값을 따로 가져야 한글 조합이 끊기지 않아요. 주소가 바뀌면(뒤로 가기 등) 맞춰요
  const [text, setText] = useState(urlQ)
  const [seen, setSeen] = useState(urlQ)
  if (urlQ !== seen) { setSeen(urlQ); setText(urlQ) }
  const base = newsList(db, cat)
  const list = newsList(db, cat, { q: text, outlet })
  const size = view.table ? view.size : PAGE
  const pages = Math.max(1, Math.ceil(list.length / size))
  const page = Math.min(Math.max(1, Number(route.query.get('page')) || 1), pages)
  const to = (p: number, o: { category?: string | null; q?: string; outlet?: string } = {}) => {
    const c = 'category' in o ? o.category : cat
    const q = (o.q ?? text).trim()
    const ou = o.outlet ?? outlet
    const qs = new URLSearchParams({ ...(c ? { category: c } : {}), ...(q ? { q } : {}), ...(ou ? { outlet: ou } : {}), ...(p > 1 ? { page: String(p) } : {}) }).toString()
    return qs ? `/news?${qs}` : '/news'
  }
  const href = (p: number) => to(p)
  const shown = list.slice((page - 1) * size, page * size)
  // 검색·필터를 바꾸면 1쪽으로. 뒤로 가기 기록은 늘리지 않아요
  const search = (v: string) => { setText(v); replaceQuery(to(1, { q: v })) }
  const pickOutlet = (v: string) => replace(to(1, { outlet: v }))
  const clear = () => { setText(''); replace(to(1, { q: '', outlet: '' })) }

  return (
    <div className="container page">
      <div className="page-head">
        <div><h1>소식</h1></div>
        {base.length > 0 && <ViewControls view={view} onChange={() => replace(href(1).slice(1).replace(/\?$/, ''))} />}
      </div>
      <nav className="tabs" aria-label="분류" style={{ marginBottom: 20 }}>
        {NEWS_TABS.map(([c, n]) => <a key={n} href={to(1, { category: c })} aria-current={cat === c ? 'page' : undefined}
          onClick={() => { if (c !== cat) track('news_category_select', { news_category: c ?? 'all' }) }}>{n}</a>)}
      </nav>
      {base.length > 0 && (
        <>
          <SearchBox label="소식 제목·매체 검색" placeholder="제목·뉴스레터로 찾기" value={text} onChange={search} />
          <div style={{ marginBottom: 16 }}>
            <select className="select sel-sm" aria-label="뉴스레터·매체" value={outlet} onChange={(e) => pickOutlet(e.target.value)}>
              <option value="">뉴스레터·매체 전체</option>
              {outlets.map((o) => <option key={o} value={o}>{o}</option>)}
            </select>
          </div>
        </>
      )}
      {base.length === 0 ? <Empty icon="news" title="곧 소식을 모아 올게요" desc="좋은 글을 발견하면 게시판 ‘정보’에 먼저 나눠 주세요." />
        : list.length === 0 ? <Empty icon="search" title="검색 결과가 없어요" desc="검색어나 뉴스레터 선택을 바꿔 보세요."
          action={<button className="btn btn-secondary btn-sm" onClick={clear}>검색 지우기</button>} /> : (
        <>
          {view.table ? <NewsTable list={shown} /> : <div className="info-list two">
            {shown.map((n) => (
              <article key={n.id} className="info-card news">
                <div className="ic-body">
                  <p className="ic-co"><NewsTag c={n.category} /><span>{n.outlet}</span><span className="dot">·</span><time dateTime={n.publishedAt}>{newsDate(n.publishedAt)}</time></p>
                  <h3 className="ic-title clamp2">{withinHours(n.collectedAt, 24) && <span className="new-badge">NEW</span>}<a href={`/news/${n.id}`}>{n.title}</a></h3>
                  {n.summary && <p className="ic-sub">{n.summary}</p>}
                </div>
                <div className="ic-side"><div className="ic-actions"><NewsScrap id={n.id} /></div></div>
              </article>
            ))}
          </div>}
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
