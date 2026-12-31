// 이용 통계(GA4 + Amplitude) 한 곳에서 보내기 — LIVE-PLAN 5.5절, docs/ANALYTICS.md
//
// 화면 코드는 이 파일의 track·pageView·identify·reset만 불러요. 같은 이름·같은 속성을 두 도구에 동시에 보내요.
// - 켜지는 조건(셋 다): VITE_APP_MODE === 'live' && VITE_ANALYTICS_ENABLED === 'true' && 키(VITE_GA4_ID·VITE_AMPLITUDE_KEY) 둘 다 있음.
//   하나라도 아니면 아무 일도 하지 않아요. gtag.js도 Amplitude SDK도 불러오지 않아요(데모·미리보기 배포).
// - 개인정보: 아래 허용 목록에 없는 속성 이름은 버려요. 값은 코드 값만(길이 자름, 이메일 모양 글자는 버림).
// - 사용자 ID는 내부 회원 ID만. 이름·이메일·구글 ID는 어디로도 보내지 않아요.
import { isAnonCategory } from './anon'
import { match } from './router'
import type { LiveProfile, LiveStudentProfile, Me } from '../live/contract'

// ── 켜기 조건 ────────────────────────────────────────────
// Clarity(화면 녹화·히트맵)도 같은 조건에 더해 VITE_CLARITY_ID가 있을 때만 켜져요(ANALYTICS 4.7절).
// import.meta.env.VITE_*는 빌드 때 글자 그대로 바뀌어요. 데모 빌드에서는 조건이 항상 거짓이라 아래 코드가 쓰이지 않아요.
// 모듈이 불러와질 때 한 번 읽어요(테스트는 모듈을 새로 불러와 바꿔요). 데모 빌드에서는 ENABLED가 거짓 상수라 빌드가 아래 코드를 통째로 지워요.
const ENV = {
  mode: import.meta.env.VITE_APP_MODE as string | undefined,
  flag: import.meta.env.VITE_ANALYTICS_ENABLED as string | undefined,
  ga4Id: ((import.meta.env.VITE_GA4_ID as string | undefined) ?? '').trim(),
  ampKey: ((import.meta.env.VITE_AMPLITUDE_KEY as string | undefined) ?? '').trim(),
  // Microsoft Clarity 프로젝트 ID(없으면 Clarity만 꺼요. GA4·Amplitude는 그대로예요). 모양이 다르면 스크립트 주소에 넣지 않아요
  clarityId: ((import.meta.env.VITE_CLARITY_ID as string | undefined) ?? '').trim(),
  appEnv: import.meta.env.VITE_APP_ENV as string | undefined,
}
const ENABLED = import.meta.env.VITE_APP_MODE === 'live' && ENV.flag === 'true' && !!ENV.ga4Id && !!ENV.ampKey

// 해시 앞 ?analytics=off가 있는 URL에서만 수집 중지. 브라우저 저장값은 사용하지 않아요.
const QA_URL = new URLSearchParams(window.location.search).get('analytics') === 'off'
// 운영 분석은 정식 주소에서만 보내고, 별도 배포 주소·별칭에서는 보내지 않아요.
export const analyticsEnabled = (): boolean => ENABLED && !QA_URL &&
  (ENV.appEnv !== 'production' || window.location.hostname === 'aha-sesac.vercel.app')

// ── 속성 허용 목록 (ANALYTICS 3·4·5절) ───────────────────
// 이름·이메일·구글 ID·사진 주소·상태 메시지·성별·거주지·글 제목·본문·댓글·알림 문구·검색어는 여기에 없어요.
// 새 속성이 필요하면 ANALYTICS.md에 먼저 적고 여기에 더해요.
const EVENT_PROPS: ReadonlySet<string> = new Set([
  // 3절 공통
  'screen_id', 'user_state', 'app_env',
  // 4.1 방문·가입·로그인
  'page_path', 'page_title', 'entry_point', 'method', 'user_type', 'requested_type', 'gate_type', 'trigger', 'scrap_target', 'error_type',
  // 4.2 프로필·수강생
  'purpose', 'prev_job_count', 'target_job_count', 'optional_filled_count', 'result', 'context', 'changed_fields',
  'entry', 'is_focus', 'depth_pct', 'card_count', 'is_own', 'card_kind',
  // 4.3 게시판
  'post_category', 'post_id', 'source', 'is_own_content', 'author_is_admin', 'title_length', 'body_length', 'has_link', 'as_admin',
  'deleted_by', 'comment_count', 'is_reply', 'is_on_own_post', 'post_author_is_admin', 'has_replies', 'target_type',
  'search_target', 'term_length', 'result_count',
  // 4.4 스크랩·채용·소식·홈
  'target_id', 'job_id', 'job_role', 'career_level', 'job_domain', 'is_closed', 'has_body', 'job_platform', 'link_platform',
  'click_location', 'news_id', 'news_category', 'news_platform', 'content_type', 'content_id', 'is_expanded',
  'list_type', 'page', 'job_domains', 'domain_count', 'job_regions', 'region_count', 'action', 'section',
  // 4.6 머문 시간
  'duration_sec',
  // 4.4.1 알림센터
  'notif_type', 'deadline_stage', 'was_unread', 'list_filter', 'unread_count', 'has_unread',
])

