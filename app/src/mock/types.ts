// 더미 데이터와 화면이 함께 쓰는 모양이에요. 실제 서비스로 옮길 때 API 응답 타입의 출발점으로 쓰면 돼요.

export type Goal = 'edu' | 'job' | 'both'
export type Gender = 'f' | 'm'
export type Tone = 1 | 2 | 3 | 4 | 5 // 아바타 바탕: 1 연두 · 2 하늘 · 3 호박 · 4 산호 · 5 회색

/** 회원 구분(LIVE-PLAN 2.6절). 역할(role)과 따로예요. 가입 동의 때 본인이 골라요(코드 값은 type) */
export type UserType = 'MANAGER' | 'INSTRUCTOR' | 'STUDENT'
export type StaffType = Exclude<UserType, 'STUDENT'>
/** 가입 승인(2.6절 변경 상자 9번). 강사·매니저는 관리자가 승인할 때까지 pending이에요. 없으면 approved로 봐요 */
export type Approval = 'approved' | 'pending' | 'rejected'

/** 모든 유형이 가진 프로필 항목: 사진 · 이름 · 상태 메시지 */
export interface BaseProfile {
  name: string
  status: string
  photo: string // 프로필 사진(dataURL, 256px 정사각형). 가입·저장할 때 꼭 있어야 해요
  registeredAt: string
  updatedAt: string
}

/** 수강생만 쓰는 프로필 항목. 매니저·강사에게는 없어요(유형이 수강생일 때만 읽어요) */
export interface StudentFields {
  goal: Goal
  prevJobs: string[] // SPEC 4.4 직무 코드
  prevJobEtc?: string
  prevDomains: string[] // 도메인 + 전공 코드
  prevDomainEtc?: string
  wantJobs: string[]
  wantJobEtc?: string
  wantDomains: string[]
  wantDomainEtc?: string
  sido?: string
  sigungu?: string
  gender: Gender
}

export type Profile = BaseProfile & Partial<StudentFields>

/** 역할: 관리자 판정의 유일한 근거(LIVE-PLAN 2.5절). isAdmin은 role === 'ADMIN'과 항상 같아요 */
export type Role = 'MEMBER' | 'ADMIN'

export interface User {
  id: string
  realName?: string // 가입 때 입력한 실명. 동의 전이나 옛 회원이면 없을 수 있어요
  email: string // 화면에 보이지 않아요(관리자 회원 관리만)
  role: Role
  isAdmin: boolean
  type?: UserType // 가입 동의 때 본인이 골라요(고르기 전에는 없음). 그 뒤 바꾸는 건 관리자만
  approval?: Approval // 없으면 approved. pending·rejected면 비로그인과 같은 범위 + 내 프로필 저장만
  requestedType?: UserType // 가입 때 고른 구분([수강생으로 바꿔 승인]되면 type과 달라요)
  requestedAt?: string // 강사·매니저 신청 시각
  /** 등록 상태가 아닐 때 미리 채워 둘 프로필(강사·매니저용으로 쓴 사진·이름·상태 메시지). 수강생 프로필 등록 화면이 써요 */
  draft?: Profile
  status: 'active' | 'suspended'
  joinedAt: string
  consentedAt?: string // 가입 동의(AUTH-02)를 마친 시각
  tone: Tone
  profile?: Profile
}

export type Category = 'free' | 'meetup' | 'info' | 'promo' | 'anon' | 'ask' | 'notice' // notice(공지)는 관리자 모드로만 써요

export interface Post {
  id: string
  authorId: string
  category: Category
  title: string
  body: string
  views: number
  viewedBy: string[]
  pinned?: boolean // 게시판 맨 위에 고정(공지만 가능, 관리자가 공지 등록·수정에서 켜요)
  anonymous?: boolean // 익명 글(AHA-76): "익명"으로 표시. 실제 서비스에서는 authorId가 본인에게만 와요
  asAdmin?: boolean // 관리자 모드로 쓴 글(= 공지, category 'notice'): "관리자"로 표시하고 이름·카드는 안 보여요. authorId는 실제 쓴 사람으로 남겨요
  createdAt: string
  updatedAt?: string
  deletedAt?: string
  deletedBy?: 'author' | 'admin'
}

