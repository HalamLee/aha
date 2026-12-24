import { useEffect, useRef, useState, type ReactNode } from 'react'
import { sourceOf, track } from '../lib/analytics'
import { useTrackOnce } from '../lib/useTrackOnce'
import { useReadDepth } from '../lib/useEngagement'
import { Dday, Empty, Linkify, NewsTag } from '../components/bits'
import { Icon } from '../components/Icon'
import { useUi } from '../components/Ui'
import { useGuard } from '../components/useGuard'
import { isImageUrl } from '../lib/imageUrls'
import { isCareerYears } from '../lib/career'
import { careerName, domainName, isAutoNews, jobPlatformName, jobRoleName, type Job, type JobLink, type News, type NewsBlock } from '../mock'
import { clipRaw, CREDIT, parseJobText, parseRawText, splitLong } from '../lib/rawtext'
import { dateOnly, deadlineOf } from '../lib/time'
import { useStore } from '../store/AppStore'
import { isScrapped } from '../store/selectors'

// SCR-JOB-02 채용공고 상세 · SCR-NEWS-02 소식 상세 — 관리자가 붙여 넣은 "원문 본문"을 그대로 보여 줘요.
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
    <div className="container page">
      <Empty icon={job ? 'briefcase' : 'news'} title={job ? '찾을 수 없는 공고예요' : '찾을 수 없는 소식이에요'} desc={job ? '내려갔거나 없는 공고예요. 목록에서 다른 공고를 둘러보세요.' : '내려갔거나 없는 소식이에요. 목록에서 다른 소식을 둘러보세요.'}
        action={<a className="btn btn-secondary" href={job ? '/jobs' : '/news'}>목록으로</a>} />
    </div>
  )
}

/** 숨긴 공고·소식은 관리자에게만 열려요(SPEC SRC-06). 위에 띠를 둬요 */
const HiddenStrip = () => <p className="doc-closed" role="status"><Icon name="alert" size="sm" />숨김 상태 · 수강생에게는 보이지 않아요</p>

/** 채용 이벤트 공통 속성(공고 제목·회사·주소는 보내지 않아요, ANALYTICS 4.4) */
export const jobProps = (job: Job) => ({
  job_id: job.id, job_role: job.role, career_level: isCareerYears(job.career) ? 'exp' : job.career, job_domain: job.domain,
  is_closed: deadlineOf(job.deadline, job.recruitClosed).closed, job_platform: job.platform,
})

const DOC_NOTE = '수집한 날 기준이라 원문과 다를 수 있어요. 지원 전에 원문에서 꼭 다시 확인해 주세요.'

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return <><dt>{label}</dt><dd>{children}</dd></>
}

/** 대표 링크를 맨 앞에 두고 추가 링크를 이어 붙인 원문 링크 목록(SPEC JOB-05) */
export const jobLinksOf = (job: Job): JobLink[] => [
  { platform: job.platform, ...(job.platformEtc ? { platformEtc: job.platformEtc } : {}), url: job.url },
  ...(job.links ?? []),
]

const shortDate = (ymd: string) => ymd.slice(2).replaceAll('-', '.')

function JobFacts({ job, platform }: { job: Job; platform: string }) {
  const dl = deadlineOf(job.deadline, job.recruitClosed)
  return (
    <dl className="doc-facts">
      <Fact label="회사">{job.company}</Fact>
      <Fact label="직무">{jobRoleName(job.role)}</Fact>
      <Fact label="경력">{careerName(job.career)}</Fact>
      {job.employment && <Fact label="고용형태">{job.employment}</Fact>}
      <Fact label="근무지">{job.location || '-'}</Fact>
      {job.postedOn && <Fact label="게시일">{shortDate(job.postedOn)}</Fact>}
      <Fact label="마감"><span>{job.deadline ? shortDate(job.deadline) : '상시 채용'}</span><Dday deadline={job.deadline} closed={job.recruitClosed} />{dl.closed && <span className="muted">지원이 끝난 공고예요</span>}</Fact>
      <Fact label="플랫폼">{platform}</Fact>
    </dl>
  )
}

