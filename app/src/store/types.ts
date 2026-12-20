import type { Category, Db, Job, News, Profile, Role, Scrap, User, UserType } from '../mock'
import type { DemoState } from './selectors'
import type { ApprovalDecision, JobInput, NewsInput } from './actions'

// 두 저장소(DemoStore·LiveStore)가 같은 모양을 지켜요. 화면은 이 모양만 보고 db를 바꿔요(act.*).
// 계약 타입(src/live/contract.ts)의 동작 이름·인자와 맞춰요. 쓰기 동작은 모두 Promise예요
// (데모는 바로 끝나고, 실제 모드는 서버 응답을 기다려요).

export type { ApprovalDecision, JobInput, NewsInput }
export type ProfileInput = Omit<Profile, 'registeredAt' | 'updatedAt'>
export interface PostInput { category: Category; title: string; body: string; pinned?: boolean }
export type DeletedBy = 'author' | 'admin'
export type ScrapType = Scrap['type']

export interface Actions {
  /** 구글 로그인 시작. 돌아온 뒤 next로 보내요(데모에서는 쓰지 않아요: 데모 로그인은 Store.demo) */
  signIn(next: string): Promise<void>
  signOut(): Promise<void>
  withdraw(): Promise<void>
  deleteUser(id: string): Promise<void>
  /** 가입 동의 + 회원 구분(수강생은 바로 가입, 강사·매니저는 승인 대기). 데모에서는 동의와 함께 로그인돼요 */
  consent(type: UserType, name: string): Promise<void>
  /** 거절된 강사·매니저 신청 뒤 구분을 다시 골라요 */
  chooseType(type: UserType): Promise<void>
  saveProfile(p: ProfileInput): Promise<void>
  /** 새 글 id를 돌려줘요 */
  createPost(i: PostInput & { asAdmin?: boolean }): Promise<string>
  updatePost(id: string, i: PostInput): Promise<void>
  deletePost(id: string, by: DeletedBy): Promise<void>
  setPinned(id: string, on: boolean): Promise<void>
  viewPost(id: string): void
  addComment(postId: string, body: string, parentId?: string, asAdmin?: boolean): Promise<void>
  editComment(id: string, body: string): Promise<void>
  deleteComment(id: string, by: DeletedBy): Promise<void>
  setHeart(key: string, on: boolean): Promise<void>
  setScrap(type: ScrapType, id: string, on: boolean): Promise<void>
  /** 채용·소식 상세의 원문 본문(content)을 받아 db에 끼워 넣어요(데모에서는 아무것도 안 해요) */
  loadJob(id: string): Promise<boolean> // 원문 본문을 받았으면 true
  /** 소식 수정 폼은 상세 조회가 성공한 뒤에만 열어요. */
  loadNews(id: string): Promise<boolean>
  saveJob(i: JobInput, id?: string): Promise<void>
  deleteJob(id: string): Promise<void>
  setJobHidden(id: string, hidden: boolean): Promise<void>
  saveNews(i: NewsInput, id?: string): Promise<void>
  deleteNews(id: string): Promise<void>
  setNewsHidden(id: string, hidden: boolean): Promise<void>
  updateUser(id: string, change: { status?: 'active' | 'suspended'; type?: UserType; role?: Role }): Promise<void>
  /** 관리자 가입 승인: [승인] · [수강생으로 바꿔 승인] · [거절] */
  decideApproval(id: string, decision: ApprovalDecision): Promise<void>
  markRead(keys: string[]): void
}

/** 데모에만 있는 동작(실제 모드에서는 Store.demo가 null) */
export interface DemoActions {
  setDemo(s: DemoState): void
  loginAs(userId: string): void
  loginAsNewcomer(): void
  resetAll(): void
  /** 관리자 화면 "지금 읽기" 흉내 */
  collectNow(): void
}

export interface Store {
  db: Db
  me: User | undefined
  state: DemoState
  mode: 'demo' | 'live'
  status: 'loading' | 'ready' | 'error'
  act: Actions
  /** 읽은 알림 키 */
  notifRead: Set<string>
  demo: DemoActions | null
}

export type { Job, News }
