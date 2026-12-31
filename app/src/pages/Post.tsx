import { useEffect, useMemo, type MouseEvent } from 'react'
import { sourceOf, track } from '../lib/analytics'
import { useTrackOnce } from '../lib/useTrackOnce'
import { Avatar, CatTag, Empty } from '../components/bits'
import { AdminAvatar } from '../components/Byline'
import { Comments } from '../components/Comments'
import { Icon } from '../components/Icon'
import { useUi } from '../components/Ui'
import { useGuard } from '../components/useGuard'
import { bodyToSafeHtml } from '../lib/richtext'
import { navigate, replace } from '../lib/router'
import { fullTime } from '../lib/time'
import { useStore } from '../store/AppStore'
import { ADMIN_NAME, anonName, authorLabel, authorOf, canEdit, displayName, heartsOf, isScrapped } from '../store/selectors'

// SCR-BOARD-02 게시글 상세 (BOARD-03·06·09·10, MEM-03)

function Missing({ deleted }: { deleted?: boolean }) {
  useTrackOnce('missing', () => track('error_view', { error_type: 'not_found' }))
  return (
    <div className="container page">
      <Empty icon="message" title={deleted ? '삭제된 글이에요' : '찾을 수 없는 글이에요'} desc="목록에서 다른 글을 둘러보세요."
        action={<a className="btn btn-secondary" href="/board">목록으로</a>} />
    </div>
  )
}

