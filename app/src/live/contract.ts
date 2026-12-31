// 실제 버전의 화면(src/live)과 서버(server/)가 함께 지키는 API 모양이에요. 정본은 docs/LIVE-PLAN.md 4절이고,
// 2.6절 맨 위 "사용자 결정 변경" 상자가 우선해요(회원 구분은 가입 때 고르고 강사·매니저는 관리자 승인, 공지·고정, ADMIN_EMAILS 없음).
//
// 규칙
// - 이 파일은 다른 파일을 불러오지 않아요. 서버(Node 규칙, tsconfig.server.json)와 화면이 같은 파일을 그대로 써요.
// - 시각은 모두 ISO 문자열(UTC, toISOString() 모양 '...Z')이에요. 날짜만인 값(마감일·발행일 입력)은 'YYYY-MM-DD'.
// - 이메일은 어떤 응답에도 넣지 않아요.
// - 화면의 Db(src/mock/types.ts)로 바꾸는 일은 src/live/adapter.ts가 해요(5.4절).

// ── 코드 값 ─────────────────────────────────────────────

export type Role = 'MEMBER' | 'ADMIN'
export type UserType = 'MANAGER' | 'INSTRUCTOR' | 'STUDENT'
export type StaffType = Exclude<UserType, 'STUDENT'>
export type MemberStatus = 'active' | 'suspended'
/** 가입 승인(2.6절 변경 상자 9번). 수강생은 언제나 approved, 강사·매니저는 pending으로 시작해요 */
export type Approval = 'approved' | 'pending' | 'rejected'
export type Tone = 1 | 2 | 3 | 4 | 5
export type Goal = 'edu' | 'job' | 'both'
export type Gender = 'f' | 'm'
/** notice(공지)는 ADMIN이 관리자 모드(asAdmin: true)로 쓸 때만 돼요. 일반 글쓰기에서는 고를 수 없어요 */
export type Category = 'free' | 'meetup' | 'info' | 'promo' | 'anon' | 'ask' | 'notice'
export type WritableCategory = Exclude<Category, 'notice'>
export type DeletedBy = 'author' | 'admin'
export type HeartTarget = 'post' | 'comment'
export type ScrapTarget = 'post' | 'job' | 'news'
export type JobPlatform = 'wanted' | 'saramin' | 'jobkorea' | 'remember' | 'rocketpunch' | 'jumpit' | 'company' | 'etc'
export type NewsPlatform = 'email' | 'web' | 'geeknews' | 'yozm' | 'etc'
export type NewsCategory = 'fintech' | 'pm' | 'dev' | 'ai'

// ── 오류 ────────────────────────────────────────────────

/** 화면은 code로만 판단해요. message는 개발자가 읽는 영어 한 줄이에요 */
export type ErrorCode =
  | 'bad_request' // 400 입력이 틀림(field에 칸 이름)
  | 'signed_out' // 401 로그인 필요
  | 'bad_origin' // 403 다른 사이트에서 온 쓰기 요청
  | 'bad_content_type' // 403 JSON이 아닌 본문
  | 'suspended' // 403 이용 정지(세션도 지워짐)
  | 'needs_consent' // 403 가입 동의 전
  | 'needs_profile' // 403 프로필 등록 전
  | 'needs_approval' // 403 강사·매니저 가입 승인 전(대기·거절)
  | 'forbidden' // 403 남의 글 수정, 일반 회원의 asAdmin 등
  | 'not_found' // 404 없는 주소·글. 관리자가 아닌 사람의 관리자 주소도 404
  | 'account_changed' // 409 X-User-Id가 세션의 사람과 다름
  | 'type_locked' // 409 이미 정해진 유형과 다른 프로필 저장
  | 'parent_deleted' // 409 지워진 댓글에 답글
  | 'deleted_target' // 409 지워진 댓글에 좋아요 등
  | 'duplicate_url' // 409 같은 원문 링크의 채용·소식(id 함께)
  | 'conflict' // 409 그 밖의 규칙 위반(정지할 수 없는 사람, 마지막 ADMIN 내리기 등)
  | 'deleted' // 410 지워진 글
  | 'too_long' // 413 본문이 너무 큼
  | 'too_many' // 429 횟수 제한
  | 'server_error' // 500
  | 'db_unavailable' // 503

export interface ApiErrorBody {
  error: { code: ErrorCode; message: string; field?: string; id?: string }
}

/** 로그인 실패로 '/?error=<코드>'에 붙어 오는 값(2.3절) */
export type SignInError = 'access_denied' | 'suspended' | 'email_not_verified' | 'server_error'

// ── 회원 ────────────────────────────────────────────────

