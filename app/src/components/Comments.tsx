import { Fragment, useEffect, useRef, useState, type MouseEvent } from 'react'
import type { Comment, Post } from '../mock'
import { track } from '../lib/analytics'
import { focusComment } from '../lib/notifications'
import { useRoute } from '../lib/router'
import { cleanText, hasHiddenChar, HIDDEN_CHAR_ERROR } from '../lib/textRules'
import { fullTime } from '../lib/time'
import { useStore } from '../store/AppStore'
import { ADMIN_NAME, anonName, authorLabel, authorName, authorOf, canEdit, displayName, heartsOf, threadsOf } from '../store/selectors'
import { Avatar, charLen, Linkify } from './bits'
import { AdminAvatar } from './Byline'
import { Icon } from './Icon'
import { useUi } from './Ui'
import { useGuard } from './useGuard'

// BOARD-07 댓글·대댓글 · BOARD-08 수정·삭제 · BOARD-09 댓글 좋아요 · MEM-03 이름 → 프로필

const MAX = 1000

/** 관리자만 쓰는 작성자 선택: [내 이름 ▾ / 관리자]. 기본값은 내 이름, 관리자 모드 글에서는 관리자예요. */
function AsSelect({ myName, value, onChange }: { myName: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <select className="select as-select" aria-label="누구로 댓글을 쓸지 고르기" value={value ? 'admin' : 'me'} onChange={(e) => onChange(e.target.value === 'admin')}>
      <option value="me">{myName}</option>
      <option value="admin">{ADMIN_NAME}</option>
    </select>
  )
}

