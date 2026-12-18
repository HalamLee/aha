import { useEffect, useState, type ReactNode } from 'react'
import { sourceOf, track } from '../lib/analytics'
import { useTrackOnce } from '../lib/useTrackOnce'
import { Dday, Empty, Linkify, NewsTag, PendingLock } from '../components/bits'
import { Icon } from '../components/Icon'
import { useUi } from '../components/Ui'
import { useGuard } from '../components/useGuard'
import { careerName, domainName, jobPlatformName, jobRoleName, type Job, type News, type NewsBlock } from '../mock'
import { parseRawText } from '../lib/rawtext'
import { dateOnly, deadlineOf } from '../lib/time'
import { useStore } from '../store/AppStore'
import { isScrapped } from '../store/selectors'
import { JobsLocked } from './Feeds'

// SCR-JOB-02 채용 공고 상세 · SCR-NEWS-02 소식 상세 — 관리자가 붙여 넣은 "원문 본문"을 그대로 보여 줘요.
// 관리자 등록 화면의 미리보기도 JobArticle·NewsArticle을 그대로 써요(preview).

function ScrapButton({ type, id, hide }: { type: 'job' | 'news'; id: string; hide?: boolean }) {
  const { db, me, act } = useStore()
  const ui = useUi()
  const guard = useGuard()
  const on = isScrapped(db, me?.id, type, id)
  if (hide && !on) return null
  const click = () => {
    if (!guard('profile', undefined, '스크랩은 SeSAC 핀테크 기획자 과정 수강생만 쓸 수 있어요.', 'scrap', type)) return
    const next = !on
    act.setScrap(type, id, next).then(() => track(next ? 'scrap_add' : 'scrap_remove', { target_type: type, target_id: id, source: type === 'job' ? 'job_detail' : 'news_detail' }), () => {})
    if (on) ui.toast('스크랩을 해제했어요')
    else ui.toast('스크랩했어요. 마이페이지에서 볼 수 있어요', { href: type === 'job' ? '/me/scraps/jobs' : '/me/scraps/news', label: '보기' })
  }
  return <button className="btn btn-secondary btn-lg" aria-pressed={on} onClick={click}><Icon name="bookmark" />{on ? '스크랩함' : '스크랩'}</button>
}

function Missing({ kind }: { kind: 'job' | 'news' }) {
  useTrackOnce('missing', () => track('error_view', { error_type: 'not_found' }))
  const job = kind === 'job'
  return (
    <div className="container container-narrow page">
      <Empty icon={job ? 'briefcase' : 'news'} title={job ? '볼 수 없는 공고예요' : '볼 수 없는 소식이에요'} desc={job ? '내려갔거나 없는 공고예요. 목록에서 다른 공고를 둘러보세요.' : '내려갔거나 없는 소식이에요. 목록에서 다른 소식을 둘러보세요.'}
        action={<a className="btn btn-secondary" href={job ? '#/jobs' : '#/news'}>목록으로</a>} />
    </div>
  )
}

/** 채용 이벤트 공통 속성(공고 제목·회사·주소는 보내지 않아요, ANALYTICS 4.4) */
export const jobProps = (job: Job) => ({
  job_id: job.id, job_role: job.role, career_level: job.career, job_domain: job.domain,
  is_closed: deadlineOf(job.deadline, job.recruitClosed).closed, job_platform: job.platform,
})

const DOC_NOTE = '수집한 날 기준이라 원문과 다를 수 있어요. 지원 전에 원문에서 꼭 다시 확인해 주세요.'

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return <><dt>{label}</dt><dd>{children}</dd></>
}

function JobFacts({ job, platform }: { job: Job; platform: string }) {
  const dl = deadlineOf(job.deadline, job.recruitClosed)
  return (
    <dl className="doc-facts">
      <Fact label="회사">{job.company}</Fact>
      <Fact label="직무">{jobRoleName(job.role)}</Fact>
      <Fact label="경력">{careerName(job.career)}</Fact>
      <Fact label="근무지">{job.location || '-'}</Fact>
      <Fact label="마감"><span>{job.deadline ? job.deadline.slice(2).replaceAll('-', '.') : '상시 채용'}</span><Dday deadline={job.deadline} closed={job.recruitClosed} />{dl.closed && <span className="muted">지원이 끝난 공고예요</span>}</Fact>
      <Fact label="플랫폼">{platform}</Fact>
    </dl>
  )
}

/** 원문 본문 영역: 붙여 넣은 글을 소제목·목록·문단으로 보여 줘요 */
function Body({ content, empty }: { content: string; empty: string }) {
  const blocks = parseRawText(content)
  return blocks.length ? <>{blocks.map((b, i) => <Block key={i} b={b} />)}</> : <p className="muted">{empty}</p>
}