/** 매니저·강사의 프로필이자 모든 유형의 공통 프로필 */
export interface LiveBaseProfile {
  name: string
  status: string // 상태 메시지(0~50자)
  /** 사진 주소 '/api/photos/<id>?v=<수정 시각>'. 등록 회원에게만 와요 */
  photo: string
  registeredAt: string
  updatedAt: string
}

/** 수강생 항목. 수강생(type 'STUDENT')에게만 와요. 매니저·강사 응답에는 이 키가 아예 없어요 */
export interface StudentFields {
  goal: Goal
  prevJobs: string[]
  prevJobEtc?: string
  prevDomains: string[]
  prevDomainEtc?: string
  wantJobs: string[]
  wantJobEtc?: string
  wantDomains: string[]
  wantDomainEtc?: string
  sido: string
  sigungu: string
  gender: Gender
}

export type LiveStudentProfile = LiveBaseProfile & StudentFields
export type LiveProfile = LiveBaseProfile | LiveStudentProfile

/**
 * bootstrap의 users 한 명. 보는 사람에 따라 채워지는 칸이 달라요(4.3절 표).
 * - 로그인·미등록: { id, isAdmin, name }만(유형·사진·카드 항목 없음)
 * - 등록: 등록한 회원 전부의 type, tone, profile(유형별 항목 + 사진 주소). ADMIN도 자기 유형으로 들어가요
 * - ADMIN: 위 + role, status, consentedAt, joinedAt, realName. 미등록·정지 회원도 포함
 */
export interface LiveUser {
  id: string
  isAdmin: boolean // role === 'ADMIN'
  /** 미등록 보는 사람에게 오는 이름(profile 대신) */
  name?: string
  type?: UserType
  tone?: Tone
  profile?: LiveProfile
  // ADMIN 보기에만
  role?: Role
  status?: MemberStatus
  consentedAt?: string | null
  joinedAt?: string
  realName?: string | null
  approval?: Approval
  /** 가입 때 고른 구분(관리자 보기) */
  requestedType?: UserType | null
  /** 강사·매니저 신청 시각(관리자 보기) */
  requestedAt?: string | null
}

/** 로그인한 나 */
export interface Me {
  id: string
  realName: string | null
  role: Role
  /** 회원 구분. 가입 동의 때 본인이 골라요. 고르기 전(동의 전)이면 null */
  type: UserType | null
  /** 가입 승인 상태. pending·rejected면 비로그인과 같은 범위 + 내 프로필 저장만 돼요 */
  approval: Approval
  /** 가입 때 고른 구분. 관리자가 [수강생으로 바꿔 승인]하면 type(STUDENT)과 달라요 */
  requestedType: UserType | null
  /** ADMIN에게만: 가입 승인 대기 수 */
  pendingApprovals?: number
  status: MemberStatus
  consentedAt: string | null
  tone: Tone
  /** 프로필 등록 상태(2.4절 끝): 매니저·강사는 profile, 수강생은 profile + 수강생 항목 */
  hasProfile: boolean
  profile?: LiveProfile
  /** 읽은 알림 키(최근 500개) */
  notifRead: string[]
}

// ── 게시판 ──────────────────────────────────────────────

export interface LivePost {
  id: string
  /** 관리자 모드 글(asAdmin)은 쓴 사람 본인에게만 채우고 나머지는 null. 비로그인에게는 늘 null. 탈퇴하면 null */
  authorId: string | null
  asAdmin: boolean
  anonymous?: boolean // 익명 글: authorId는 본인에게만
  category: Category
  title: string
  /** 정리한 HTML. 비로그인에게는 없음 */
  body?: string
  views: number
  /** 내가 이미 본 글인지(조회수 중복 방지, 화면의 viewedBy 계산용) */
  viewedByMe: boolean
  /** 게시판 맨 위 고정. 공지(notice)만 true일 수 있어요 */
  pinned: boolean
  createdAt: string
  updatedAt?: string
  deletedAt?: string
  deletedBy?: DeletedBy
}

/** 비로그인에게는 댓글 수 계산용 껍데기(id, postId, parentId, createdAt, deletedAt)만 와요 */
export interface LiveComment {
  id: string
  postId: string
  parentId?: string
  authorId?: string | null
  asAdmin?: boolean
  anonNo?: number // 익명 글의 댓글 번호(0 = 글쓴이)
  body?: string
  createdAt: string
  updatedAt?: string
  deletedAt?: string
  deletedBy?: DeletedBy
}

/** 키는 화면과 같은 모양 'post:<id>', 'comment:<id>'. mine은 로그인했을 때만 의미가 있어요 */
export type LiveHearts = Record<string, { count: number; mine: boolean }>

// ── 채용·소식 ───────────────────────────────────────────

/** 같은 공고가 다른 채용 플랫폼에도 올라왔을 때 더하는 원문 링크(대표 링크 url은 따로 있어요, SPEC ADMIN-01) */
export interface JobLink {
  platform: JobPlatform
  platformEtc?: string // platform이 'etc'일 때만
  url: string
}

