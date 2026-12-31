import { describe, expect, it } from 'vitest'
import { authorName } from './selectors'
import type { Db } from '../mock'

const db = { users: [] } as unknown as Db

describe('익명 이름(AHA-76)', () => {
  it('익명 글은 "익명", 댓글은 번호대로, 관리자 모드는 "관리자"', () => {
    expect(authorName(db, { authorId: '', anonymous: true })).toBe('익명')
    expect(authorName(db, { authorId: '', anonNo: 0 })).toBe('익명')
    expect(authorName(db, { authorId: 'me', anonNo: 2 })).toBe('익2')
    expect(authorName(db, { authorId: 'me', anonymous: true, asAdmin: true })).toBe('관리자')
  })
})