const USER_PROPS: ReadonlySet<string> = new Set([
  'is_admin', 'has_profile', 'user_type', 'purpose', 'prev_job_main', 'target_job_main', 'prev_domain_main',
  'target_domain_main', 'prev_jobs', 'target_jobs', 'prev_domains', 'target_domains', 'cohort', 'signup_date',
])
// GA4는 배열 사용자 속성을 못 받아요(ANALYTICS 5절). 이 속성은 Amplitude로만 보내요.
const AMPLITUDE_ONLY_USER_PROPS: ReadonlySet<string> = new Set(['prev_jobs', 'target_jobs', 'prev_domains', 'target_domains'])

const EVENT_VALUE_MAX = 100 // ANALYTICS 2절: 속성 값 100자
const USER_VALUE_MAX = 36 // 사용자 속성 값 36자
const ARRAY_MAX = 20
const EMAIL_LIKE = /\S+@\S+\.\S+/
// GA4가 막는 이름(ANALYTICS 2절)
const RESERVED_EVENT = /^(ga_|google_|firebase_)|^(session_start|first_visit|user_engagement)$/
const EVENT_NAME = /^[a-z][a-z0-9_]{0,39}$/

type Scalar = string | number | boolean
export type PropValue = Scalar | Scalar[] | null | undefined
export type Props = Record<string, PropValue>
type Clean = Record<string, Scalar | Scalar[]>

function cleanScalar(v: unknown, max: number): Scalar | undefined {
  if (typeof v === 'boolean') return v
  if (typeof v === 'number') return Number.isFinite(v) ? v : undefined
  if (typeof v === 'string') return EMAIL_LIKE.test(v) ? undefined : v.slice(0, max)
  return undefined
}

function sanitize(props: Props | undefined, allowed: ReadonlySet<string>, max: number): Clean {
  const out: Clean = {}
  if (!props) return out
  for (const [k, v] of Object.entries(props)) {
    if (!allowed.has(k)) continue
    if (Array.isArray(v)) {
      const arr = v.slice(0, ARRAY_MAX).map(x => cleanScalar(x, max)).filter((x): x is Scalar => x !== undefined)
      out[k] = arr
      continue
    }
    const s = cleanScalar(v, max)
    if (s !== undefined) out[k] = s
  }
  return out
}

/** 테스트와 호출하는 쪽 점검용: 허용 목록만 남긴 이벤트 속성 */
export function cleanEventProps(p?: Props) {
  const out = sanitize(p, EVENT_PROPS, EVENT_VALUE_MAX)
  // 익명·문의/건의는 글 번호를 보내지 않아요. 회원 ID별 이벤트와 합치면 작성자가 드러나요(AHA-76)
  if (isAnonCategory(out.post_category)) { delete out.post_id; delete out.target_id }
  return out
}
export const cleanUserProps = (p?: Props) => sanitize(p, USER_PROPS, USER_VALUE_MAX)

