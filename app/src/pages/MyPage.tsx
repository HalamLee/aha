import { useEffect, type ReactNode } from 'react'
import { Avatar, CatTag, Dday, DomainTag, Empty, NewsTag } from '../components/bits'
import { Icon } from '../components/Icon'
import { useLogout } from '../components/Layout'
import { MemberCard } from '../components/MemberCard'
import { useUi } from '../components/Ui'
import { track } from '../lib/analytics'
import { replace } from '../lib/router'
import { listDate } from '../lib/time'
import { useStore } from '../store/AppStore'
import { authorName } from '../store/selectors'

// SCR-MY-01 마이페이지 (MY-01, P1: MY-03 채용 스크랩 · MY-04 내가 쓴 글·댓글)

type Tab = 'posts' | 'jobs' | 'news' | 'mine'

const TAB_LABEL: Record<Tab, string> = { posts: '스크랩한 글', jobs: '스크랩한 채용공고', news: '스크랩한 소식', mine: '내가 쓴 글·댓글' }
const TAB_PATH: Record<Tab, string> = { posts: '/me/scraps', jobs: '/me/scraps/jobs', news: '/me/scraps/news', mine: '/me/activity' }

export default function MyPage({ path }: { path: string }) {
  const { db, me, state, act } = useStore()
  const ui = useUi()
  const logout = useLogout()
  const tab: Tab = path === '/me/scraps/jobs' ? 'jobs' : path === '/me/scraps/news' ? 'news' : path === '/me/activity' ? 'mine' : 'posts'

  useEffect(() => {
    if (state === 'guest') replace(`/login?next=${encodeURIComponent(path)}`)
    else if (state === 'noprofile' || (state === 'pending' && !me?.profile)) replace(`/onboarding/profile?next=${encodeURIComponent(path)}`)
  }, [state, path, me?.profile])
  if (!me?.profile) return null

  const myScraps = db.scraps.filter((s) => s.userId === me.id).sort((a, b) => b.at.localeCompare(a.at))
  const postScraps = myScraps.filter((s) => s.type === 'post').map((s) => db.posts.find((p) => p.id === s.targetId)).filter((p) => p && !p.deletedAt)
  // 채용·소식은 숨김·삭제돼도 스크랩할 때 저장해 둔 정보(saved)로 남아요(SPEC JOB-03·NEWS-04). 이때는 상세가 열리지 않아 [원문 보기]만 있어요
  const jobScraps = myScraps.filter((s) => s.type === 'job')
    .map((s) => ({ s, job: db.jobs.find((j) => j.id === s.targetId && !j.hidden && !j.deletedAt) }))
    .filter(({ s, job }) => job || s.saved)
  const newsScraps = myScraps.filter((s) => s.type === 'news')
    .map((s) => ({ s, news: db.news.find((n) => n.id === s.targetId && !n.hidden && !n.deletedAt) }))
    .filter(({ s, news }) => news || s.saved)
  const myPosts = db.posts.filter((p) => p.authorId === me.id && !p.deletedAt).sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  const myComments = db.comments.filter((c) => c.authorId === me.id && !c.deletedAt).sort((a, b) => b.createdAt.localeCompare(a.createdAt))

  const unscrap = (type: 'post' | 'job' | 'news', id: string) => {
    act.setScrap(type, id, false).then(() => track('scrap_remove', { target_type: type, target_id: id, post_category: type === 'post' ? db.posts.find((p) => p.id === id)?.category : undefined, source: 'my_page' }), () => {})
    ui.toast('스크랩을 해제했어요')
  }
  const tabLink = (t: Tab, label: string, extra: ReactNode) => (
    <a href={`${TAB_PATH[t]}`} aria-current={tab === t ? 'page' : undefined}>{label} {extra}</a>
  )

  return (
    <div className={`container page my-page ${path === '/me' ? 'my-root' : 'my-sub'}${path === '/me/profile' ? ' my-profile' : ''}`}>
      {path !== '/me' && <a className="my-back" href="/me"><Icon name="chevron-left" size="sm" />마이페이지</a>}
      <div className="page-head"><div><h1 className="my-desktop-title">마이페이지</h1><h1 className="my-mobile-title">{path === '/me' ? '마이페이지' : path === '/me/profile' ? '내 프로필' : TAB_LABEL[tab]}</h1></div></div>
      {path === '/me' && <div className="my-mobile-home">
        <div className="my-summary"><Avatar user={me} size="lg" /><div><strong>{me.profile.name}</strong><a href="/me/profile">내 프로필 보기<Icon name="chevron-right" size="sm" /></a></div></div>
        {state === 'pending' && <p className="my-pending">관리자 승인을 기다리고 있어요. 프로필은 미리 고쳐 둘 수 있어요.</p>}
        <nav className="my-menu" aria-label="마이페이지 메뉴">
          <a href="/me/profile/edit"><Icon name="pen" size="sm" /><span>프로필 수정</span><Icon name="chevron-right" size="sm" /></a>
          <a href="/me/withdraw"><Icon name="logout" size="sm" /><span>회원 탈퇴</span><Icon name="chevron-right" size="sm" /></a>
          {state !== 'pending' && (['posts', 'jobs', 'news', 'mine'] as Tab[]).map((t) => <a key={t} href={`${TAB_PATH[t]}`}><Icon name={t === 'jobs' ? 'briefcase' : t === 'news' ? 'news' : t === 'mine' ? 'message' : 'bookmark'} size="sm" /><span>{TAB_LABEL[t]}</span><span className="cnt">{t === 'posts' ? postScraps.length : t === 'jobs' ? jobScraps.length : t === 'news' ? newsScraps.length : myPosts.length + myComments.length}</span><Icon name="chevron-right" size="sm" /></a>)}
        </nav>
        <button className="btn btn-ghost my-mobile-logout" onClick={logout}><Icon name="logout" size="sm" />로그아웃</button>
      </div>}
      <div className="my">
        <aside className="my-side">
          <MemberCard user={me} mine />
          <p className="cap"><Icon name="eye" size="sm" />이 정보는 프로필을 등록한 수강생에게 보여요.</p>
          <div className="side-actions">
            <a className="btn btn-secondary" href="/me/profile/edit"><Icon name="pen" size="sm" />프로필 수정</a>
            <button className="btn btn-ghost" onClick={logout}><Icon name="logout" size="sm" />로그아웃</button>
          </div>
        </aside>
        {state === 'pending' ? (
          <section className="my-content">
            <div className="prompt-banner">
              <span className="pb-icon"><Icon name="lock" /></span>
              <div className="pb-text"><strong>관리자 승인을 기다리고 있어요</strong><span>승인되면 글쓰기·댓글·수강생·채용이 열려요. 그동안 프로필은 미리 고쳐 둘 수 있어요.</span></div>
            </div>
          </section>
        ) : <section className="my-content">
          <nav className="tabs" aria-label="마이페이지 탭">
            {tabLink('posts', '스크랩한 글', <span className="cnt">{postScraps.length}</span>)}
            {tabLink('jobs', '스크랩한 채용공고', <span className="cnt">{jobScraps.length}</span>)}
            {tabLink('news', '스크랩한 소식', <span className="cnt">{newsScraps.length}</span>)}
            {tabLink('mine', '내가 쓴 글·댓글', <span className="cnt">{myPosts.length + myComments.length}</span>)}
          </nav>
          {tab === 'posts' && (postScraps.length ? (
            <ul className="scrap-list">
              {postScraps.map((p) => p && (
                <li key={p.id}><CatTag c={p.category} />
                  <div className="t"><a href={`/board/${p.id}`}>{p.title}</a><span>{authorName(db, p)} · {listDate(p.createdAt)}</span></div>
                  <button className="btn btn-ghost btn-sm" aria-label="스크랩 해제" onClick={() => unscrap('post', p.id)}><Icon name="bookmark" size="sm" />해제</button>
                </li>
              ))}
            </ul>
          ) : <Empty icon="bookmark" title="아직 스크랩한 글이 없어요" desc="게시판에서 책갈피를 눌러 보세요. 나중에 다시 볼 글이 여기 모여요." action={<a className="btn btn-primary" href="/board">게시판 가기</a>} />)}
          {tab === 'jobs' && (jobScraps.length ? (
            <ul className="scrap-list">
              {jobScraps.map(({ s, job: j }) => {
                const url = j?.url ?? s.saved?.url
                return (
                <li key={s.targetId}>
                  {j ? <Dday deadline={j.deadline} closed={j.recruitClosed} /> : <Dday deadline={s.saved?.deadline} closed />}
                  <div className="t">
                    {j ? <a href={`/jobs/${j.id}`}>{j.title}</a> : <a href={s.saved?.url} target="_blank" rel="noopener noreferrer">{s.saved?.title}</a>}
                    <span>{j ? j.company : `${s.saved?.company ?? ''} · 마감된 공고`}</span>
                    <DomainTag domain={j?.domain} />
                  </div>
                  {url && <a className="btn btn-secondary btn-sm" href={url} target="_blank" rel="noopener noreferrer" onClick={() => track('job_click', { job_id: s.targetId, click_location: 'my_scraps' })}>원문 보기<Icon name="external" size="sm" /></a>}
                  <button className="btn btn-ghost btn-sm" aria-label="스크랩 해제" onClick={() => unscrap('job', s.targetId)}><Icon name="bookmark" size="sm" />해제</button>
                </li>
                )
              })}
            </ul>
          ) : <Empty icon="briefcase" title="아직 스크랩한 공고가 없어요" desc="채용공고 목록에서 책갈피를 눌러 보세요." action={<a className="btn btn-primary" href="/jobs">채용공고 보기</a>} />)}
          {tab === 'news' && (newsScraps.length ? (
            <ul className="scrap-list">
              {newsScraps.map(({ s, news: n }) => (
                <li key={s.targetId}>
                  {n ? <NewsTag c={n.category} /> : s.saved?.category && <NewsTag c={s.saved.category} />}
                  <div className="t">
                    {n ? <a href={`/news/${n.id}`}>{n.title}</a> : <a href={s.saved?.url} target="_blank" rel="noopener noreferrer">{s.saved?.title}</a>}
                    <span>{n ? `${n.outlet} · ${listDate(n.publishedAt)}` : `${s.saved?.outlet ?? ''}${s.saved?.publishedAt ? ` · ${listDate(s.saved.publishedAt)}` : ''} · 내려간 소식`}</span>
                  </div>
                  {!n && s.saved?.url && <a className="btn btn-secondary btn-sm" href={s.saved.url} target="_blank" rel="noopener noreferrer" onClick={() => track('news_click', { news_id: s.targetId, news_category: s.saved?.category, click_location: 'my_scraps' })}>원문 보기<Icon name="external" size="sm" /></a>}
                  <button className="btn btn-ghost btn-sm" aria-label="스크랩 해제" onClick={() => unscrap('news', s.targetId)}><Icon name="bookmark" size="sm" />해제</button>
                </li>
              ))}
            </ul>
          ) : <Empty icon="news" title="아직 스크랩한 소식이 없어요" desc="소식 상세에서 스크랩을 눌러 보세요." action={<a className="btn btn-primary" href="/news">소식 보기</a>} />)}
          {tab === 'mine' && (myPosts.length + myComments.length ? (
            // 내가 쓴 익명 글이 화면 녹화(Clarity)에 남지 않게 가려요(AHA-76)
            <ul className="scrap-list" data-clarity-mask="true">
              {myPosts.map((p) => (
                <li key={p.id}><CatTag c={p.category} /><div className="t"><a href={`/board/${p.id}`}>{p.title}</a><span>글 · {listDate(p.createdAt)}</span></div></li>
              ))}
              {myComments.map((c) => {
                const post = db.posts.find((p) => p.id === c.postId)
                if (!post || post.deletedAt) return null
                return <li key={c.id}><span className="tag tag-outline">댓글</span><div className="t"><a href={`/board/${post.id}`}>{c.body}</a><span>{post.title} · {listDate(c.createdAt)}</span></div></li>
              })}
            </ul>
          ) : <Empty icon="pen" title="아직 쓴 글이 없어요" desc="게시판에 첫 글을 남겨 보세요." action={<a className="btn btn-primary" href="/board/new">글쓰기</a>} />)}
        </section>}
      </div>
    </div>
  )
}
