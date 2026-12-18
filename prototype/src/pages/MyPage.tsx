import { useEffect, type ReactNode } from 'react'
import { CatTag, Dday, Empty, NewsTag } from '../components/bits'
import { Icon } from '../components/Icon'
import { useLogout } from '../components/Layout'
import { MemberCard } from '../components/MemberCard'
import { useUi } from '../components/Ui'
import { replace } from '../lib/router'
import { listDate } from '../lib/time'
import { useStore } from '../store/AppStore'
import { toggleScrap } from '../store/actions'
import { displayName, userById } from '../store/selectors'

// SCR-MY-01 마이페이지 (MY-01, P1: MY-03 채용 스크랩 · MY-04 내가 쓴 글·댓글)

type Tab = 'posts' | 'jobs' | 'news' | 'mine'

const TAB_PATH: Record<Tab, string> = { posts: '/me/scraps', jobs: '/me/scraps/jobs', news: '/me/scraps/news', mine: '/me/activity' }

export default function MyPage({ path }: { path: string }) {
  const { db, me, state, update } = useStore()
  const ui = useUi()
  const logout = useLogout()
  const tab: Tab = path === '/me/scraps/jobs' ? 'jobs' : path === '/me/scraps/news' ? 'news' : path === '/me/activity' ? 'mine' : 'posts'

  useEffect(() => {
    if (state === 'guest') replace(`/login?next=${encodeURIComponent(path)}`)
    else if (state === 'noprofile') replace(`/onboarding/profile?next=${encodeURIComponent(path)}`)
  }, [state, path])
  if (!me?.profile) return null

  const myScraps = db.scraps.filter((s) => s.userId === me.id).sort((a, b) => b.at.localeCompare(a.at))
  const postScraps = myScraps.filter((s) => s.type === 'post').map((s) => db.posts.find((p) => p.id === s.targetId)).filter((p) => p && !p.deletedAt)
  const jobScraps = myScraps.filter((s) => s.type === 'job').map((s) => db.jobs.find((j) => j.id === s.targetId)).filter((j) => j && !j.hidden && !j.deletedAt)
  const newsScraps = myScraps.filter((s) => s.type === 'news').map((s) => db.news.find((n) => n.id === s.targetId)).filter((n) => n && !n.hidden && !n.deletedAt)
  const myPosts = db.posts.filter((p) => p.authorId === me.id && !p.deletedAt).sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  const myComments = db.comments.filter((c) => c.authorId === me.id && !c.deletedAt).sort((a, b) => b.createdAt.localeCompare(a.createdAt))

  const unscrap = (type: 'post' | 'job' | 'news', id: string) => { update((d) => toggleScrap(d, me.id, type, id)[0]); ui.toast('스크랩을 해제했어요') }
  const tabLink = (t: Tab, label: string, extra: ReactNode) => (
    <a href={`#${TAB_PATH[t]}`} aria-current={tab === t ? 'page' : undefined}>{label} {extra}</a>
  )

  return (
    <div className="container page">
      <div className="page-head"><div><h1>마이페이지</h1></div></div>
      <div className="my">
        <aside className="my-side">
          <MemberCard user={me} mine />
          <p className="cap"><Icon name="eye" size="sm" />이 정보는 프로필을 등록한 수강생에게 보여요.</p>
          <div className="side-actions">
            <a className="btn btn-secondary" href="#/me/profile/edit"><Icon name="pen" size="sm" />프로필 수정</a>
            <button className="btn btn-ghost" onClick={logout}><Icon name="logout" size="sm" />로그아웃</button>
          </div>
        </aside>
        <section>
          <nav className="tabs" aria-label="마이페이지 탭">
            {tabLink('posts', '스크랩한 글', <span className="cnt">{postScraps.length}</span>)}
            {tabLink('jobs', '스크랩한 채용 공고', <span className="cnt">{jobScraps.length}</span>)}
            {tabLink('news', '스크랩한 소식', <span className="cnt">{newsScraps.length}</span>)}
            {tabLink('mine', '내가 쓴 글·댓글', <span className="cnt">{myPosts.length + myComments.length}</span>)}
          </nav>
          {tab === 'posts' && (postScraps.length ? (
            <ul className="scrap-list">
              {postScraps.map((p) => p && (
                <li key={p.id}><CatTag c={p.category} />
                  <div className="t"><a href={`#/board/${p.id}`}>{p.title}</a><span>{displayName(userById(db, p.authorId))} · {listDate(p.createdAt)}</span></div>
                  <button className="btn btn-ghost btn-sm" aria-label="스크랩 해제" onClick={() => unscrap('post', p.id)}><Icon name="bookmark" size="sm" />해제</button>
                </li>
              ))}
            </ul>
          ) : <Empty icon="bookmark" title="아직 스크랩한 글이 없어요" desc="게시판에서 책갈피를 눌러 보세요. 나중에 다시 볼 글이 여기 모여요." action={<a className="btn btn-primary" href="#/board">게시판 가기</a>} />)}
          {tab === 'jobs' && (jobScraps.length ? (
            <ul className="scrap-list">
              {jobScraps.map((j) => j && (
                <li key={j.id}><Dday deadline={j.deadline} closed={j.recruitClosed} />
                  <div className="t"><a href={`#/jobs/${j.id}`}>{j.title}</a><span>{j.company}</span></div>
                  <button className="btn btn-ghost btn-sm" aria-label="스크랩 해제" onClick={() => unscrap('job', j.id)}><Icon name="bookmark" size="sm" />해제</button>
                </li>
              ))}
            </ul>
          ) : <Empty icon="briefcase" title="아직 스크랩한 공고가 없어요" desc="채용 목록에서 책갈피를 눌러 보세요." action={<a className="btn btn-primary" href="#/jobs">채용 보기</a>} />)}
          {tab === 'news' && (newsScraps.length ? (
            <ul className="scrap-list">
              {newsScraps.map((n) => n && (
                <li key={n.id}><NewsTag c={n.category} />
                  <div className="t"><a href={`#/news/${n.id}`}>{n.title}</a><span>{n.outlet} · {listDate(n.publishedAt)}</span></div>
                  <button className="btn btn-ghost btn-sm" aria-label="스크랩 해제" onClick={() => unscrap('news', n.id)}><Icon name="bookmark" size="sm" />해제</button>
                </li>
              ))}
            </ul>
          ) : <Empty icon="news" title="아직 스크랩한 소식이 없어요" desc="소식 상세에서 스크랩을 눌러 보세요." action={<a className="btn btn-primary" href="#/news">소식 보기</a>} />)}
          {tab === 'mine' && (myPosts.length + myComments.length ? (
            <ul className="scrap-list">
              {myPosts.map((p) => (
                <li key={p.id}><CatTag c={p.category} /><div className="t"><a href={`#/board/${p.id}`}>{p.title}</a><span>글 · {listDate(p.createdAt)}</span></div></li>
              ))}
              {myComments.map((c) => {
                const post = db.posts.find((p) => p.id === c.postId)
                if (!post || post.deletedAt) return null
                return <li key={c.id}><span className="tag tag-outline">댓글</span><div className="t"><a href={`#/board/${post.id}`}>{c.body}</a><span>{post.title} · {listDate(c.createdAt)}</span></div></li>
              })}
            </ul>
          ) : <Empty icon="pen" title="아직 쓴 글이 없어요" desc="게시판에 첫 글을 남겨 보세요." action={<a className="btn btn-primary" href="#/board/new">글쓰기</a>} />)}
        </section>
      </div>
    </div>
  )
}