// ── 주소 → 화면 ID (IA 3절) ──────────────────────────────
const SCREENS: ReadonlyArray<readonly [string, string]> = [
  ['/', 'SCR-HOME-01'],
  ['/login', 'SCR-AUTH-01'],
  ['/signup', 'SCR-AUTH-02'],
  ['/onboarding/profile', 'SCR-PROF-01'],
  ['/board', 'SCR-BOARD-01'],
  ['/board/new', 'SCR-BOARD-03'],
  ['/board/:id/edit', 'SCR-BOARD-04'],
  ['/board/:id', 'SCR-BOARD-02'],
  ['/members', 'SCR-MEM-01'],
  ['/jobs', 'SCR-JOB-01'],
  ['/jobs/:id', 'SCR-JOB-02'],
  ['/news', 'SCR-NEWS-01'],
  ['/news/:id', 'SCR-NEWS-02'],
  ['/me', 'SCR-MY-01'],
  ['/me/profile', 'SCR-MY-01'],
  ['/me/scraps', 'SCR-MY-01'],
  ['/me/scraps/jobs', 'SCR-MY-01'],
  ['/me/scraps/news', 'SCR-MY-01'],
  ['/me/activity', 'SCR-MY-01'],
  ['/me/profile/edit', 'SCR-MY-02'],
  ['/admin', 'SCR-ADMIN-06'],
  ['/admin/jobs', 'SCR-ADMIN-01'],
  ['/admin/jobs/new', 'SCR-ADMIN-02'],
  ['/admin/jobs/:id/edit', 'SCR-ADMIN-02'],
  ['/admin/news', 'SCR-ADMIN-03'],
  ['/admin/news/new', 'SCR-ADMIN-04'],
  ['/admin/news/:id/edit', 'SCR-ADMIN-04'],
  ['/admin/users', 'SCR-ADMIN-05'],
  ['/admin/posts', 'SCR-ADMIN-09'],
  ['/admin/notices', 'SCR-ADMIN-07'],
  ['/admin/approvals', 'SCR-ADMIN-08'],
  ['/privacy', 'SCR-ETC-01'],
  ['/terms', 'SCR-ETC-02'],
]

/** "/board/p14?x=1" 같은 해시 주소에서 IA 화면 ID를 찾아요. 모르는 주소는 SCR-ETC-03(찾을 수 없음) */
export function screenIdOf(href: string): string {
  const path = href.split('?')[0] || '/'
  for (const [pattern, id] of SCREENS) if (match(pattern, path)) return id
  return 'SCR-ETC-03'
}

// ── 상태 ─────────────────────────────────────────────────
type UserState = 'guest' | 'no_profile' | 'pending' | 'member'
interface GtagFn { (...args: unknown[]): void }
interface ClarityFn { (...args: unknown[]): void; q?: unknown[] }
type Amp = typeof import('@amplitude/analytics-browser')

let started = false
let ampReady: Promise<Amp | null> = Promise.resolve(null)
let userId: string | null = null
let userState: UserState = 'guest'
let screenId: string | undefined
let prevScreenId: string | undefined
let lastHref: string | undefined
let lastRaw: string | undefined
let hintValue: { v: string; at: number } | undefined
let ga4UserPropKeys: string[] = []

// 어디서 왔는지(source·entry)는 "바로 앞 화면"으로 정해요. 알림·배너·창처럼 화면이 안 바뀌는 입구는 hintEntry로 한 번만 알려요.
const FROM_SCREEN: Record<string, string> = {
  'SCR-HOME-01': 'home_card', 'SCR-BOARD-01': 'board_list', 'SCR-JOB-01': 'jobs_page', 'SCR-NEWS-01': 'news_page', 'SCR-MY-01': 'my_scraps',
}
/** 다음 화면 진입 경로를 한 번 알려 줘요(예: 'notification', 'banner', 'gate'). 화면에서 쓰면 사라져요 */
export function hintEntry(v: string): void { hintValue = { v, at: Date.now() } }
/** 힌트는 3초 안에 쓰이지 않으면 버려요(화면이 안 바뀌어서 오래 남는 것 방지) */
function takeHintValue(): string | undefined {
  const h = hintValue
  hintValue = undefined
  return h && Date.now() - h.at < 3000 ? h.v : undefined
}
/** 글·채용·소식 상세의 source. 알림 힌트 > 바로 앞 화면 > direct */
export function sourceOf(): string {
  const h = takeHintValue()
  return (h === 'notification' ? h : undefined) ?? (prevScreenId && FROM_SCREEN[prevScreenId]) ?? 'direct'
}
/** 프로필 등록 화면 진입 경로(entry_point). 힌트(banner·gate)가 없으면 onboarding */
export function takeHint(fallback: string, allowed: string[]): string {
  const h = takeHintValue()
  return h && allowed.includes(h) ? h : fallback
}
/** 바로 앞 화면 ID(없으면 undefined) */
export const prevScreen = () => prevScreenId
/** 수강생 목록 entry: home / menu / direct */
export function memberEntryOf(): string {
  if (!prevScreenId) return 'direct'
  return prevScreenId === 'SCR-HOME-01' ? 'home' : 'menu'
}