/** 공고 지역(목록 필터용): 서울 / 경기(판교) */
export type JobRegion = 'seoul' | 'gyeonggi'

/** 목록에는 content(원문 본문)가 없어요. 상세(GET /api/jobs/:id)에서 받아요 */
export interface LiveJob {
  id: string
  platform: JobPlatform
  platformEtc?: string
  company: string
  title: string
  role: string
  career: string
  location: string
  region: JobRegion
  deadline?: string // YYYY-MM-DD
  recruitClosed: boolean
  domain: string
  url: string // 대표 원문 링크(스크랩 saved.url·job_click이 써요)
  links: JobLink[] // 추가 원문 링크(없으면 빈 배열, 목록·상세 모두)
  imageUrls: string[] // 본문 그림의 원본 주소(없으면 빈 배열, 목록·상세 모두). 파일은 저장하지 않아요
  employment?: string // 고용형태(예: '계약직 1년'). 모르면 없음
  postedOn?: string // YYYY-MM-DD 원문 게시일(모르면 없음). postedAt(아하 등록 시각)과 달라요
  content?: string
  postedAt: string
  collectedAt: string
  hidden: boolean // ADMIN만 true인 것을 받아요
}

export interface LiveNews {
  id: string
  platform: NewsPlatform
  platformEtc?: string
  category: NewsCategory
  outlet: string
  title: string
  summary?: string
  insight?: string
  noInsight?: boolean // ADMIN만 받아요. GeekNews·요즘IT 글에 인사이트가 비어 있으면 true
  url: string
  content?: string
  publishedAt: string
  collectedAt: string
  hidden: boolean
}

/** 스크랩할 때의 정보. 원문이 숨김·삭제돼도 마이페이지에 남아요 */
export interface SavedJob {
  company: string
  title: string
  deadline?: string
  url: string
}
export interface SavedNews {
  outlet: string
  title: string
  category: NewsCategory
  publishedAt: string
  url: string
}

export interface LiveScrap {
  type: ScrapTarget
  targetId: string
  at: string
  saved?: SavedJob | SavedNews
}

export interface LiveSource {
  key: 'geeknews'
  name: string
  status: 'ok' | 'fail'
  lastSuccessAt: string
  lastTriedAt: string
  count: number
  error?: string
}

// ── GET /api/bootstrap ─────────────────────────────────

export interface LiveDb {
  users: LiveUser[]
  posts: LivePost[]
  comments: LiveComment[]
  hearts: LiveHearts
  /** 내 것만. 비로그인·미등록은 [] */
  scraps: LiveScrap[]
  /** 비로그인은 [](잠금) */
  jobs: LiveJob[]
  news: LiveNews[]
  /** 긱뉴스는 P1이라 지금은 [] */
  sources: LiveSource[]
}

export interface BootstrapResponse {
  me: Me | null
  db: LiveDb
}

// ── 입력(요청 본문) ─────────────────────────────────────

export interface ConsentInput {
  name: string // 가입 실명, 1~5자
  termsVersion: string // 1~20자
  /** 회원 구분(필수). 수강생은 바로 가입, 강사·매니저는 승인 대기 */
  type: UserType
}

/** POST /api/me/type: 거절된 사람이 구분을 다시 골라요(approval이 rejected일 때만, 아니면 409) */
export interface TypeInput {
  type: UserType
}

/**
 * PUT /api/me/profile. 유형은 보내지 않아요(가입 동의 때 고름): 서버가 member.type을 보고 모양을 골라요.
 * 승인 대기·거절인 강사·매니저도 저장할 수 있어요(관리자가 누구인지 알아보게).
 * - 매니저·강사: StaffProfileInput만(수강생 칸이 같이 오면 400)
 * - 수강생: StudentProfileInput(수강생 칸 모두 필수 규칙)
 * photo: 'data:image/(jpeg|webp);base64,...' 256×256. 처음 등록할 때 필수, 수정할 때 빠지면 기존 사진 유지
 */
export interface StaffProfileInput {
  name: string
  status: string
  photo?: string
}
export type StudentProfileInput = StaffProfileInput & StudentFields
export type ProfileInput = StaffProfileInput | StudentProfileInput

export interface PostInput {
  category: Category // notice는 asAdmin: true일 때만
  title: string
  body: string // HTML
  asAdmin?: boolean // ADMIN만(만들 때만 정해지고 수정에서는 무시)
  pinned?: boolean // notice일 때만
}

export interface CommentInput {
  body: string
  parentId?: string
  asAdmin?: boolean // ADMIN만
}

export interface CommentEditInput {
  body: string
}

export interface HeartInput {
  targetType: HeartTarget
  targetId: string
  on: boolean
}

