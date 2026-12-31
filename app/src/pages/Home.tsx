import { CatTag, Dday, DomainTag, NewsTag } from '../components/bits'
import { track } from '../lib/analytics'
import { GoogleG, Icon } from '../components/Icon'
import { useGuard } from '../components/useGuard'
import { useState } from 'react'
import { navigate } from '../lib/router'
import { useFitRows } from '../lib/useFitRows'
import { listDate } from '../lib/time'
import { useStore } from '../store/AppStore'
import { ADMIN_NAME, anonName, authorLabel, displayName, homeJobs, homeNews, visiblePosts } from '../store/selectors'

// SCR-HOME-01 홈 (HOME-01, HOME-02)

// 비로그인 홈: 왼쪽 소개, 오른쪽 로그인 카드. 이 화면의 로그인 버튼은 이 카드 하나뿐이에요
function Hero() {
  const { demo, act } = useStore()
  const [busy, setBusy] = useState(false)
  const clicked = () => track('login_click', { entry_point: 'home_hero' })
  return (
    <section className="hero"><div className="container hero-in">
      <div className="hero-text">
        <p className="eyebrow">SeSAC 영등포 · 핀테크 기획자 과정</p>
        <h1 className="display">함께 배우는 동기와 더 가까워지는 공간</h1>
        <p className="hero-sub">서로의 경험과 희망 분야를 알아 가고, 질문·모임·취업 정보를 편하게 나눠요.</p>
      </div>
      <div className="hero-login">
        <h2>수강생이라면 바로 시작해요</h2>
        <p>구글 계정으로 들어와 1분이면 내 카드를 만들 수 있어요.</p>
        {demo
          ? <a className="google-button" href="/login" onClick={clicked}><GoogleG />Google로 계속하기</a>
          : <button type="button" className="google-button" disabled={busy} aria-busy={busy} onClick={() => { clicked(); setBusy(true); act.signIn('/').catch(() => setBusy(false)) }}><GoogleG />Google로 계속하기</button>}
        <p className="hero-login-note">로그인하면 수강생 카드와 게시판 글을 볼 수 있어요. 채용공고는 로그인 없이 볼 수 있어요.</p>
      </div>
    </div></section>
  )
}

// 홈 카드에서 무언가를 누를 때(ANALYTICS 4.4 home_section_click)
const homeClick = (section: 'board_card' | 'job_card' | 'news_card', action: 'item' | 'more') => () => track('home_section_click', { section, action })

function SectionHead({ icon, title, to, section }: { icon: 'message' | 'briefcase' | 'news'; title: string; to: string; section: 'board_card' | 'job_card' | 'news_card' }) {
  return <div className="section-head"><h2><Icon name={icon} />{title}</h2><a href={`${to}`} onClick={homeClick(section, 'more')}>더 보기<Icon name="chevron-right" size="sm" /></a></div>
}

function BoardCard() {
  const { db, state } = useStore()
  const guard = useGuard()
  const all = visiblePosts(db).filter((p) => !p.pinned)
  const { ref, rows } = useFitRows(all.length)
  const posts = all.slice(0, rows)
  return (
    <section className="card home-card">
      <SectionHead icon="message" title="게시판 최신 글" to="/board" section="board_card" />
      {posts.length === 0 ? <p className="help empty-inline">첫 글을 남겨 주세요</p> : (
        <ul className="hl hl-board" ref={ref}>
          {posts.map((p) => (
            <li key={p.id}>
              <a href={`/board/${p.id}`} onClick={(e) => { if (!guard('login', `/board/${p.id}`, undefined, 'post_view')) e.preventDefault(); else homeClick('board_card', 'item')() }}><CatTag c={p.category} /><span className="hl-t">{p.title}</span></a>
              <span className="hl-m">{p.asAdmin ? ADMIN_NAME : anonName(p) ?? (state === 'guest' ? '수강생' : authorLabel(db, p.authorId))} · {listDate(p.createdAt)}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

function JobCard() {
  const { db } = useStore()
  const all = homeJobs(db)
  const { ref, rows } = useFitRows(all.length)
  const jobs = all.slice(0, rows)
  return (
    <section className="card home-card">
      <SectionHead icon="briefcase" title="채용공고" to="/jobs" section="job_card" />
      {jobs.length === 0 ? <p className="help empty-inline">곧 공고를 모아 올게요</p> : (
        <ul className="hl" ref={ref}>
          {jobs.map(({ job }) => (
            <li key={job.id}>
              <a href={`/jobs/${job.id}`} onClick={homeClick('job_card', 'item')}><span className="hl-co">{job.company}</span><span className="hl-t">{job.title}</span></a>
              <DomainTag domain={job.domain} />
              <Dday deadline={job.deadline} closed={job.recruitClosed} />
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

function NewsCard() {
  const { db } = useStore()
  const all = homeNews(db)
  const { ref, rows } = useFitRows(all.length)
  const news = all.slice(0, rows)
  return (
    <section className="card home-card">
      <SectionHead icon="news" title="소식" to="/news" section="news_card" />
      {news.length === 0 ? <p className="help empty-inline">곧 소식을 모아 올게요</p> : (
        <ul className="hl" ref={ref}>
          {news.map((n) => (
            <li key={n.id}>
              <a href={`/news/${n.id}`} onClick={homeClick('news_card', 'item')}><NewsTag c={n.category} /><span className="hl-co">{n.outlet}</span><span className="hl-t">{n.title}</span></a>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

export default function Home() {
  const { me, state } = useStore()
  const guard = useGuard()
  const write = <a className="btn btn-primary hide-mobile" href="/board/new" onClick={(e) => { e.preventDefault(); if (guard('profile', '/board/new', undefined, 'post_write')) navigate('/board/new') }}><Icon name="pen" />글쓰기</a>
  return (
    <>
      {state === 'guest' && <Hero />}
      <div className="container page home-page">
        {/* 프로필 등록 전에는 부를 이름이 없어서 인사말을 빼요 */}
        {state !== 'guest' && (
          <div className={`greet${state === 'noprofile' ? ' hide-mobile' : ''}`}>
            {state !== 'noprofile' && <h1>{displayName(me)}님, 오늘은 누구랑 이야기해 볼까요?</h1>}
            {state === 'noprofile'
              ? <div className="write-row"><span className="hint"><Icon name="lock" size="sm" />프로필 등록 후 쓸 수 있어요</span>{write}</div>
              : state !== 'pending' && write}
          </div>
        )}
        <div className="home-cards"><BoardCard /><JobCard /><NewsCard /></div>
      </div>
    </>
  )
}
