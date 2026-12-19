import { useEffect, useRef, useState, type ReactNode } from 'react'
import { EditorContent, useEditor, useEditorState, type Editor } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import { CharacterCount, Placeholder } from '@tiptap/extensions'
import { BODY_LIMIT, hasImgTag, sanitizeHtml, SAFE_URL } from '../lib/richtext'

// 게시판 글쓰기 본문 편집기(위지윅). Tiptap 기반이고, 사진은 넣을 수 없어요.
// 허용 서식: 굵게·기울임·취소선·제목(H2·H3)·글머리/번호 목록·인용·코드 블록·링크·구분선

const NO_IMAGE = '사진은 올릴 수 없어요'

const svg = (d: ReactNode) => <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{d}</svg>
const ICONS = {
  bold: svg(<path d="M6 12h9a4 4 0 0 1 0 8H7a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h7a4 4 0 0 1 0 8" />),
  italic: svg(<path d="M19 4h-9M14 20H5M15 4 9 20" />),
  strike: svg(<path d="M16 4H9a3 3 0 0 0-2.83 4M14 12a4 4 0 0 1 0 8H6M4 12h16" />),
  ul: svg(<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01" />),
  ol: svg(<path d="M10 6h11M10 12h11M10 18h11M4 6h1v4M4 10h2M6 18H4c0-1 2-2 2-3s-1-1.5-2-1" />),
  quote: svg(<><path d="M3 21c3 0 7-1 7-8V5c0-1.25-.76-2.02-2-2H4c-1.25 0-2 .75-2 2v6c0 1.25.75 2 2 2h3c0 3-1 5-4 5Z" /><path d="M15 21c3 0 7-1 7-8V5c0-1.25-.76-2.02-2-2h-4c-1.25 0-2 .75-2 2v6c0 1.25.75 2 2 2h3c0 3-1 5-4 5Z" /></>),
  code: svg(<path d="m16 18 6-6-6-6M8 6l-6 6 6 6" />),
  link: svg(<><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" /><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" /></>),
  hr: svg(<path d="M4 12h16" />),
  undo: svg(<><path d="M9 14 4 9l5-5" /><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11" /></>),
  redo: svg(<><path d="m15 14 5-5-5-5" /><path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13" /></>),
}

interface Btn { key: string; label: string; tip: string; icon: ReactNode; text?: string; active?: boolean; disabled?: boolean; run: () => void }

function Toolbar({ editor, onLink }: { editor: Editor; onLink: () => void }) {
  const s = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      bold: e.isActive('bold'), italic: e.isActive('italic'), strike: e.isActive('strike'),
      h2: e.isActive('heading', { level: 2 }), h3: e.isActive('heading', { level: 3 }),
      ul: e.isActive('bulletList'), ol: e.isActive('orderedList'), quote: e.isActive('blockquote'),
      codeBlock: e.isActive('codeBlock'), link: e.isActive('link'),
      canUndo: e.can().undo(), canRedo: e.can().redo(),
    }),
  })
  const c = () => editor.chain().focus()
  const groups: Btn[][] = [
    [
      { key: 'bold', label: '굵게', tip: '굵게 (Ctrl+B)', icon: ICONS.bold, active: s.bold, run: () => c().toggleBold().run() },
      { key: 'italic', label: '기울임', tip: '기울임 (Ctrl+I)', icon: ICONS.italic, active: s.italic, run: () => c().toggleItalic().run() },
      { key: 'strike', label: '취소선', tip: '취소선 (Ctrl+Shift+S)', icon: ICONS.strike, active: s.strike, run: () => c().toggleStrike().run() },
    ],
    [
      { key: 'h2', label: '큰 제목', tip: '큰 제목 (Ctrl+Alt+2)', icon: null, text: 'H2', active: s.h2, run: () => c().toggleHeading({ level: 2 }).run() },
      { key: 'h3', label: '작은 제목', tip: '작은 제목 (Ctrl+Alt+3)', icon: null, text: 'H3', active: s.h3, run: () => c().toggleHeading({ level: 3 }).run() },
    ],
    [
      { key: 'ul', label: '글머리 목록', tip: '글머리 목록 (Ctrl+Shift+8)', icon: ICONS.ul, active: s.ul, run: () => c().toggleBulletList().run() },
      { key: 'ol', label: '번호 목록', tip: '번호 목록 (Ctrl+Shift+7)', icon: ICONS.ol, active: s.ol, run: () => c().toggleOrderedList().run() },
      { key: 'quote', label: '인용', tip: '인용 (Ctrl+Shift+B)', icon: ICONS.quote, active: s.quote, run: () => c().toggleBlockquote().run() },
      { key: 'code', label: '코드 블록', tip: '코드 블록 (Ctrl+Alt+C)', icon: ICONS.code, active: s.codeBlock, run: () => c().toggleCodeBlock().run() },
    ],
    [
      { key: 'link', label: s.link ? '링크 고치기·해제' : '링크 넣기', tip: '링크 (Ctrl+K)', icon: ICONS.link, active: s.link, run: onLink },
      { key: 'hr', label: '구분선', tip: '구분선', icon: ICONS.hr, run: () => c().setHorizontalRule().run() },
    ],
    [
      { key: 'undo', label: '되돌리기', tip: '되돌리기 (Ctrl+Z)', icon: ICONS.undo, disabled: !s.canUndo, run: () => c().undo().run() },
      { key: 'redo', label: '다시하기', tip: '다시하기 (Ctrl+Shift+Z)', icon: ICONS.redo, disabled: !s.canRedo, run: () => c().redo().run() },
    ],
  ]
  return (
    <div className="rte-bar" role="toolbar" aria-label="글 서식">
      {groups.map((g, i) => (
        <div className="rte-group" key={i}>
          {g.map((b) => (
            <button key={b.key} type="button" className="rte-btn" data-key={b.key} aria-label={b.label} title={b.tip}
              aria-pressed={b.active === undefined ? undefined : b.active} disabled={b.disabled}
              onMouseDown={(e) => e.preventDefault()} onClick={b.run}>
              {b.text ?? b.icon}
            </button>
          ))}
        </div>
      ))}
    </div>
  )
}