/** 원문 본문 영역: 붙여 넣은 글을 소제목·목록·문단으로 보여 줘요. limit 글자를 넘으면 거기까지만 보이고 [더 보기]로 펼쳐요 */
function Body({ content, empty, limit, parse }: { content: string; empty: string; limit: number; parse: (text: string) => NewsBlock[] }) {
  const [open, setOpen] = useState(false)
  const head = open || limit === 0 ? null : clipRaw(content, limit)
  const blocks = parse(head ?? content)
  if (!blocks.length) return <p className="muted">{empty}</p>
  return (
    <>
      {parse === parseRawText ? <NewsBlocks blocks={blocks} /> : blocks.map((b, i) => <Block key={i} b={b} links />)}
      {head !== null && <button type="button" className="btn btn-secondary btn-block" onClick={() => setOpen(true)}>더 보기</button>}
    </>
  )
}

/** 기사 머리의 "[매체 ○○○ 기자]"(관련 기사 설명 첫머리) */
const REPORTER = /^\[[^\]]{2,30}기자\]\s*/
/** 관련 기사 묶음이 이보다 길면 통째로 접어 둬요(앞뒤 맥락 없는 낱말 링크 모음이 대부분이에요) */
const OPEN_SOURCES = 6
/** 펼친 묶음에서 처음 보이는 개수. 나머지는 [n개 더 보기]로 펼쳐요 */
const FIRST_SOURCES = 3
/** 카드 말고 문단이 이 이하면 '링크 모음' 글이에요. 카드가 곧 본문이라 접지 않아요 */
const DIGEST_PARAGRAPHS = 3

type Source = { title: string; url: string; description?: string }

function SourceList({ items }: { items: Source[] }) {
  return <ul className="news-source-list">{items.map(({ title, url, description }) => <li key={`${title}:${url}`}><a href={url} target="_blank" rel="noopener noreferrer"><span>{title}</span>{description && <p>{description}</p>}<small>{new URL(url).hostname.replace(/^www\./, '')}</small><Icon name="external" size="sm" /></a></li>)}</ul>
}

/** 관련 기사 카드: 6개 이하는 앞 3개를 보이고 나머지는 접어요. 그보다 많으면 통째로 접어요 */
function Sources({ items, digest }: { items: Source[]; digest: boolean }) {
  if (digest) return <div className="news-sources"><p className="news-sources-label">기사 {items.length}</p><SourceList items={items} /></div>
  if (items.length > OPEN_SOURCES) return <details className="news-sources"><summary>관련 기사 {items.length}개 보기</summary><SourceList items={items} /></details>
  const rest = items.slice(FIRST_SOURCES)
  return (
    <div className="news-sources">
      <p className="news-sources-label">관련 기사 {items.length}</p>
      <SourceList items={items.slice(0, FIRST_SOURCES)} />
      {rest.length > 0 && <details className="news-sources-more"><summary>{rest.length}개 더 보기</summary><SourceList items={rest} /></details>}
    </div>
  )
}

/** 소식 본문: 소제목이 3개 이상이면 위에 목차를 두고, "- 제목 + 주소" 줄은 관련 기사 카드로 묶어요 */
function NewsBlocks({ blocks }: { blocks: NewsBlock[] }) {
  const heads = blocks.flatMap((b, i) => (b.t === 'h' ? [{ id: `news-h-${i}`, text: b.text, sub: !!b.sub }] : []))
  const main = heads.filter((h) => !h.sub)
  const sub = heads.filter((h) => h.sub)
  const toc = main.length >= 3 ? main : main.length === 0 && sub.length >= 3 && sub.length <= 8 ? sub : []
  const nodes: (ReactNode | { key: number; sources: Source[] })[] = []
  let paragraphs = 0
  let i = 0
  while (i < blocks.length) {
    const sources: Source[] = []
    while (i + 1 < blocks.length) {
      const title = blocks[i]
      const link = blocks[i + 1]
      if (title?.t !== 'ul' || title.items.length !== 1 || link?.t !== 'p' || !/^https?:\/\/\S+$/.test(link.text)) break
      const description = blocks[i + 2]
      const desc = description?.t === 'p' && REPORTER.test(description.text) ? description.text.replace(REPORTER, '') : null
      sources.push({ title: title.items[0]!.replace(/^(?:관련 기사|원문 기사|원문|참고 기사|참고 개념):\s*/, ''), url: link.text, ...(desc ? { description: desc } : {}) })
      i += desc === null ? 2 : 3
    }
    if (sources.length) {
      nodes.push({ key: i, sources })
      continue
    }
    const b = blocks[i]!
    if (b.t === 'p') paragraphs++
    nodes.push(b.t === 'h' ? <NewsHeading key={i} id={`news-h-${i}`} b={b} /> : b.t === 'p' ? <NewsPara key={i} text={b.text} /> : <Block key={i} b={b} />)
    i++
  }
  const digest = paragraphs <= DIGEST_PARAGRAPHS
  return (
    <>
      {toc.length > 0 && <NewsToc items={toc} />}
      {nodes.map((n) => (n && typeof n === 'object' && 'sources' in n ? <Sources key={n.key} items={n.sources} digest={digest} /> : n))}
    </>
  )
}

