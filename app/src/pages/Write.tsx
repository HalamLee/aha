import { Component, lazy, Suspense, useEffect, useState, type FormEvent, type MouseEvent, type ReactNode } from 'react'
import { CatTag, charLen, Empty } from '../components/bits'
import { track } from '../lib/analytics'
import { BODY_LIMIT, bodyToEditorHtml, bodyToSave } from '../lib/richtext'
import { BODY_HTML_LIMIT } from '../lib/richtextRules'
import { Icon } from '../components/Icon'
import { useUi } from '../components/Ui'
import { ANON_NOTICE, CATEGORY_HELP, type Category } from '../mock'
import { navigate, replace, type Route } from '../lib/router'
import { isAnonCategory } from '../lib/anon'
import { useStore } from '../store/AppStore'
import { canEdit } from '../store/selectors'
import { useLeaveGuard } from '../lib/useLeaveGuard'
import { cleanText, hasHiddenChar, HIDDEN_CHAR_ERROR } from '../lib/textRules'
import { reloadOnFail } from '../lib/lazyReload'

// 편집기(Tiptap)는 글쓰기·수정 화면에서만 쓰니까 그때 내려받아요(첫 화면이 무거워지지 않게)
const RichEditor = lazy(reloadOnFail(() => import('../components/RichEditor')))

/** 새로고침해도 편집기를 못 불러오면 흰 화면 대신 안내를 보여요 */
class EditorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  render() {
    if (!this.state.failed) return this.props.children
    return (
      <p className="field-error" role="alert"><Icon name="alert" size="sm" />편집기를 불러오지 못했어요.
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => window.location.reload()}>새로고침</button></p>
    )
  }
}

// SCR-BOARD-03 글쓰기 · SCR-BOARD-04 글 수정 (BOARD-04·05)
// 관리자 모드(?as=admin, 관리자 화면의 [공지 등록]): 카테고리는 공지로 정해지고 "관리자"로 올라가요. 일반 글쓰기에서는 공지를 고를 수 없어요.

const CATS: Category[] = ['free', 'meetup', 'info', 'promo', 'anon', 'ask']
/** 필수 칸 오류 문구(SPEC 3절 "필수 칸 검증", QA-BOARD-07) */
const REQUIRED = '필수 항목이에요'

/** 로그인·프로필이 없으면 거쳐 갈 곳으로 보내요 (AUTH-04) */
export function useNeedProfile(next: string) {
  const { state } = useStore()
  const ui = useUi()
  useEffect(() => {
    if (state === 'guest') replace(`/login?next=${encodeURIComponent(next)}`)
    // 승인 대기는 글을 쓸 수 없어요: 게시판으로 돌려보내고 안내 창을 띄워요
    else if (state === 'pending') { replace('/board'); ui.gate('pending', next, undefined, 'post_write') }
    else if (state === 'noprofile') replace(`/onboarding/profile?next=${encodeURIComponent(next)}`)
  }, [state, next]) // eslint-disable-line react-hooks/exhaustive-deps
  return state === 'member' || state === 'admin'
}