export function JobArticle({ job, preview }: { job: Job; preview?: boolean }) {
  const platform = jobPlatformName(job.platform, job.platformEtc)
  const closed = deadlineOf(job.deadline, job.recruitClosed).closed
  return (
    <article className={`doc${preview ? ' doc-preview' : ''}`}>
      <header className="doc-head">
        <p className="doc-kicker"><span className="ic-logo" aria-hidden="true">{job.company[0] ?? '·'}</span>{job.company || '회사 이름'}</p>
        <h1>{job.title || '공고 제목'}</h1>
        <div className="doc-tags">
          <span className="tag tag-job">{jobRoleName(job.role)}</span>
          <span className="tag tag-outline">{careerName(job.career)}</span>
          {job.domain && <span className="tag tag-outline">{domainName(job.domain)}</span>}
        </div>
        <JobFacts job={job} platform={platform} />
        {!preview && (
          <div className="doc-cta top">
            {closed && <p className="doc-closed"><Icon name="alert" size="sm" />마감된 공고예요.</p>}
            <div className="doc-actions">
              <a className="btn btn-strong btn-lg" href={job.url} target="_blank" rel="noopener noreferrer" onClick={() => track('job_click', { ...jobProps(job), click_location: 'detail_top' })}>원문에서 지원하기<Icon name="external" /></a>
              <ScrapButton type="job" id={job.id} hide={closed} />
            </div>
            <p className="doc-note"><Icon name="alert" size="sm" />{DOC_NOTE}</p>
          </div>
        )}
      </header>
      <div className="doc-body">
        <Body content={job.content} empty="원문 본문이 아직 없어요. 자세한 내용은 원문에서 확인해 주세요." />
      </div>
    </article>
  )
}

export function JobDetail({ id }: { id: string }) {
  const { db, state, act } = useStore()
  const [loaded, setLoaded] = useState(false)
  // 실제 모드: 목록에는 원문 본문이 없어서 상세를 열 때 받아요(데모는 아무것도 안 해요). 본문이 왔는지(has_body)를 알려면 받은 뒤에 job_view를 보내요
  useEffect(() => { if (state !== 'guest' && state !== 'pending') void act.loadJob(id).then(() => setLoaded(true)) }, [id, state]) // eslint-disable-line react-hooks/exhaustive-deps
  const job = db.jobs.find((j) => j.id === id)
  const visible = !!job && !job.hidden && !job.deletedAt
  useTrackOnce(loaded && visible ? `job:${id}` : null, () => track('job_view', { ...jobProps(job!), has_body: !!job!.content.trim(), source: sourceOf() }))
  if (state === 'guest') return <div className="container page"><a className="back" href="#/jobs"><Icon name="chevron-left" size="sm" />채용 목록</a><JobsLocked next={`/jobs/${id}`} trigger="job_detail" /></div>
  if (state === 'pending') return <div className="container page"><a className="back" href="#/jobs"><Icon name="chevron-left" size="sm" />채용 목록</a><PendingLock trigger="job_detail" /></div>
  if (!job || job.hidden || job.deletedAt) return <Missing kind="job" />
  return (
    <div className="container container-narrow page">
      <a className="back" href="#/jobs"><Icon name="chevron-left" size="sm" />채용 목록</a>
      <JobArticle job={job} />
    </div>
  )
}

function Block({ b }: { b: NewsBlock }) {
  switch (b.t) {
    case 'h': return <h2>{b.text}</h2>
    case 'p': return <p><Linkify text={b.text} /></p>
    case 'ul': return <ul>{b.items.map((t) => <li key={t}>{t}</li>)}</ul>
    case 'ol': return <ol>{b.items.map((t) => <li key={t}>{t}</li>)}</ol>
    case 'quote': return <blockquote>{b.text}</blockquote>
    case 'link': return <p className="doc-link"><Icon name="link" size="sm" /><a href={b.url} target="_blank" rel="noopener noreferrer">{b.label}</a></p>
  }
}

export function NewsArticle({ n, preview }: { n: News; preview?: boolean }) {
  return (
    <article className={`doc${preview ? ' doc-preview' : ''}`}>
      <header className="doc-head">
        <p className="doc-kicker">{n.category && <NewsTag c={n.category} />}<span>{n.outlet || '뉴스레터 이름'}</span><span className="dot">·</span><time dateTime={n.publishedAt}>{n.publishedAt ? dateOnly(n.publishedAt) : '-'}</time></p>
        <h1>{n.title || '제목'}</h1>
        {n.summary && <p className="doc-lead">{n.summary}</p>}
        {!preview && (
          <div className="doc-cta top">
            <div className="doc-actions">
              <a className="btn btn-strong btn-lg" href={n.url} target="_blank" rel="noopener noreferrer" onClick={() => track('news_click', { news_id: n.id, news_category: n.category, news_platform: n.platform, click_location: 'detail_top' })}>원문 보기<Icon name="external" /></a>
              <ScrapButton type="news" id={n.id} />
            </div>
            <p className="doc-note"><Icon name="alert" size="sm" />수집한 시점의 내용이라 원문과 다를 수 있어요.</p>
          </div>
        )}
      </header>
      <div className="doc-body">
        <Body content={n.content} empty="원문 본문이 아직 없어요. ‘원문 보기’로 확인해 주세요." />
      </div>
    </article>
  )
}

export function NewsDetail({ id }: { id: string }) {
  const { db, act } = useStore()
  const [loaded, setLoaded] = useState(false)
  useEffect(() => { void act.loadNews(id).then(() => setLoaded(true)) }, [id]) // eslint-disable-line react-hooks/exhaustive-deps
  const n = db.news.find((x) => x.id === id)
  useTrackOnce(loaded && n && !n.hidden && !n.deletedAt ? `news:${id}` : null, () => track('news_view', { news_id: id, news_category: n!.category, news_platform: n!.platform, has_body: !!n!.content.trim(), source: sourceOf() }))
  if (!n || n.hidden || n.deletedAt) return <Missing kind="news" />
  return (
    <div className="container container-narrow page">
      <a className="back" href="#/news"><Icon name="chevron-left" size="sm" />소식 목록</a>
      <NewsArticle n={n} />
    </div>
  )
}