/** 목차: 주소창의 # 경로를 건드리지 않게 링크 대신 버튼으로 그 소제목까지 내려가요 */
function NewsToc({ items }: { items: { id: string; text: string }[] }) {
  const go = (id: string) => () => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  return (
    <nav className="news-toc" aria-label="목차">
      <p>목차</p>
      <ol className="chip-row">{items.map(({ id, text }) => <li key={id}><button type="button" className="chip" onClick={go(id)}>{text}</button></li>)}</ol>
    </nav>
  )
}

function NewsHeading({ id, b }: { id: string; b: Extract<NewsBlock, { t: 'h' }> }) {
  return b.sub ? <h3 id={id}>{b.text}</h3> : <h2 id={id}>{b.text}</h2>
}

/** 문단 첫머리 "📗 성장 엔진은 쌩쌩: …"·"그린북: …"의 머리말(콜론까지) */
const LEAD = /^(\S[^:：\n]{0,38}?)[:：] (?=\S)/

/** 소식 문단. 글쓴이·사진 설명 줄은 작게, 문단 머리말은 굵게 보여요(글자는 그대로예요) */
function NewsPara({ text }: { text: string }) {
  const lines = text.split('\n')
  if (lines.some((l) => CREDIT.test(l))) {
    return <p className="news-byline">{lines.map((l, i) => <span key={i} className={CREDIT.test(l) ? 'news-credit' : 'news-deck'}>{l}</span>)}</p>
  }
  const lead = text.match(LEAD)
  if (!lead || /https?$|[.!?。]\s/.test(lead[1]!)) return <p><Linkify text={text} /></p>
  return <p><strong className="news-lead">{lead[0].trimEnd()}</strong> <Linkify text={text.slice(lead[0].length)} /></p>
}

/** 본문 그림 한 장. 원본 주소에서 바로 불러와요(파일은 저장하지 않아요). 아하 주소는 그쪽에 보내지 않아요 */
function JobImage({ src, alt }: { src: string; alt: string }) {
  const [failed, setFailed] = useState(false)
  if (failed) return <p className="muted">이미지를 불러오지 못했어요. 원문에서 확인하세요.</p>
  return <img className="doc-image" src={src} alt={alt} loading="lazy" referrerPolicy="no-referrer" onError={() => setFailed(true)} />
}

/** 공고 본문: 글을 먼저, 그림을 아래에 둬요. 둘 다 없으면 안내 문구 */
function JobBody({ job }: { job: Job }) {
  const images = (job.imageUrls ?? []).filter(isImageUrl)
  return (
    <div className="doc-body job-body">
      {(job.content.trim() || !images.length) && <Body parse={parseJobText} content={job.content} limit={3000} empty="이 공고는 본문을 가져오지 못했어요. 원문에서 확인하세요." />}
      {images.map((src, i) => <JobImage key={`${i}:${src}`} src={src} alt={`${job.company} ${job.title} 채용공고 이미지 ${i + 1}/${images.length}`} />)}
    </div>
  )
}

/**
 * 원문으로 가는 버튼. 링크가 하나면 지금처럼 [원문에서 지원하기], 여럿이면 대표 링크부터 [○○에서 보기]를 플랫폼마다 둬요.
 * job_click의 job_platform은 대표 플랫폼, link_platform은 누른 버튼의 플랫폼이에요(ANALYTICS 4.4)
 */
