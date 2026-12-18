// 더미 데이터와 화면이 함께 쓰는 모양이에요. 실제 서비스로 옮길 때 API 응답 타입의 출발점으로 쓰면 돼요.

export type Goal = 'edu' | 'job' | 'both'
export type Gender = 'f' | 'm'
export type Tone = 1 | 2 | 3 | 4 | 5 // 아바타 바탕: 1 연두 · 2 하늘 · 3 호박 · 4 산호 · 5 회색

/** 회원 유형(LIVE-PLAN 2.6절). 역할(role)과 따로예요. 매니저·강사는 관리자가 미리 등록한 이메일로 정해져요 */
export type UserType = 'MANAGER' | 'INSTRUCTOR' | 'STUDENT'
export type StaffType = Exclude<UserType, 'STUDENT'>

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
  googleName: string
  email: string // 화면에 보이지 않아요(관리자 회원 관리만)
  role: Role
  isAdmin: boolean
  type?: UserType // 프로필을 등록할 때 정해져요(등록 전에는 없음). 바꾸는 건 관리자만
  status: 'active' | 'suspended'
  joinedAt: string
  consentedAt?: string // 가입 동의(AUTH-02)를 마친 시각
  tone: Tone
  profile?: Profile
}

export type Category = 'free' | 'meetup' | 'info' | 'ask' | 'notice' // notice(공지)는 관리자 모드로만 써요

export interface Post {
  id: string
  authorId: string
  category: Category
  title: string
  body: string
  views: number
  viewedBy: string[]
  pinned?: boolean // 게시판 맨 위에 고정(공지만 가능, 관리자가 공지 등록·수정에서 켜요)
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
}

// 채용·소식은 관리자가 직접 등록해요(붙여 넣기 또는 Claude가 폼을 채움). GeekNews만 공식 피드로 자동으로 들어와요.
export type JobPlatform = 'wanted' | 'saramin' | 'jobkorea' | 'remember' | 'rocketpunch' | 'jumpit' | 'company' | 'etc'
export type NewsPlatform = 'email' | 'web' | 'geeknews' | 'etc'

export interface Job {
  id: string
  platform: JobPlatform // 어느 채용 플랫폼에서 왔는지
  platformEtc?: string // platform이 'etc'일 때 직접 적은 이름
  company: string
  title: string
  role: string // SPEC 8.3 채용 직무 코드
  career: string // SPEC 8.3 경력 코드
  location: string
  deadline?: string // YYYY-MM-DD, 없으면 상시
  recruitClosed?: boolean // 원문에서 모집이 마감된 공고
  domain: string // 정렬용, 화면에는 안 보여요
  url: string
  content: string // 붙여 넣은 원문 본문(회사 소개·주요 업무·자격 요건 등 전부 한 덩어리)
  postedAt: string
  collectedAt: string // 아하에 등록한 시각
  hidden: boolean
  deletedAt?: string
}

export type NewsCategory = 'fintech' | 'pm' | 'dev'

export interface News {
  id: string
  platform: NewsPlatform
  platformEtc?: string
  category: NewsCategory
  outlet: string
  title: string
  summary?: string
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

/** 관리자가 미리 등록한 강사·매니저 이메일. 관리자 화면에서만 보여요 */
export interface StaffEmail {
  email: string
  type: StaffType
  createdAt: string
}

export interface Db {
  users: User[]
  staffEmails: StaffEmail[]
  posts: Post[]
  comments: Comment[]
  hearts: Record<string, string[]> // "post:p1" → 누른 회원 ID 목록
  scraps: Scrap[]
  jobs: Job[]
  news: News[]
  sources: Source[]
  lastCollectAt?: string
}