/** 지금 설정된 사용자 ID(없으면 null). 테스트용 */
export const currentUserId = () => userId

/** Amplitude가 불러와진 뒤까지 기다려요. 테스트용 */
export const analyticsReady = async () => { await ampReady }

function gtag(...args: unknown[]) {
  const w = window as unknown as { dataLayer?: unknown[]; gtag?: GtagFn }
  w.gtag?.(...args)
}

function start(): boolean {
  // 빌드 때 글자로 박히는 값이라, 데모 빌드에서는 이 줄 아래(gtag·Amplitude를 불러오는 코드)가 결과물에서 통째로 사라져요
  if (import.meta.env.VITE_APP_MODE !== 'live') return false
  if (!analyticsEnabled()) return false
  if (started) return true
  started = true
  const e = ENV

  // GA4: 패키지 없이 gtag.js를 실행 중에 불러와요. 자동 page_view는 끄고 우리가 직접 보내요.
  const w = window as unknown as { dataLayer?: unknown[]; gtag?: GtagFn }
  w.dataLayer = w.dataLayer ?? []
  w.gtag = function () { w.dataLayer!.push(arguments) } // gtag.js는 Arguments 객체를 기대해요
  const s = document.createElement('script')
  s.async = true
  s.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(e.ga4Id)}`
  document.head.appendChild(s)
  gtag('js', new Date())
  gtag('config', e.ga4Id, { send_page_view: false })
  if (e.clarityId) startClarity(e.clarityId)

  // Amplitude: 자동 수집은 세션만 켜고(페이지뷰·클릭·폼 등은 화면 글자가 섞일 수 있어 끔), IP 수집을 꺼요.
  ampReady = import('@amplitude/analytics-browser').then(amp => {
    amp.init(e.ampKey, undefined, {
      autocapture: {
        sessions: true,
        pageViews: false,
        formInteractions: false,
        fileDownloads: false,
        attribution: false,
        elementInteractions: false,
        frustrationInteractions: false,
        networkTracking: false,
        webVitals: false,
        performanceTracking: false,
        engagedTimeTracking: false,
        pageUrlEnrichment: false,
      },
      trackingOptions: { ipAddress: false },
    })
    return amp
  }).catch(() => null) // 광고 차단 등으로 못 불러와도 화면은 멀쩡해야 해요
  return true
}

const CLARITY_ID = /^[a-z0-9]{6,16}$/i

/**
 * Microsoft Clarity: 클릭·스크롤·마우스 움직임을 화면 녹화·히트맵으로 봐요(ANALYTICS 4.7절).
 * - 실명제 서비스라 화면을 일부러 가리지 않아요(사용자 결정 2026-12-21). 비밀번호 같은 민감 입력란은 Clarity가 기본으로 가려요.
 * - 사용자는 내부 회원 ID로만 구분해요(identify). 이름·이메일은 보내지 않아요.
 */
function startClarity(id: string) {
  if (!CLARITY_ID.test(id) || typeof document === 'undefined') return
  const w = window as unknown as { clarity?: ClarityFn }
  w.clarity = w.clarity ?? function () { (w.clarity!.q = w.clarity!.q ?? []).push(arguments) }
  const s = document.createElement('script')
  s.async = true
  s.src = `https://www.clarity.ms/tag/${id}`
  document.head.appendChild(s)
}

/** Clarity 호출. 아직 안 켜졌거나 꺼져 있으면 아무 일도 하지 않아요 */
function clarity(...args: unknown[]) {
  const w = window as unknown as { clarity?: ClarityFn }
  if (ENV.clarityId && CLARITY_ID.test(ENV.clarityId)) w.clarity?.(...args)
}

function appEnv(): string {
  const v = ENV.appEnv
  return v === 'production' || v === 'preview' || v === 'local' ? v : 'preview'
}


// ── 화면별 머문 시간 (ANALYTICS 4.6절) ───────────────────
// 탭이 보이는 시간만 세요(다른 탭에 가 있거나 창을 내려 둔 시간은 빼요). 화면이 바뀌거나 탭이 숨겨지거나 닫힐 때 그때까지의 시간을 screen_dwell로 보내요.
// 한 화면에서 여러 번 보내질 수 있어서(탭을 떠났다 돌아오면) 화면별 합계는 duration_sec을 더해서 봐요.
const DWELL_CAP_SEC = 1800 // 한 번에 보내는 값의 위쪽 한계(켜 둔 채 자리를 비운 경우를 줄여요)
let dwellMs = 0
let dwellSince: number | null = null
let dwellListening = false