export default function Write({ route, editId }: { route: Route; editId?: string }) {
  const { db, me, act } = useStore()
  const ui = useUi()
  const ok = useNeedProfile(route.href)
  const editing = editId ? db.posts.find((p) => p.id === editId && !p.deletedAt) : undefined
  const preset = route.query.get('category') as Category | null
  // 관리자 모드(공지 화면): 관리자만, 새 글은 관리자 공지 화면에서 연 ?as=admin일 때, 수정은 관리자 모드로 쓴 공지일 때.
  // 관리자가 아니면 ?as=admin을 붙여도 무시해요. 공지↔다른 카테고리는 바꿀 수 없어요(2.6절 변경 상자 10번 ⑦⑧)
  const adminMode = !!me?.isAdmin && (editing ? !!editing.asAdmin && editing.category === 'notice' : route.query.get('as') === 'admin')
  const [cat, setCat] = useState<Category | null>(adminMode ? 'notice' : editing?.category ?? (preset && CATS.includes(preset) ? preset : null))
  const [pinned, setPinned] = useState(!!editing?.pinned)
  const [title, setTitle] = useState(editing?.title ?? '')
  // 본문은 HTML로 저장해요. 예전 일반 텍스트 글은 불러올 때 문단·줄바꿈을 살려 HTML로 바꿔요.
  const [initialBody] = useState(() => bodyToEditorHtml(editing?.body ?? ''))
  const [body, setBody] = useState(initialBody)
  const [bLen, setBLen] = useState(0)
  const [hasText, setHasText] = useState(false)
  const [baseBody, setBaseBody] = useState<string | null>(null) // 편집기가 정리한 처음 내용(바뀌었는지 비교용)
  const [tried, setTried] = useState(false)
  const [busy, setBusy] = useState(false)

  // 붙여 넣은 글이 상한을 넘으면 통째로 버리지 않고 상한까지만 넣고 알려 줘요
  const clip = (v: string, max: number, msg: string) => {
    const chars = [...v]
    if (chars.length <= max) return v
    ui.toast(`${msg}. 넘는 부분은 잘랐어요`)
    return chars.slice(0, max).join('')
  }

  const dirty = editing ? cat !== editing.category || title !== editing.title || (baseBody !== null && body !== baseBody) || (adminMode && pinned !== !!editing.pinned) : !!((!adminMode && cat && cat !== preset) || title.trim() || hasText || pinned)
  // 작성 중에 메뉴·링크·뒤로 가기로 나가려 하면 확인을 받아요(SPEC 3절). 새로고침·탭 닫기는 브라우저 확인 창이에요
  const allowLeave = useLeaveGuard(dirty, (go) => ui.confirm({ title: '작성 중인 내용이 사라져요. 나갈까요?', ok: '나가기', onOk: go }))

  if (!ok) return null
  if (editId && (!editing || !canEdit(me, editing))) {
    return <div className="container page"><Empty icon="lock" title="수정할 수 없는 글이에요" desc="내가 쓴 글만 고칠 수 있어요." action={<a className="btn btn-secondary" href="/board">목록으로</a>} /></div>
  }

  const tLen = charLen(title)
  // 붙여 넣을 때 섞인 해가 없는 숨은 글자는 지우고 봐요. 방향 뒤집기 같은 글자는 저장 전에 알려요(SECURITY-REVIEW 재검증 2)
  const cleanTitle = cleanText(title)
  const titleError = !cleanTitle ? REQUIRED : charLen(cleanTitle) < 2 ? '제목은 2자 이상 적어 주세요' : hasHiddenChar(cleanTitle) ? HIDDEN_CHAR_ERROR : ''
  const errs = { cat: !cat, title: !!titleError, body: !hasText }
  const valid = !errs.cat && !errs.title && !errs.body
  const backTo = editing ? `/board/${editing.id}` : adminMode ? '/admin/notices' : '/board'

  // [취소]·돌아가기도 주소가 바뀌니 작성 중이면 위의 나가기 확인이 물어요
  const leave = (e: MouseEvent) => { e.preventDefault(); navigate(backTo) }
  const submit = async (e?: FormEvent) => {
    e?.preventDefault()
    if (busy) return
    setTried(true)
    // 빈 필수 항목이 있으면 첫 번째 빈 곳으로 초점을 옮기고 빨간 테두리를 보여 줘요
    if (!valid || !cat || !me) {
      const first = errs.cat ? 'input[name="cat"]' : errs.title ? '#tt' : '#bd'
      document.querySelector<HTMLElement>(first)?.focus()
      return
    }
    const input = { category: cat, title: cleanTitle, body: bodyToSave(body), ...(adminMode ? { pinned } : {}) }
    if (input.body.length > BODY_HTML_LIMIT) {
      ui.toast(`본문 서식을 포함한 길이가 ${BODY_HTML_LIMIT.toLocaleString('ko-KR')}자를 넘었어요. 표 크기 지정이나 글자색·하이라이트 등 서식을 줄여 주세요`)
      return
    }
    if (editing) {
      // 서버가 저장을 마친 뒤에만 이동·토스트해요. 실패하면 입력을 그대로 둬요(QA-ERR-02)
      setBusy(true)
      try { await act.updatePost(editing.id, input) } catch { return } finally { setBusy(false) }
      track('post_update', { post_id: editing.id, post_category: cat })
      allowLeave()
      navigate(`/board/${editing.id}`)
      ui.toast('저장했어요')
    } else {
      let newId: string
      setBusy(true)
      try { newId = await act.createPost({ ...input, asAdmin: adminMode }) } catch { return } finally { setBusy(false) }
      // 서버가 저장을 마친 뒤에만 보내요(실패하면 위에서 멈춰요). 제목·본문은 길이만 보내요
      track('post_create', { post_id: newId, post_category: cat, title_length: tLen, body_length: bLen, has_link: /<a[\s>]/i.test(input.body), as_admin: adminMode })
      allowLeave()
      navigate(`/board/${newId}`)
      ui.toast(adminMode ? '공지를 등록했어요' : '글을 올렸어요')
    }
  }

  return (
    <div className="container page">
      <a className="back" href={`${backTo}`} onClick={leave}><Icon name="chevron-left" size="sm" />{editing ? '글로 돌아가기' : adminMode ? '공지 목록' : '게시판'}</a>
      <div className="page-head"><div>
        <h1>{adminMode ? (editing ? '공지 수정' : '공지 등록') : editing ? '글 수정' : '글쓰기'}</h1>
        {editing ? <p>고친 뒤 저장하면 글에 (수정됨)이 붙어요.</p> : adminMode && <p>작성자는 "관리자"로 보여요. 내 이름으로 쓰려면 게시판에서 글쓰기를 써 주세요.</p>}
      </div></div>
      <form className="write-card" onSubmit={submit} data-clarity-mask={isAnonCategory(cat) ? 'true' : undefined}>
        {adminMode ? (
          <div className="field">
            <span className="label">카테고리</span>
            <div className="notice-fixed"><CatTag c="notice" /><span>공지는 게시판에 다른 글과 함께 최신순으로 보여요.</span></div>
            <label className="check-row">
              <input type="checkbox" checked={pinned} onChange={(e) => setPinned(e.target.checked)} />
              <span><b>게시판 맨 위에 고정</b><em>켜 두면 전체·공지 탭 1쪽 맨 위에 핀 표시와 함께 보여요. 언제든 끌 수 있어요.</em></span>
            </label>
          </div>
        ) : (
        <fieldset className="field" style={{ border: 0, padding: 0, margin: 0 }}>
          <legend className="label" style={{ marginBottom: 8 }}>카테고리<span className="req">*</span></legend>
          <div className={`cat-pick${tried && errs.cat ? ' invalid' : ''}`}>
            {CATS.filter((c) => !editing || c === editing.category || (!isAnonCategory(c) && !isAnonCategory(editing.category))).map((c) => (
              <label key={c} className={cat === c ? 'on' : ''}>
                <input type="radio" name="cat" className="sr-only" checked={cat === c} onChange={() => setCat(c)} />
                <b><CatTag c={c} /></b><span>{CATEGORY_HELP[c]}</span>
              </label>
            ))}
          </div>
          {tried && errs.cat && <p className="field-error"><Icon name="alert" size="sm" />{REQUIRED}</p>}
          {isAnonCategory(cat) && (!editing || editing.anonymous) && <p className="help">{ANON_NOTICE}</p>}
        </fieldset>
        )}
        <div className="field">
          <label className="label" htmlFor="tt">제목<span className="req">*</span></label>
          <input className="input" id="tt" value={title} aria-invalid={tried && errs.title} placeholder="무엇에 대한 글인지 한 줄로 적어 주세요"
            onChange={(e) => setTitle(clip(e.target.value.replace(/\n/g, ''), 100, '제목은 100자까지만 쓸 수 있어요'))} />
          {tried && errs.title && <p className="field-error"><Icon name="alert" size="sm" />{titleError}</p>}
          <p className={`count${tLen >= 100 ? ' over' : ''}`}>{tLen} / 100</p>
        </div>
        <div className="field">
          <label className="label" htmlFor="bd" onClick={(e) => { e.preventDefault(); document.getElementById('bd')?.focus() }}>본문<span className="req">*</span></label>
          <EditorBoundary><Suspense fallback={<div className="rte" aria-busy="true"><div className="rte-bar" /><div className="rte-content" /></div>}>
            <RichEditor id="bd" initialHtml={initialBody} invalid={tried && errs.body} notify={(m) => ui.toast(m)} onReady={setBaseBody}
              onChange={(html, n, text) => { setBody(html); setBLen(n); setHasText(text) }} />
          </Suspense></EditorBoundary>
          {tried && errs.body && <p className="field-error"><Icon name="alert" size="sm" />{REQUIRED}</p>}
          <p className={`count${bLen >= BODY_LIMIT ? ' over' : ''}`} aria-live="polite">{bLen.toLocaleString()} / 10,000</p>
        </div>
      </form>
      <div className="write-actions">
        <a className="btn btn-secondary btn-lg" href={`${backTo}`} onClick={leave}>취소</a>
        {editing
          ? <button className="btn btn-strong btn-lg" disabled={busy} onClick={() => submit()}>저장</button>
          : <button className="btn btn-primary btn-lg" disabled={busy} onClick={() => submit()}>등록</button>}
      </div>
    </div>
  )
}
