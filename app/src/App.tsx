import { useEffect, useLayoutEffect, type ReactNode } from 'react'
import { DemoSwitcher, ProtoBand } from './components/DemoBar'
import { Footer, Header } from './components/Layout'
import { replace, useRoute, match, type Route } from './lib/router'
import { useAnalyticsPageView, useAnalyticsPager } from './lib/useAnalyticsIdentity'
import { useStore } from './store/AppStore'
import { SIGNUP_KEY } from './store/AppStore'
import { isConvertedToStudent } from './store/selectors'
import Admin from './pages/Admin'
import { Login, Signup } from './pages/Auth'
import Board from './pages/Board'
import { JobDetail, NewsDetail } from './pages/FeedDetail'
import { Jobs, News } from './pages/Feeds'
import Home from './pages/Home'
import { Members } from './pages/Members'
import MyPage from './pages/MyPage'
import Withdrawal from './pages/Withdrawal'
import PostPage from './pages/Post'
import ProfileForm from './pages/ProfileForm'
import { NotFound, Privacy, PrivacyArchive20261221, Terms } from './pages/Static'
import Write from './pages/Write'

// IA 7절 주소 규칙 표예요. 위에서부터 맞는 것 하나를 골라요.

interface Screen { title: string; el: ReactNode }

function resolve(route: Route, isAdmin: boolean, userId?: string): Screen {
  const { path } = route
  const m = (p: string) => match(p, path)
  let x: Record<string, string> | null

  if (path === '/') return { title: '아하', el: <Home /> }
  if (path === '/login') return { title: '로그인', el: <Login route={route} /> }
  if (path === '/signup') return { title: '가입 동의', el: <Signup route={route} /> }
  if (path === '/onboarding/profile') return { title: '프로필 등록', el: <ProfileForm key={userId} route={route} mode="create" /> }
  if (path === '/board') return { title: '게시판', el: <Board route={route} /> }
  if (path === '/board/new') return { title: '글쓰기', el: <Write key={`new-${route.query.get('category') ?? ''}-${route.query.get('as') ?? ''}`} route={route} /> }
  if ((x = m('/board/:id/edit'))) return { title: '글 수정', el: <Write key={x.id} route={route} editId={x.id} /> }
  if ((x = m('/board/:id'))) return { title: '게시글', el: <PostPage key={x.id} id={x.id} /> }
  if (path === '/members') return { title: '수강생', el: <Members route={route} /> }
  if (path === '/jobs') return { title: '채용공고', el: <Jobs /> }
  // 브라우저 탭 제목에 회사·글 제목을 넣지 않아요 (IA 7절)
  if ((x = m('/jobs/:id'))) return { title: '채용공고', el: <JobDetail key={x.id} id={x.id} /> }
  if (path === '/news') return { title: '소식', el: <News route={route} /> }
  if ((x = m('/news/:id'))) return { title: '소식', el: <NewsDetail key={x.id} id={x.id} /> }
  if (path === '/me/profile/edit') return { title: '프로필 수정', el: <ProfileForm key={userId} route={route} mode="edit" /> }
  if (path === '/me/withdraw') return { title: '회원 탈퇴', el: <Withdrawal /> }
  if (['/me', '/me/profile', '/me/scraps', '/me/scraps/jobs', '/me/scraps/news', '/me/activity'].includes(path)) return { title: '마이페이지', el: <MyPage path={path} /> }
  if (path === '/privacy') return { title: '개인정보 처리방침', el: <Privacy /> }
  if (path === '/privacy/2026-12-21') return { title: '개인정보 처리방침 (이전 버전)', el: <PrivacyArchive20261221 /> }
  if (path === '/terms') return { title: '이용약관', el: <Terms /> }
  if (path === '/admin' || path.startsWith('/admin/')) {
    // 관리자가 아니면 관리자 화면이 있다는 것도 드러내지 않아요 → 404
    const known = ['/admin', '/admin/jobs', '/admin/jobs/new', '/admin/news', '/admin/news/new', '/admin/posts', '/admin/notices', '/admin/approvals', '/admin/users'].includes(path)
    const edit = m('/admin/jobs/:id/edit') ?? m('/admin/news/:id/edit')
    if (isAdmin && (known || edit)) return { title: '관리자', el: <Admin path={path} id={edit?.id} focus={route.query.get('focus') ?? undefined} /> }
  }
  return { title: '페이지를 찾을 수 없어요', el: <NotFound /> }
}

const BEFORE_CONSENT = ['/signup', '/terms', '/privacy', '/privacy/2026-12-21']
/** 가입 동의·승인 결과에 따라 보내는 곳(2.6절 변경 상자 9·10번)
 *  - 동의 전(구글 계정만 고름): 처리방침·약관 말고 어느 주소를 열어도 가입 동의 화면으로
 *  - 거절: 회원 구분을 다시 고르는 화면(가입 동의 화면)으로. 약관·처리방침은 볼 수 있어요
 *  - 수강생으로 바꿔 승인: "수강생으로 가입됐어요" 안내가 있는 수강생 프로필 등록으로(탭마다 한 번) */
const CONVERTED_KEY = 'aha:converted-shown'
function useApprovalRedirect(path: string, href: string) {
  const { me } = useStore()
  const rejected = me?.approval === 'rejected'
  const converted = isConvertedToStudent(me)
  const signingUp = !me && sessionStorage.getItem(SIGNUP_KEY) === '1'
  useEffect(() => {
    if ((rejected || signingUp) && !BEFORE_CONSENT.includes(path)) replace('/signup')
    else if (converted && path !== '/onboarding/profile' && sessionStorage.getItem(CONVERTED_KEY) !== me?.id) {
      sessionStorage.setItem(CONVERTED_KEY, me?.id ?? '')
      replace(`/onboarding/profile?next=${encodeURIComponent(href)}`)
    }
  }, [rejected, signingUp, converted, path]) // eslint-disable-line react-hooks/exhaustive-deps
}

export default function App() {
  const route = useRoute()
  const { me, mode } = useStore()
  useApprovalRedirect(route.path, route.href)
  const screen = resolve(route, !!me?.isAdmin, me?.id)
  const home = mode === 'live' ? '아하' : '아하 · 데모' // 실제 모드는 "데모"을 붙이지 않아요(LIVE-PLAN 5.2절)
  useLayoutEffect(() => { document.title = screen.title === '아하' ? home : `${screen.title} | 아하` }, [screen.title, home])
  useAnalyticsPageView(route.href) // 제목 갱신 뒤에 보내야 page_title이 맞아요(이용 통계, 실제 모드에서만 켜져요)
  useAnalyticsPager() // 목록의 쪽 이동(list_page_change)

  return (
    <>
      <a className="sr-only" href="#main" onClick={(e) => { e.preventDefault(); document.getElementById('main')?.focus() }}>본문으로 건너뛰기</a>
      {mode === 'demo' && <ProtoBand />}
      {mode === 'live' && import.meta.env.VITE_APP_ENV === 'preview' && <div className="proto-band" role="status">개발계 환경 · 운영과 분리된 테스트 데이터예요.</div>}
      <Header path={route.path} />
      <main id="main" tabIndex={-1} style={{ outline: 'none' }}>{screen.el}</main>
      <Footer />
      <DemoSwitcher />
    </>
  )
}