const visible = () => typeof document === 'undefined' || document.visibilityState === 'visible'
function dwellStart() { if (dwellSince === null && visible()) dwellSince = Date.now() }
function dwellStop() {
  if (dwellSince === null) return
  dwellMs += Date.now() - dwellSince
  dwellSince = null
}

/** 상세 화면이면 어떤 글·공고·소식인지(내부 번호만) */
function contentOfScreen(path: string, id: string | undefined): Props {
  const seg = path.split('?')[0]!.split('/')[2]
  if (id === 'SCR-BOARD-02') return { content_type: 'post' }
  if (id === 'SCR-JOB-02') return { content_type: 'job', content_id: seg }
  if (id === 'SCR-NEWS-02') return { content_type: 'news', content_id: seg }
  return {}
}

function flushDwell() {
  dwellStop()
  const sec = Math.round(dwellMs / 1000)
  dwellMs = 0
  if (sec < 1 || !lastHref) return
  track('screen_dwell', { page_path: lastHref, duration_sec: Math.min(sec, DWELL_CAP_SEC), ...contentOfScreen(lastHref, screenId) })
}

function listenDwell() {
  if (dwellListening || typeof document === 'undefined') return
  dwellListening = true
  document.addEventListener('visibilitychange', () => { if (visible()) dwellStart(); else flushDwell() })
  window.addEventListener('pagehide', flushDwell)
}

// ── 내보내는 함수 ─────────────────────────────────────────
/** 이벤트 한 개를 두 도구에 같은 이름·같은 속성으로 보내요. 허용 목록 밖 속성은 버려요 */
export function track(name: string, props?: Props): void {
  if (!analyticsEnabled()) return
  if (!EVENT_NAME.test(name) || RESERVED_EVENT.test(name)) return
  if (!start()) return
  const clean: Clean = {
    ...(screenId ? { screen_id: screenId } : {}),
    user_state: userState,
    app_env: appEnv(),
    ...cleanEventProps(props),
  }
  // GA4는 배열 값을 못 받아서 쉼표로 이어요
  const ga: Record<string, Scalar> = {}
  for (const [k, v] of Object.entries(clean)) ga[k] = Array.isArray(v) ? v.join(',') : v
  gtag('event', name, ga)
  void ampReady.then(amp => { amp?.track(name, clean) })
}

/** 주소에 담긴 검색어(q)를 빼요(로그인·등록 뒤 돌아올 next 안의 것도). 검색어는 보내지 않아요(ANALYTICS 1절) */
function withoutSearch(href: string): string {
  const at = href.indexOf('?')
  if (at < 0) return href
  const query = new URLSearchParams(href.slice(at + 1))
  const next = query.get('next')
  const cleanNext = next && withoutSearch(next)
  if (!query.has('q') && cleanNext === next) return href
  query.delete('q')
  if (cleanNext) query.set('next', cleanNext)
  const rest = query.toString()
  return rest ? `${href.slice(0, at)}?${rest}` : href.slice(0, at)
}