/** 입력한 주소를 http(s)·mailto 만 허용해서 다듬어요. 못 쓰는 주소면 null */
function cleanUrl(raw: string): string | null {
  const v = raw.trim()
  if (!v) return null
  if (SAFE_URL.test(v)) return v
  if (/^[a-z][a-z0-9+.-]*:/i.test(v) && !/^[^\s/]+\.[^\s/]+:\d+/.test(v)) return null // javascript:, data: 등
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) return `mailto:${v}`
  return /^\S+\.\S+$/.test(v) ? `https://${v}` : null
}

function LinkBar({ editor, onClose }: { editor: Editor; onClose: () => void }) {
  const [url, setUrl] = useState<string>((editor.getAttributes('link').href as string | undefined) ?? '')
  const [err, setErr] = useState('')
  const ref = useRef<HTMLInputElement>(null)
  const had = editor.isActive('link')
  useEffect(() => { ref.current?.focus(); ref.current?.select() }, [])
  const apply = () => {
    const u = cleanUrl(url)
    if (!u) return setErr('http(s):// 주소나 메일 주소를 적어 주세요')
    const chain = editor.chain().focus().extendMarkRange('link')
    if (editor.state.selection.empty && !had) chain.insertContent({ type: 'text', text: u.replace(/^mailto:/i, ''), marks: [{ type: 'link', attrs: { href: u } }] }).run()
    else chain.setLink({ href: u }).run()
    onClose()
  }
  const remove = () => { editor.chain().focus().extendMarkRange('link').unsetLink().run(); onClose() }
  const cancel = () => { editor.commands.focus(); onClose() }
  return (
    <div className="rte-link" role="group" aria-label="링크 주소">
      <input ref={ref} className="input" type="text" inputMode="url" aria-label="링크 주소" placeholder="https://" value={url} aria-invalid={!!err}
        onChange={(e) => { setUrl(e.target.value); setErr('') }}
        onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); apply() } else if (e.key === 'Escape') { e.preventDefault(); cancel() } }} />
      <button type="button" className="btn btn-strong btn-sm" onClick={apply}>적용</button>
      {had && <button type="button" className="btn btn-secondary btn-sm" onClick={remove}>링크 해제</button>}
      <button type="button" className="btn btn-ghost btn-sm" onClick={cancel}>닫기</button>
      {err && <p className="field-error" role="alert">{err}</p>}
    </div>
  )
}

interface Props {
  id: string
  initialHtml: string
  invalid?: boolean
  notify: (msg: string) => void
  /** 글이 바뀔 때마다: HTML, 글자 수(태그 제외), 글자가 하나라도 있는지 */
  onChange: (html: string, count: number, hasText: boolean) => void
  /** 편집기가 처음 만들어졌을 때 정리된 HTML(수정 화면에서 "바뀌었는지" 비교의 기준) */
  onReady?: (html: string) => void
}