export interface ScrapInput {
  targetType: ScrapTarget
  targetId: string
  on: boolean
}

export interface NotifReadInput {
  keys: string[] // 1~200개, 각 1~80자
}

export interface JobInput {
  platform: JobPlatform
  platformEtc?: string
  company: string
  title: string
  url: string
  role?: string
  career?: string
  location?: string
  region?: JobRegion // 등록에서 빼면 'seoul', 수정에서 빼면 그대로 둬요
  deadline?: string // YYYY-MM-DD
  employment?: string // 고용형태 30자 이하, ''이면 비워요. 수정에서 빼면 그대로 둬요
  postedOn?: string // YYYY-MM-DD 원문 게시일, ''이면 비워요. 수정에서 빼면 그대로 둬요
  domain?: string
  /** 추가 원문 링크 0~7개. 대표 링크·서로와 표준 모양이 같으면 400. 수정에서 빼면 그대로 두고, []면 모두 지워요 */
  links?: JobLink[]
  content: string
  /** 본문 그림의 원본 주소 0~10개(https, src/lib/imageUrls.ts의 호스트만). 수정에서 빼면 그대로 두고, []면 모두 지워요 */
  imageUrls?: string[]
  imageOnly?: boolean
  recruitClosed?: boolean
  hidden: boolean
}

export interface NewsInput {
  platform: Exclude<NewsPlatform, 'geeknews' | 'yozm'>
  platformEtc?: string
  category: NewsCategory
  outlet: string
  title: string
  url: string
  publishedAt: string // YYYY-MM-DD
  summary?: string
  insight?: string
  content: string
  hidden: boolean
}

export interface HiddenInput {
  hidden: boolean
}

/** PUT /api/admin/users/:id. 하나 이상 */
export interface AdminUserChange {
  status?: MemberStatus
  type?: UserType
  role?: Role
}

/** PATCH /api/posts/:id/pin. ADMIN만, 공지(notice)만. 고정만 바꾸고 '(수정됨)'은 붙지 않아요 */
export interface PinInput {
  pinned: boolean
}

/**
 * POST /api/admin/approvals/:id. 승인 대기(pending)인 사람만, 이미 처리된 사람은 409.
 * approve: 고른 구분 그대로 승인 · student: 수강생으로 바꿔 승인 · reject: 거절(그 사람은 다시 고를 수 있어요)
 */
export interface ApprovalInput {
  decision: 'approve' | 'student' | 'reject'
}

// ── 응답 ────────────────────────────────────────────────

export interface MeResponse {
  me: Me
}
export interface PostResponse {
  post: LivePost
}
export interface CommentResponse {
  comment: LiveComment
}
export interface ViewResponse {
  views: number
}
export interface HeartResponse {
  on: boolean
  count: number
}
export interface ScrapResponse {
  on: boolean
}
export interface JobResponse {
  job: LiveJob
}
export interface NewsResponse {
  news: LiveNews
}
export interface UserResponse {
  user: LiveUser
}
/** GET /api/admin/approvals: 승인 대기인 사람(신청 오래된 순) */
export interface ApprovalsResponse {
  users: LiveUser[]
}
export interface HealthResponse {
  ok: true
}

// ── GeekNews 지금 읽기 · 운영 게시(개발계 관리자 전용) ──

/** 개발계에서 읽어 온 GeekNews 글 중 운영에 아직 없는 것 */
export interface GeekNewsCandidate { id: string; title: string; url: string; publishedAt: string; platform: 'geeknews' | 'yozm'; hasInsight: boolean }
export interface GeekNewsCollectResponse { received: number; inserted: number; skipped: number; deferred: number; failed: ('geeknews' | 'yozm')[] }
/** 지금 읽기 마지막 시각과 다음에 쓸 수 있는 시각(쓸 수 있으면 둘 다 null) */
export interface GeekNewsCollectStatus { lastRunAt: string | null; availableAt: string | null }
/** 인사이트가 아직 없는 자동 수집 글(Orca 자동화가 읽는다) */
export interface InsightPendingItem { id: string; platform: 'geeknews' | 'yozm'; title: string; url: string; publishedAt: string }
export interface InsightPendingResponse { items: InsightPendingItem[] }
export interface GeekNewsPublishableResponse { items: GeekNewsCandidate[] }
export interface GeekNewsPublishResponse { inserted: number; skipped: number }

// ── 채용공고·뉴스레터 운영 게시(개발계 관리자 전용) ──

export type PublishKind = 'job' | 'news'
/** 고른 글 중 운영에 이미 있는 것의 id */
export interface PublishStatusResponse { published: string[] }
/** failed = 운영이 받아 주지 않은 글(입력 규칙에 안 맞는 것) */
export interface PublishResponse { inserted: number; skipped: number; failed: number }