function OriginalLinks({ job }: { job: Job }) {
  const links = jobLinksOf(job)
  const click = (l: JobLink) => () => track('job_click', { ...jobProps(job), link_platform: l.platform, click_location: 'detail_top' })
  if (links.length === 1) {
    return <a className="btn btn-strong btn-lg" href={job.url} target="_blank" rel="noopener noreferrer" onClick={click(links[0]!)}>원문에서 지원하기<Icon name="external" /></a>
  }
  return <>{links.map((l, i) => (
    <a key={`${i}:${l.url}`} className={`btn ${i === 0 ? 'btn-strong' : 'btn-secondary'} btn-lg`} href={l.url} target="_blank" rel="noopener noreferrer" onClick={click(l)}>
      {jobPlatformName(l.platform, l.platformEtc)}에서 보기<Icon name="external" />
    </a>
  ))}</>
}

export function JobArticle({ job, preview }: { job: Job; preview?: boolean }) {
  const platform = jobLinksOf(job).map((l) => jobPlatformName(l.platform, l.platformEtc)).join(' · ')
  const closed = deadlineOf(job.deadline, job.recruitClosed).closed
  return (
    <article className={`doc${preview ? ' doc-preview' : ''}`}>
      <header className="doc-head">
        <p className="doc-kicker">{job.company || '회사 이름'}</p>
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
              <OriginalLinks job={job} />
              <ScrapButton type="job" id={job.id} hide={closed || job.hidden} />
            </div>
            <p className="doc-note"><Icon name="alert" size="sm" />{DOC_NOTE}</p>
          </div>
        )}
      </header>
      <JobBody job={job} />
    </article>
  )
}

export function JobDetail({ id }: { id: string }) {
  const { db, me, state, act } = useStore()
  const [loaded, setLoaded] = useState(false)
  // 실제 모드: 목록에는 원문 본문이 없어서 상세를 열 때 받아요(데모는 아무것도 안 해요). 본문이 왔는지(has_body)를 알려면 받은 뒤에 job_view를 보내요
  useEffect(() => { void act.loadJob(id).then(() => setLoaded(true)) }, [id, state]) // eslint-disable-line react-hooks/exhaustive-deps
  const job = db.jobs.find((j) => j.id === id)
  const visible = !!job && !job.hidden && !job.deletedAt
  useTrackOnce(loaded && visible ? `job:${id}` : null, () => track('job_view', { ...jobProps(job!), has_body: !!job!.content.trim(), source: sourceOf() }))
  const page = useRef<HTMLDivElement>(null)
  useReadDepth(page, 'job', id, loaded && visible && !!job?.content.trim())
  if (!job || job.deletedAt || (job.hidden && !me?.isAdmin)) return <Missing kind="job" />
  return (
    <div className="container page" ref={page}>
      <a className="back" href="/jobs"><Icon name="chevron-left" size="sm" />채용공고 목록</a>
      {job.hidden && <HiddenStrip />}
      <JobArticle job={job} />
    </div>
  )
}

/** links: 채용 본문은 목록·인용 속 주소도 링크로 살려요 */
function Block({ b, links }: { b: NewsBlock; links?: boolean }) {
  const inline = (t: string) => (links ? <Linkify text={t} /> : t)
  switch (b.t) {
    case 'h': return b.sub ? <h3>{b.text}</h3> : <h2>{b.text}</h2>
    case 'p': return <p><Linkify text={b.text} /></p>
    case 'ul': return <ul>{b.items.map((t, i) => <li key={i}>{inline(t)}</li>)}</ul>
    case 'ol': return <ol start={b.start}>{b.items.map((t, i) => <li key={i}>{inline(t)}</li>)}</ol>
    case 'quote': return <blockquote>{inline(b.text)}</blockquote>
    case 'link': return <p className="doc-link"><Icon name="link" size="sm" /><a href={b.url} target="_blank" rel="noopener noreferrer">{b.label}</a></p>
  }
}

/** 콜아웃 한 줄의 "기획 관점: …" 머리말. 주소의 https: 는 빼요 */
const INSIGHT_LABEL = /^([^:：\n]{1,24}?)[:：](?!\/\/)\s*/

/** 머리말은 굵게, 나머지는 글자 그대로 */
function Labeled({ text }: { text: string }) {
  const m = text.match(INSIGHT_LABEL)
  return m ? <><strong>{m[1]}</strong> {text.slice(m[0].length)}</> : <>{text}</>
}