export default function RichEditor({ id, initialHtml, invalid, notify, onChange, onReady }: Props) {
  const [linkOpen, setLinkOpen] = useState(false)
  // 콜백은 최신 것을 쓰되 편집기를 다시 만들지는 않아요
  const cb = useRef({ notify, onChange, onReady })
  cb.current = { notify, onChange, onReady }

  const editor = useEditor({
    content: initialHtml,
    extensions: [
      // 이미지 확장은 일부러 넣지 않아요. 밑줄·이어 쓰기 줄은 허용 서식이 아니라 뺐어요.
      StarterKit.configure({
        heading: { levels: [2, 3] },
        underline: false,
        link: {
          openOnClick: false, autolink: true, linkOnPaste: true, defaultProtocol: 'https',
          isAllowedUri: (url) => SAFE_URL.test(url),
          HTMLAttributes: { target: '_blank', rel: 'noopener noreferrer nofollow' },
        },
      }),
      Placeholder.configure({ placeholder: '본문을 입력해주세요.' }),
      CharacterCount.configure({ limit: BODY_LIMIT, textCounter: (t) => [...t].length }),
    ],
    editorProps: {
      attributes: { id, class: 'rte-content post-body', role: 'textbox', 'aria-multiline': 'true', 'aria-label': '본문' },
      // 붙여 넣은 HTML은 허용한 서식만 남겨요(script·style·사진 등은 이 단계에서 사라져요)
      transformPastedHTML: (html) => sanitizeHtml(html),
      handlePaste: (view, event) => {
        const dt = event.clipboardData
        if (!dt) return false
        const files = [...dt.files]
        const html = dt.getData('text/html')
        const text = dt.getData('text/plain')
        const imgOnly = files.some((f) => f.type.startsWith('image/'))
        if (imgOnly || hasImgTag(html)) cb.current.notify(NO_IMAGE)
        if (files.length && !text.trim()) { event.preventDefault(); return true } // 파일만 붙여 넣은 경우
        // 글자 수 상한: 넘는 부분은 잘려요(CharacterCount). 잘렸다는 걸 알려 줘요.
        const { from, to } = view.state.selection
        const incoming = [...(text || '')].length
        const cur = view.state.doc.textBetween(0, view.state.doc.content.size, undefined, ' ')
        const sel = [...view.state.doc.textBetween(from, to, undefined, ' ')].length
        if ([...cur].length - sel + incoming > BODY_LIMIT) cb.current.notify('본문은 5,000자까지만 쓸 수 있어요. 넘는 부분은 잘랐어요')
        return false
      },
      // 파일·사진을 끌어다 놓으면 막아요(브라우저가 파일을 열어 버리는 것도 함께 막아요)
      handleDrop: (_view, event) => {
        const dt = (event as DragEvent).dataTransfer
        if (!dt) return false
        const hasFile = dt.files.length > 0 || [...dt.items].some((i) => i.kind === 'file')
        if (hasFile || hasImgTag(dt.getData('text/html'))) {
          event.preventDefault()
          if (dt.files.length === 0 || [...dt.files].some((f) => f.type.startsWith('image/')) || hasImgTag(dt.getData('text/html'))) cb.current.notify(NO_IMAGE)
          return true
        }
        return false
      },
      handleKeyDown: (_view, event) => {
        if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === 'k') { event.preventDefault(); setLinkOpen(true); return true }
        return false
      },
      // 상한에 닿은 뒤 글자를 더 치면 알려 줘요(한글 입력 포함). 글자는 CharacterCount가 막아요.
      handleTextInput: (view, from, to, text) => {
        const doc = view.state.doc
        const n = [...doc.textBetween(0, doc.content.size, undefined, ' ')].length - [...doc.textBetween(from, to, undefined, ' ')].length
        if (n + [...text].length > BODY_LIMIT) cb.current.notify('본문은 5,000자까지만 쓸 수 있어요')
        return false
      },
    },
    onCreate: ({ editor: e }) => {
      cb.current.onReady?.(e.isEmpty ? '' : e.getHTML())
      cb.current.onChange(e.isEmpty ? '' : e.getHTML(), e.storage.characterCount.characters(), e.getText().trim().length > 0)
    },
    onUpdate: ({ editor: e }) => {
      cb.current.onChange(e.isEmpty ? '' : e.getHTML(), e.storage.characterCount.characters(), e.getText().trim().length > 0)
    },
  })

  if (!editor) return <div className="rte" aria-busy="true"><div className="rte-content post-body" style={{ minHeight: 280 }} /></div>
  return (
    <div className={`rte${invalid ? ' invalid' : ''}`}>
      <Toolbar editor={editor} onLink={() => setLinkOpen((v) => !v)} />
      {linkOpen && <LinkBar editor={editor} onClose={() => setLinkOpen(false)} />}
      <EditorContent editor={editor} />
    </div>
  )
}
