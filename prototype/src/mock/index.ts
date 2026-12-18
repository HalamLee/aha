import type { Db } from './types'
import { ME_ID, seedStaffEmails, seedUsers } from './users'
import { seedComments, seedHearts, seedPosts } from './posts'
import { seedJobs, seedNews, seedSources } from './feeds'

export * from './types'
export * from './codes'
export * from './articles'
export { ME_ID, ADMIN_ID, NEWBIE_ID } from './users'

// 처음 열었을 때(또는 "데모 초기화" 때)의 데이터 전체.
export function createSeed(): Db {
  const users = seedUsers()
  const memberIds = users.filter((u) => u.profile && !u.isAdmin).map((u) => u.id)
  return {
    users,
    staffEmails: seedStaffEmails(),
    posts: seedPosts(),
    comments: seedComments(),
    hearts: seedHearts(memberIds, ME_ID),
    scraps: [
      { userId: ME_ID, type: 'post', targetId: 'p11', at: '2026-12-17T11:02:00+09:00' },
      { userId: ME_ID, type: 'post', targetId: 'p07', at: '2026-12-15T09:10:00+09:00' },
      { userId: ME_ID, type: 'post', targetId: 'p01', at: '2026-12-13T21:00:00+09:00' },
      { userId: ME_ID, type: 'post', targetId: 'p02', at: '2026-12-12T13:00:00+09:00' },
      { userId: ME_ID, type: 'job', targetId: 'j02', at: '2026-12-16T08:30:00+09:00' },
      // 마감 알림 데모용: 마감이 가까운 공고(j05는 12-19 오늘 마감, j01은 12-21)
      { userId: ME_ID, type: 'job', targetId: 'j05', at: '2026-12-17T09:40:00+09:00' },
      { userId: ME_ID, type: 'job', targetId: 'j01', at: '2026-12-18T10:20:00+09:00' },
    ],
    jobs: seedJobs(),
    news: seedNews(),
    sources: seedSources(),
  }
}