export default function PostPage({ id }: { id: string }) {
  const { db, me, state, act } = useStore()
  const ui = useUi()
  const guard = useGuard()
  const post = db.posts.find((p) => p.id === id)
  // 본문은 보여 주기 직전에 항상 정리해요(허용한 태그만). 예전 일반 텍스트 글도 여기서 HTML로 바꿔요.
  const bodyHtml = useMemo(() => (post ? bodyToSafeHtml(post.body) : ''), [post?.body]) // eslint-disable-line react-hooks/exhaustive-deps
  // 글을 열 때 post_view 1번(비로그인은 로그인 화면으로 가서 보내지 않아요)
  useTrackOnce(me && post && !post.deletedAt ? `post:${id}` : null, () => track('post_view', {
    post_id: id, post_category: post!.category, source: sourceOf(), is_own_content: me!.id === post!.authorId, author_is_admin: !!post!.asAdmin,
  }))

  // 비로그인이 주소로 바로 들어오면 로그인 화면 → 로그인 뒤 이 글로 (AUTH-04)
  useEffect(() => { if (state === 'guest') replace(`/login?next=${encodeURIComponent(`/board/${id}`)}`) }, [state, id])
  // 조회수: 로그인한 사람마다 한 번, 작성자 제외 (BOARD-03)
  useEffect(() => { if (me && post && !post.deletedAt) act.viewPost(id) }, [me?.id, id]) // eslint-disable-line react-hooks/exhaustive-deps

  if (state === 'guest') return null
  if (!post) return <Missing />
  if (post.deletedAt) return <Missing deleted />

  const anon = anonName(post)
  const author = anon ? undefined : authorOf(db, post.authorId)
  const mine = me?.id === post.authorId
  const editable = canEdit(me, post) // 관리자 모드 글은 관리자 누구나 고칠 수 있어요
  const hearts = heartsOf(db, `post:${post.id}`)
  const hearted = !!me && hearts.includes(me.id)
  const scrapped = isScrapped(db, me?.id, 'post', post.id)

  const memberTo = `/members?focus=${post.authorId}`
  // 이름·사진을 누르면 화면 이동 없이 수강생 카드를 창으로 띄워요
  const goProfile = (e: MouseEvent) => { e.preventDefault(); if (guard('profile', memberTo, undefined, 'author_click') && author) ui.member(author, 'post_author') }
  const heart = (e: MouseEvent) => {
    e.preventDefault()
    if (!guard('profile', undefined, undefined, 'like')) return
    const on = !hearted
    act.setHeart(`post:${post.id}`, on).then(() => track(on ? 'like_add' : 'like_remove', { target_type: 'post', post_id: post.id, post_category: post.category, is_own_content: mine }), () => {})
  }
  const scrap = (e: MouseEvent) => {
    e.preventDefault()
    if (!guard('profile', undefined, undefined, 'scrap', 'post')) return
    const on = !scrapped
    act.setScrap('post', post.id, on).then(() => track(on ? 'scrap_add' : 'scrap_remove', { target_type: 'post', target_id: post.id, post_category: post.category, source: 'post_detail' }), () => {})
    if (scrapped) ui.toast('스크랩을 해제했어요')
    else ui.toast('스크랩했어요. 마이페이지에서 볼 수 있어요', { href: '/me', label: '보기' })
  }
  const remove = () => ui.confirm({
    title: '글을 삭제할까요?', desc: '댓글도 함께 보이지 않게 돼요. 삭제한 글은 되돌릴 수 없어요.',
    onOk: () => {
      const by = mine ? 'author' : 'admin'
      const comments = db.comments.filter((c) => c.postId === post.id && !c.deletedAt).length
      // 서버가 지운 뒤에만 이동·토스트해요. 실패하면 이 글에 그대로 있고 저장소가 실패 토스트 하나만 띄워요
      act.deletePost(post.id, by).then(() => {
        track('post_delete', { post_id: post.id, post_category: post.category, deleted_by: by, comment_count: comments })
        navigate('/board'); ui.toast('삭제했어요')
      }, () => {})
    },
  })

  // 익명 글은 화면 녹화(Clarity)에 글자가 남지 않게 가려요
  return (
    <div className="container page" data-clarity-mask={post.anonymous ? 'true' : undefined}>
      <a className="back" href="/board"><Icon name="chevron-left" size="sm" />목록으로</a>
      <article className="post">
        <header className="post-head">
          <CatTag c={post.category} />
          <h1>{post.title}</h1>
          <div className="post-meta">
            <div className="who">
              {post.asAdmin
                ? <AdminAvatar size="sm" />
                : author ? <a href={`${memberTo}`} onClick={goProfile} aria-label={`${displayName(author)} 프로필`}><Avatar user={author} size="sm" /></a> : <Avatar size="sm" />}
              <div>
                {post.asAdmin ? <b className="admin-name">{ADMIN_NAME}</b> : author ? <a href={`${memberTo}`} onClick={goProfile}>{displayName(author)}</a> : <span className="muted">{anon ?? authorLabel(db, post.authorId)}</span>}
                <div className="sub">
                  <time dateTime={post.createdAt}>{fullTime(post.createdAt)}</time>
                  {post.updatedAt && <span className="edited">(수정됨)</span>}
                  <span><Icon name="eye" />조회 {post.views}</span>
                </div>
              </div>
            </div>
            {/* 남의 글 삭제는 여기서 하지 않고 관리자 화면(게시글 관리)에서 해요 */}
            {editable && (
              <div className="owner">
                <a className="btn btn-ghost btn-sm" href={`/board/${post.id}/edit`}><Icon name="pen" size="sm" />수정</a>
                <button className="btn btn-danger btn-sm" onClick={remove}><Icon name="trash" size="sm" />삭제</button>
              </div>
            )}
          </div>
        </header>
        <div className="post-body rich-text" dangerouslySetInnerHTML={{ __html: bodyHtml }} />
        <div className="reactions">
          <a className="react-btn heart" href="#" role="button" aria-pressed={hearted} onClick={heart}><Icon name="heart" />좋아요 {hearts.length}</a>
          <a className="react-btn scrap" href="#" role="button" aria-pressed={scrapped} onClick={scrap}><Icon name="bookmark" />{scrapped ? '스크랩함' : '스크랩'}</a>
        </div>
      </article>
      <Comments post={post} />
    </div>
  )
}