/** 게시글 주소의 글 번호(와 댓글 위치)를 지워요. 익명 글을 누가 썼는지 주소로 이어지지 않게, 어느 글인지는 구분하지 않아요 */
const withoutPostId = (href: string): string =>
  href.replace(/(\/|%2F)board(\/|%2F)(?!new\b)[^/?&#%]+/gi, '$1board$2:id').replace(/^(\/board\/:id)\?.*$/, '$1')

/** 화면(주소)이 바뀔 때 page_view 1번. 같은 주소로 연달아 부르면 한 번만 세요 */
export function pageView(href: string, title?: string): void {
  if (!analyticsEnabled()) return
  const raw = withoutSearch(href)
  const path = withoutPostId(raw)
  // gtag.js가 스스로 붙이는 주소(page_location)에도 검색어가 남지 않게 덮어써요
  if (start()) gtag('set', { page_location: `${window.location.origin}${path}` })
  // 같은 화면인지는 가리기 전 주소로 봐요(다른 글로 옮기면 다시 세요)
  if (raw === lastRaw) return
  lastRaw = raw
  flushDwell() // 떠나는 화면의 머문 시간(아직 screenId·lastHref가 이전 화면이에요)
  lastHref = path
  prevScreenId = screenId
  screenId = screenIdOf(path)
  track('page_view', {
    page_path: path,
    page_title: title ?? (typeof document !== 'undefined' ? document.title : undefined),
  })
  listenDwell()
  dwellStart()
}

/** identify에 필요한 만큼만 받는 내 정보. 계약 타입 Me를 그대로 넘겨도 돼요 */
export type AnalyticsMe = Pick<Me, 'id' | 'role' | 'type' | 'hasProfile'> & {
  /** pending이면 user_state가 pending(강사·매니저 승인 대기). 없으면 승인된 것으로 봐요 */
  approval?: Me['approval']
  profile?: LiveProfile
  consentedAt?: string | null
}

const GOAL: Record<LiveStudentProfile['goal'], string> = { edu: 'education', job: 'job', both: 'both' }
const COHORT = 'sesac_ydp_fintech_pm'
const isStudentProfile = (p: LiveProfile | undefined): p is LiveStudentProfile => !!p && 'goal' in p

function kstDate(iso: string): string | undefined {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return undefined
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d)
}

/** 5절 사용자 속성을 만들어요. 수강생 항목은 수강생일 때만(매니저·강사에는 없어요) */
export function userPropsOf(me: AnalyticsMe): Props {
  const p: Props = {
    is_admin: me.role === 'ADMIN',
    has_profile: me.hasProfile,
  }
  if (me.type) p.user_type = me.type.toLowerCase()
  const signup = me.consentedAt ? kstDate(me.consentedAt) : undefined
  if (signup) p.signup_date = signup
  if (me.type === 'STUDENT' && isStudentProfile(me.profile)) {
    const s = me.profile
    p.cohort = COHORT
    p.purpose = GOAL[s.goal]
    p.prev_job_main = s.prevJobs[0]
    p.target_job_main = s.wantJobs[0]
    p.prev_domain_main = s.prevDomains[0] ?? 'none'
    p.target_domain_main = s.wantDomains[0] ?? 'none'
    p.prev_jobs = s.prevJobs
    p.target_jobs = s.wantJobs
    p.prev_domains = s.prevDomains
    p.target_domains = s.wantDomains
  }
  return p
}

/** 로그인했거나 프로필이 바뀌었을 때: 사용자 ID(내부 회원 ID)와 사용자 속성을 두 도구에 설정해요 */
export function identify(me: AnalyticsMe): void {
  if (!analyticsEnabled()) return
  if (!start()) return
  userId = me.id
  userState = me.approval === 'pending' ? 'pending' : me.hasProfile ? 'member' : 'no_profile'
  const props = cleanUserProps(userPropsOf(me))

  const ga: Record<string, Scalar> = {}
  for (const [k, v] of Object.entries(props)) if (!AMPLITUDE_ONLY_USER_PROPS.has(k) && !Array.isArray(v)) ga[k] = v
  // 이전에 보낸 항목 중 이번에 없는 것(예: 수강생 항목)은 비워서 남지 않게 해요
  const cleared: Record<string, null> = {}
  for (const k of ga4UserPropKeys) if (!(k in ga)) cleared[k] = null
  ga4UserPropKeys = Object.keys(ga)
  gtag('set', { user_id: me.id })
  gtag('set', 'user_properties', { ...cleared, ...ga })
  clarity('identify', me.id) // 내부 회원 ID만. 이름·이메일은 보내지 않아요

  void ampReady.then(amp => {
    if (!amp) return
    amp.setUserId(me.id)
    const id = new amp.Identify()
    for (const [k, v] of Object.entries(props)) id.set(k, v as string | number | boolean | string[])
    amp.identify(id)
  })
}

/** 로그아웃: GA4 사용자 ID를 비우고 Amplitude는 초기화해요(같은 컴퓨터를 다른 사람이 써도 섞이지 않게) */
export function reset(): void {
  if (!analyticsEnabled()) return
  userId = null
  userState = 'guest'
  if (!started) return
  const cleared: Record<string, null> = {}
  for (const k of ga4UserPropKeys) cleared[k] = null
  ga4UserPropKeys = []
  gtag('set', { user_id: null })
  gtag('set', 'user_properties', cleared)
  void ampReady.then(amp => { amp?.reset() })
}