function NewsInsight({ text, summary }: { text: string; summary?: string }) {
  // 연속된 ‘- ’ 줄만 한 목록으로 묶어요. 빈 줄은 간격으로만 남기고, 바로 위 한 줄 요약과 같은 줄은 되풀이하지 않아요.
  const lead = summary?.trim()
  const lines: (string | string[])[] = []
  for (const line of text.split('\n')) {
    const last = lines.at(-1)
    if (!line.trim() || (lead && line.replace(INSIGHT_LABEL, '').trim() === lead)) continue
    if (!line.startsWith('- ')) lines.push(line)
    else if (Array.isArray(last)) last.push(line.slice(2))
    else lines.push([line.slice(2)])
  }
  if (!lines.length) return null
  return (
    <aside className="news-insight" aria-label="요약·기획 인사이트">
      <span aria-hidden="true">💡</span>
      <div>{lines.map((line, i) => Array.isArray(line)
        ? <ul key={i}>{line.map((item, j) => <li key={j}><Labeled text={item} /></li>)}</ul>
        : <p key={i}><Labeled text={line} /></p>)}</div>
    </aside>
  )
}

export function NewsArticle({ n, preview }: { n: News; preview?: boolean }) {
  const feed = isAutoNews(n.platform) // 자동 수집 메타데이터와 관리자가 쓴 인사이트·편집 본문을 보여 준다.
  const { text: bodyText, long } = splitLong(n.content) // 원문이 너무 길어 앞부분만 저장한 글은 5,000자까지만 보여 준다.
  return (
    <article className={`doc${preview ? ' doc-preview' : ''}`}>
      <header className="doc-head">
        <p className="doc-kicker">{n.category && <NewsTag c={n.category} />}<span>{n.outlet || '뉴스레터 이름'}</span><span className="dot">·</span><time dateTime={n.publishedAt}>{n.publishedAt ? dateOnly(n.publishedAt) : '-'}</time></p>
        <h1>{n.title || '제목'}</h1>
        {!feed && n.summary && <p className="doc-lead">{n.summary}</p>}
        {!preview && (
          <div className="doc-cta top">
            <div className="doc-actions">
              <a className="btn btn-strong btn-lg" href={n.url} target="_blank" rel="noopener noreferrer" onClick={() => track('news_click', { news_id: n.id, news_category: n.category, news_platform: n.platform, click_location: 'detail_top' })}>원문 보기<Icon name="external" /></a>
              <ScrapButton type="news" id={n.id} hide={n.hidden} />
            </div>
            <p className="doc-note"><Icon name="alert" size="sm" />수집한 시점의 내용이라 원문과 다를 수 있어요.</p>
          </div>
        )}
      </header>
      {n.insight?.trim() && <NewsInsight text={n.insight} summary={n.summary} />}
      {(!feed || n.content.trim().length > 0) && <div className="doc-body news-body">
        <Body parse={parseRawText} content={bodyText} limit={0} empty="전체 내용은 원문에서 확인하세요." />
        {long && (
          <div className="news-long">
            <p className="doc-note"><Icon name="alert" size="sm" />원문이 길어 앞부분만 보여 드려요. 전체 내용은 원문에서 보는 걸 추천해요.</p>
            <a className="btn btn-secondary btn-block" href={n.url} target="_blank" rel="noopener noreferrer">원문에서 전체 보기<Icon name="external" /></a>
          </div>
        )}
      </div>}
    </article>
  )
}

export function NewsDetail({ id }: { id: string }) {
  const { db, me, act } = useStore()
  const [loaded, setLoaded] = useState(false)
  useEffect(() => { void act.loadNews(id).then(() => setLoaded(true)) }, [id]) // eslint-disable-line react-hooks/exhaustive-deps
  const n = db.news.find((x) => x.id === id)
  useTrackOnce(loaded && n && !n.hidden && !n.deletedAt ? `news:${id}` : null, () => track('news_view', { news_id: id, news_category: n!.category, news_platform: n!.platform, has_body: !!n!.content.trim(), source: sourceOf() }))
  const page = useRef<HTMLDivElement>(null)
  useReadDepth(page, 'news', id, loaded && !!n && !n.hidden && !n.deletedAt && !!n.content.trim())
  if (!n || n.deletedAt || (n.hidden && !me?.isAdmin)) return <Missing kind="news" />
  return (
    <div className="container page" ref={page}>
      <a className="back" href="/news"><Icon name="chevron-left" size="sm" />소식 목록</a>
      {n.hidden && <HiddenStrip />}
      <NewsArticle n={n} />
    </div>
  )
}