export interface Comment {
  id: string
  postId: string
  parentId?: string
  authorId: string
  anonNo?: number // 익명 글의 댓글 번호(0 = 글쓴이 "익명", 1부터 "익1")
  asAdmin?: boolean // 관리자로 단 댓글(Post.asAdmin과 같은 규칙)
  body: string
  createdAt: string
  updatedAt?: string
  deletedAt?: string
  deletedBy?: 'author' | 'admin'
}

export type HeartTarget = 'post' | 'comment'

export interface Scrap {
  userId: string
  type: 'post' | 'job' | 'news'
  targetId: string
  at: string
  /** 스크랩할 때 저장해 둔 정보(채용·소식). 원문이 숨김·삭제돼도 마이페이지에 남아요 */
  saved?: ScrapSaved
}

export interface ScrapSaved {
  title: string
  url: string
  company?: string // 채용
  deadline?: string // 채용 YYYY-MM-DD
  outlet?: string // 소식
  category?: NewsCategory // 소식
  publishedAt?: string // 소식
}

// 채용·소식은 관리자가 직접 등록해요(붙여 넣기 또는 Claude가 폼을 채움). GeekNews만 공식 피드로 자동으로 들어와요.
export type JobPlatform = 'wanted' | 'saramin' | 'jobkorea' | 'remember' | 'rocketpunch' | 'jumpit' | 'company' | 'etc'
export type NewsPlatform = 'email' | 'web' | 'geeknews' | 'yozm' | 'etc'

/** 같은 공고가 다른 플랫폼에도 올라왔을 때 더하는 원문 링크(대표 링크 url은 따로) */
export interface JobLink {
  platform: JobPlatform
  platformEtc?: string // platform이 'etc'일 때 직접 적은 이름
  url: string
}

/** 공고 지역(목록 필터용): 서울 / 경기(판교) */
export type JobRegion = 'seoul' | 'gyeonggi'

export interface Job {
  id: string
  platform: JobPlatform // 어느 채용 플랫폼에서 왔는지
  platformEtc?: string // platform이 'etc'일 때 직접 적은 이름
  company: string
  title: string
  role: string // SPEC 8.3 채용 직무 코드
  career: string // SPEC 8.3 경력 코드
  location: string
  region?: JobRegion // 예전 데모 데이터에는 없어요. 없으면 서울(jobRegion)
  deadline?: string // YYYY-MM-DD, 없으면 상시
  recruitClosed?: boolean // 원문에서 모집이 마감된 공고
  domain: string // 정렬용, 화면에는 안 보여요
  url: string // 대표 원문 링크(스크랩·job_click이 써요)
  links?: JobLink[] // 추가 원문 링크(SPEC ADMIN-01). 예전 데모 데이터에는 없어요
  postedOn?: string // YYYY-MM-DD 원문 게시일(모르면 없음)
  employment?: string // 고용형태(예: '계약직 1년')
  imageUrls?: string[] // 본문 그림의 원본 주소(SPEC ADMIN-01). 파일은 저장하지 않아요
  content: string // 붙여 넣은 원문 본문(회사 소개·주요 업무·자격 요건 등 전부 한 덩어리)
  postedAt: string
  collectedAt: string // 아하에 등록한 시각
  hidden: boolean
  deletedAt?: string
}

export type NewsCategory = 'fintech' | 'pm' | 'dev' | 'ai'

export interface News {
  id: string
  platform: NewsPlatform
  platformEtc?: string
  category: NewsCategory
  outlet: string
  title: string
  summary?: string
  insight?: string
  noInsight?: boolean // 라이브 관리자 목록에서만 와요(인사이트 본문은 목록에 안 실려요)
  url: string
  content: string // 붙여 넣은 원문 본문
  publishedAt: string
  collectedAt: string
  hidden: boolean
  deletedAt?: string
}

export interface Source {
  key: 'geeknews' // 자동으로 들어오는 출처는 GeekNews 피드뿐이에요
  name: string
  status: 'ok' | 'fail'
  lastSuccessAt: string
  lastTriedAt: string
  count: number
  error?: string
  p1?: boolean
}

export interface Db {
  users: User[]
  posts: Post[]
  comments: Comment[]
  hearts: Record<string, string[]> // "post:p1" → 누른 회원 ID 목록
  scraps: Scrap[]
  jobs: Job[]
  news: News[]
  sources: Source[]
  lastCollectAt?: string
}
