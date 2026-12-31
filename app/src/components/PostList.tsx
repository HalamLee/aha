import type { MouseEvent } from 'react'
import type { Post } from '../mock'
import { listDate, stampTime } from '../lib/time'
import { useStore } from '../store/AppStore'
import { ADMIN_NAME, anonName, authorLabel, authorOf, commentCount, heartsOf, postNumbers } from '../store/selectors'
import { Avatar, CatTag } from './bits'
import { AdminAvatar } from './Byline'
import { Icon } from './Icon'
import { useGuard } from './useGuard'

// 게시글 목록: 데스크톱은 표, 모바일은 한 줄 카드. 비로그인은 작성자를 "수강생"으로 가려요(관리자 모드 글은 "관리자"로 보여요).

export function PostList({ posts, compact: compactProp }: { posts: Post[]; compact?: boolean }) {
  const { db, state } = useStore()
  const guard = useGuard()
  const nums = postNumbers(db)
  const guest = state === 'guest'
  const compact = compactProp || guest // 비로그인은 조회·좋아요 수 없이 제목 위주로만 보여 줘요
  const open = (p: Post) => (e: MouseEvent) => { if (!guard('login', `/board/${p.id}`)) e.preventDefault() }

  return (
    <div className={`post-list${compact ? ' compact' : ''}`}>
      <div className="post-list-head">
        <span className="num">No.</span><span>분류</span><span>제목</span><span>작성자</span><span>날짜</span>
        {!compact && <><span className="stat">조회</span><span className="stat">좋아요</span></>}
      </div>
      {posts.map((p) => {
        const author = authorOf(db, p.authorId)
        const cc = commentCount(db, p.id)
        const hearts = heartsOf(db, `post:${p.id}`).length
        return (
          <a key={p.id} className={`post-row${p.pinned ? ' notice-row' : ''}`} href={`/board/${p.id}`} onClick={open(p)}>
            <span className="num">{p.pinned ? <span className="pin-mark" role="img" aria-label="맨 위에 고정된 공지"><Icon name="pushpin" size="sm" /></span> : nums[p.id]}</span>
            <span className="cat"><CatTag c={p.category} /></span>
            <span className="title"><span>{p.title}</span>{cc > 0 && <span className="comments" aria-label={`댓글 ${cc}개`}>[{cc}]</span>}</span>
            <span className="row-meta">
              {p.asAdmin
                ? <span className="author"><AdminAvatar size="xs" /><b className="admin-name">{ADMIN_NAME}</b></span>
                : p.anonymous
                ? <span className="author"><Avatar size="xs" /><span>{anonName(p)}</span></span>
                : guest
                ? <span className="author hidden"><Icon name="user" size="sm" /><span>수강생</span></span>
                : <span className="author"><Avatar user={author} size="xs" /><span>{authorLabel(db, p.authorId)}</span></span>}
              <span className="m-stats">
                <span>{listDate(p.createdAt)}</span>
                <span><Icon name="message" />{cc}</span>
                {!compact && <span><Icon name="heart" />{hearts}</span>}
              </span>
            </span>
            <span className="date">{stampTime(p.createdAt)}</span>
            {!compact && <><span className="stat">{p.views}</span><span className="stat">{hearts}</span></>}
          </a>
        )
      })}
    </div>
  )
}
