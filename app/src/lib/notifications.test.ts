import { describe, expect, it } from 'vitest'
import { createSeed, type Comment, type Db, type Post } from '../mock'
import { computeNotifications, inFilter } from './notifications'

const seed = createSeed()
const [me, a, doa] = seed.users

const at = (minute: number) => `2026-12-18T10:${String(minute).padStart(2, '0')}:00+09:00`
const comment = (id: string, authorId: string, minute: number, over: Partial<Comment> = {}): Comment =>
  ({ id, postId: 'p', authorId, body: id, createdAt: at(minute), ...over })
const reply = (id: string, authorId: string, minute: number, over: Partial<Comment> = {}) =>
  comment(id, authorId, minute, { parentId: 'root', ...over })

const post: Post = { id: 'p', authorId: a.id, category: 'free', title: '글', body: '', views: 0, viewedBy: [], createdAt: at(0) }

const notifs = (comments: Comment[], over: Partial<Post> = {}) => {
  const db: Db = { ...seed, posts: [{ ...post, ...over }], comments, scraps: [] }
  return computeNotifications(db, me)
}
const ids = (list: ReturnType<typeof notifs>) => list.map((n) => n.id)

const root = comment('root', a.id, 1)

describe('내가 답글을 단 댓글 묶음의 새 답글', () => {
  it('내 답글보다 나중에 달린 다른 사람의 답글을 알려요', () => {
    const list = notifs([root, reply('mine', me.id, 2), reply('doa', doa.id, 3)])
    expect(ids(list)).toEqual(['comment:doa'])
    expect(list[0]).toMatchObject({ kind: 'reply', lead: '님이 내가 참여한 대화에 답글을 남겼어요', to: '/board/p?c=doa', commentId: 'doa' })
    expect(inFilter(list[0], 'comment')).toBe(true)
  })

  it('내 답글보다 먼저 달린 답글, 다른 묶음, 새 원댓글, 내 댓글은 알리지 않아요', () => {
    expect(notifs([
      root,
      reply('before', doa.id, 2),
      reply('mine', me.id, 3),
      comment('other-root', a.id, 4),
      comment('other-reply', doa.id, 5, { parentId: 'other-root' }),
      reply('mine-again', me.id, 6),
    ])).toEqual([])
  })

  it('삭제한 내 답글만 있는 묶음은 참여로 보지 않아요', () => {
    expect(notifs([root, reply('mine', me.id, 2, { deletedAt: at(3) }), reply('doa', doa.id, 4)])).toEqual([])
  })

  it('삭제된 댓글과 삭제된 글은 알리지 않아요', () => {
    expect(notifs([root, reply('mine', me.id, 2), reply('doa', doa.id, 3, { deletedAt: at(4) })])).toEqual([])
    expect(notifs([root, reply('mine', me.id, 2), reply('doa', doa.id, 3)], { deletedAt: at(4) })).toEqual([])
  })

  it('내 글이거나 내 원댓글이면 기존 알림 하나만 와요', () => {
    const onMyPost = notifs([root, reply('mine', me.id, 2), reply('doa', doa.id, 3)], { authorId: me.id })
    expect(onMyPost.filter((n) => n.commentId === 'doa')).toMatchObject([{ kind: 'comment', lead: '님이 내 글에 댓글을 남겼어요' }])
    const onMyComment = notifs([comment('root', me.id, 1), reply('mine', me.id, 2), reply('doa', doa.id, 3)])
    expect(onMyComment).toMatchObject([{ id: 'comment:doa', lead: '님이 내 댓글에 답글을 남겼어요' }])
  })

  it('관리자로 쓴 답글은 실제로 쓴 계정만 참여로 보고, 보낸 이름은 "관리자"예요', () => {
    // live 모드: 남이 관리자로 쓴 댓글의 authorId는 비어서 와요
    const list = notifs([root, reply('mine', me.id, 2, { asAdmin: true }), reply('admin', '', 3, { asAdmin: true })])
    expect(list).toMatchObject([{ id: 'comment:admin', who: '관리자' }])
    expect(notifs([root, reply('admin-mate', '', 2, { asAdmin: true }), reply('doa', doa.id, 3)])).toEqual([])
  })
})