function Composer({ initial = '', placeholder, onSubmit, onCancel, submitLabel = '등록', autoFocus, asChoice }: {
  initial?: string; placeholder: string; onSubmit: (body: string, asAdmin: boolean) => Promise<boolean>; onCancel?: () => void; submitLabel?: string; autoFocus?: boolean
  asChoice?: { myName: string; defaultAdmin: boolean } // 관리자일 때만 넘겨요
}) {
  const ui = useUi()
  const [v, setV] = useState(initial)
  const [asAdmin, setAsAdmin] = useState(asChoice?.defaultAdmin ?? false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const ref = useRef<HTMLTextAreaElement>(null)
  const n = charLen(v)
  // 처음 열릴 때 커서를 글 끝(@이름 뒤)에 둬요
  useEffect(() => {
    const el = ref.current
    if (!autoFocus || !el) return
    el.focus()
    el.setSelectionRange(el.value.length, el.value.length)
  }, [autoFocus])
  // 상한을 넘겨 붙여 넣으면 통째로 버리지 않고 상한까지만 넣고 알려 줘요
  const change = (raw: string) => {
    const chars = [...raw]
    if (chars.length > MAX) { setV(chars.slice(0, MAX).join('')); ui.toast(`댓글은 ${MAX.toLocaleString()}자까지만 쓸 수 있어서 넘는 부분은 잘랐어요`) }
    else setV(raw)
    setError('')
  }
  const send = async () => {
    // 붙여 넣을 때 섞인 해가 없는 숨은 글자는 지우고 보내요. 지우고 나면 비거나, 방향 뒤집기 같은 글자가 남으면 보내지 않고 알려요(SECURITY-REVIEW 재검증 2)
    const body = cleanText(v)
    if (!body) { setError('필수 항목이에요'); ref.current?.focus(); return }
    if (hasHiddenChar(body)) { setError(HIDDEN_CHAR_ERROR); ref.current?.focus(); return }
    // 서버가 받은 뒤에만 입력을 비워요. 실패하면 쓴 글을 그대로 둬요(QA-ERR-02)
    setBusy(true)
    const ok = await onSubmit(body, asAdmin).finally(() => setBusy(false))
    if (ok) setV('')
  }
  return (
    <div className="box">
      <textarea ref={ref} aria-label="댓글 입력" placeholder={placeholder} value={v} aria-invalid={!!error}
        onChange={(e) => change(e.target.value)} />
      {error && <p className="field-error" role="alert"><Icon name="alert" size="sm" />{error}</p>}
      <div className="bar">
        <span className="bar-left">
          {asChoice && <AsSelect myName={asChoice.myName} value={asAdmin} onChange={setAsAdmin} />}
          <span className={`count${n >= MAX ? ' over' : ''}`}>{n} / {MAX.toLocaleString()}</span>
        </span>
        <span style={{ display: 'flex', gap: 6 }}>
          {onCancel && <button className="btn btn-ghost btn-sm" onClick={onCancel}>취소</button>}
          <button className="btn btn-primary btn-sm" disabled={n === 0 || busy} onClick={send}>{submitLabel}</button>
        </span>
      </div>
    </div>
  )
}

function CommentItem({ c, post, reply, onReply }: { c: Comment; post: Post; reply?: boolean; onReply?: () => void }) {
  const { db, me, state, act } = useStore()
  const ui = useUi()
  const guard = useGuard()
  const [menu, setMenu] = useState(false)
  const [editing, setEditing] = useState(false)
  const anon = anonName(c)
  // 익명 댓글은 내 것이어도 사진·카드 없이 번호만 보여요
  const author = anon ? undefined : authorOf(db, c.authorId)
  const mine = me?.id === c.authorId
  const editable = canEdit(me, c) // 관리자로 단 댓글은 관리자 누구나 고칠 수 있어요
  const hearts = heartsOf(db, `comment:${c.id}`)
  useEffect(() => {
    if (!menu) return
    const off = () => setMenu(false)
    window.addEventListener('click', off)
    return () => window.removeEventListener('click', off)
  }, [menu])

  if (c.deletedAt) {
    return (
      <div className={`comment deleted${reply ? ' reply' : ''}`}>
        <span className="avatar avatar-sm a5">?</span>
        <div className="body"><p className="text">{c.deletedBy === 'admin' ? '운영 정책에 따라 숨겨진 댓글이에요.' : '삭제된 댓글이에요.'}</p></div>
      </div>
    )
  }
  const memberTo = `/members?focus=${c.authorId}`
  // 이름·사진을 누르면 화면 이동 없이 수강생 카드를 창으로 띄워요
  const goProfile = (e: MouseEvent) => { e.preventDefault(); if (guard('profile', memberTo, undefined, 'author_click') && author) ui.member(author, 'comment_author') }
  const remove = () => ui.confirm({
    title: '댓글을 삭제할까요?', desc: '삭제한 댓글은 되돌릴 수 없어요.',
    onOk: () => {
      const by = mine ? 'author' : 'admin'
      const hasReplies = db.comments.some((x) => x.parentId === c.id)
      // 서버가 지운 뒤에만 토스트해요. 실패하면 저장소가 실패 토스트 하나만 띄워요
      act.deleteComment(c.id, by).then(() => {
        track('comment_delete', { post_id: post.id, post_category: post.category, is_reply: !!c.parentId, deleted_by: by, has_replies: hasReplies })
        ui.toast('삭제했어요')
      }, () => {})
    },
  })

  return (
    <div id={`comment-${c.id}`} className={`comment${reply ? ' reply' : ''}`}>
      {c.asAdmin
        ? <AdminAvatar size={reply ? 'xs' : 'sm'} />
        : author ? <a href={`${memberTo}`} onClick={goProfile} aria-label={`${displayName(author)} 프로필`}><Avatar user={author} size={reply ? 'xs' : 'sm'} /></a> : <Avatar size={reply ? 'xs' : 'sm'} />}
      <div className="body">
        <div className="head">
          {c.asAdmin ? <b className="admin-name">{ADMIN_NAME}</b> : author ? <a href={`${memberTo}`} onClick={goProfile}>{displayName(author)}</a> : <span className="muted">{anon ?? authorLabel(db, c.authorId)}</span>}
          {(anon ? c.anonNo === 0 : c.authorId === post.authorId && !!c.asAdmin === !!post.asAdmin) && <span className="badge-author">작성자</span>}
          <time dateTime={c.createdAt}>{fullTime(c.createdAt)}</time>
          {c.updatedAt && <span className="edited">(수정됨)</span>}
          {(editable || state === 'admin') && !editing && (
            <span className="more-wrap-c">
              <button className="react-mini more-btn" aria-label={editable ? '댓글 메뉴: 수정, 삭제' : '댓글 메뉴: 삭제'} onClick={(e) => { e.stopPropagation(); setMenu((v) => !v) }}><Icon name="more" size="sm" /></button>
              {menu && (
                <div className="c-menu" role="menu">
                  {editable && <button role="menuitem" onClick={() => { setMenu(false); setEditing(true) }}>수정</button>}
                  <button role="menuitem" className="danger" onClick={() => { setMenu(false); remove() }}>삭제</button>
                </div>
              )}
            </span>
          )}
        </div>
        {editing
          ? <div className="c-edit"><Composer initial={c.body} placeholder="댓글을 고쳐 주세요" submitLabel="저장" autoFocus onCancel={() => setEditing(false)}
              onSubmit={async (b) => {
                try { await act.editComment(c.id, b) } catch { return false }
                track('comment_update', { post_id: post.id, post_category: post.category, is_reply: !!c.parentId }); setEditing(false); ui.toast('저장했어요'); return true
              }} /></div>
          : <p className="text"><Linkify text={c.body} /></p>}
        <div className="actions">
          <button className="react-mini" aria-pressed={!!me && hearts.includes(me.id)} aria-label={`좋아요 ${hearts.length}`}
            onClick={() => {
              if (!guard('profile', undefined, undefined, 'like')) return
              const on = !hearts.includes(me!.id)
              act.setHeart(`comment:${c.id}`, on).then(() => track(on ? 'like_add' : 'like_remove', {
                target_type: c.parentId ? 'reply' : 'comment', post_id: post.id, post_category: post.category, is_own_content: c.authorId === me!.id,
              }), () => {})
            }}>
            <Icon name="heart" size="sm" />{hearts.length}
          </button>
          {onReply && <button className="react-mini" aria-label={`${authorName(db, c)}님에게 답글`} onClick={() => { if (guard('profile', undefined, undefined, 'comment')) onReply() }}><Icon name="reply" size="sm" />답글</button>}
        </div>
      </div>
    </div>
  )
}

export function Comments({ post }: { post: Post }) {
  const { db, me, state, act } = useStore()
  const ui = useUi()
  const [replyTo, setReplyTo] = useState<{ parent: string; name: string; key: number } | null>(null)
  const threads = threadsOf(db, post.id)
  const count = db.comments.filter((c) => c.postId === post.id && !c.deletedAt).length
  const canWrite = state === 'member' || state === 'admin'

  // 알림에서 넘어오면(?c=댓글ID) 그 댓글 위치로 스크롤해서 잠깐 강조해요
  const focusId = useRoute().query.get('c')
  useEffect(() => {
    if (!focusId) return
    const t = window.setTimeout(() => focusComment(focusId), 60)
    return () => window.clearTimeout(t)
  }, [focusId, post.id])

  // 관리자일 때만 [내 이름 / 관리자] 선택이 보여요. 관리자 모드 글(공지) 아래서는 기본값이 관리자예요.
  const asChoice = me?.isAdmin ? { myName: displayName(me), defaultAdmin: !!post.asAdmin } : undefined
  const submit = async (body: string, asAdmin: boolean, parentId?: string) => {
    const admin = !!me?.isAdmin && asAdmin
    // 서버가 받은 뒤에만 토스트·닫기. 실패하면 저장소가 실패 토스트 하나만 띄워요(QA-ERR-02)
    try { await act.addComment(post.id, body, parentId, admin) } catch { return false }
    track('comment_create', {
      post_id: post.id, post_category: post.category, is_reply: !!parentId, is_on_own_post: post.authorId === me?.id,
      post_author_is_admin: !!post.asAdmin, body_length: charLen(body), as_admin: admin,
    })
    setReplyTo(null)
    ui.toast(parentId ? '답글을 남겼어요' : '댓글을 남겼어요')
    return true
  }

  return (
    <section className="comments-sec" aria-label="댓글">
      <h2>댓글 <span>{count}</span></h2>
      {canWrite ? (
        <div className="c-input"><Avatar user={me} size="sm" /><Composer placeholder="따뜻한 한마디를 남겨 주세요" asChoice={asChoice} onSubmit={(b, a) => submit(b, a)} /></div>
      ) : state === 'pending' ? (
        <div className="prompt-banner" style={{ margin: '16px 0 8px' }}>
          <span className="pb-icon"><Icon name="lock" /></span>
          <div className="pb-text"><strong>관리자 승인을 기다리고 있어요</strong><span>승인되면 글쓰기·댓글·수강생·채용이 열려요.</span></div>
        </div>
      ) : (
        <div className="prompt-banner" style={{ margin: '16px 0 8px' }}>
          <span className="pb-icon"><Icon name="idcard" /></span>
          <div className="pb-text"><strong>프로필을 등록하면 댓글을 남길 수 있어요</strong><span>서로 알아야 대화가 시작돼요. 필수 항목만 채우면 1분이면 끝나요.</span></div>
          <a className="btn btn-strong btn-sm" href={`/onboarding/profile?next=${encodeURIComponent(`/board/${post.id}`)}`}>프로필 등록하기</a>
        </div>
      )}
      {threads.length === 0 && <p className="help" style={{ padding: '16px 0 20px' }}>첫 댓글을 남겨 주세요.</p>}
      {threads.map(({ comment, replies }) => {
        // 답글 대상 이름은 입력칸 안내 문구로만 보여 줘요(멘션 기능이 없어서 본문에 @이름을 넣지 않아요)
        const open = (name: string) => setReplyTo({ parent: comment.id, name, key: Date.now() })
        const nameOf = (c: Comment) => authorName(db, c)
        return (
          <Fragment key={comment.id}>
            <CommentItem c={comment} post={post} onReply={comment.deletedAt ? undefined : () => open(nameOf(comment))} />
            {replies.map((r) => <CommentItem key={r.id} c={r} post={post} reply onReply={comment.deletedAt ? undefined : () => open(nameOf(r))} />)}
            {replyTo?.parent === comment.id && (
              <div className="c-input reply-input" key={replyTo.key}>
                <Composer placeholder={`${replyTo.name}님에게 답글 남기기`} autoFocus onCancel={() => setReplyTo(null)} asChoice={asChoice} onSubmit={(b, a) => submit(b, a, comment.id)} />
              </div>
            )}
          </Fragment>
        )
      })}
    </section>
  )
}
