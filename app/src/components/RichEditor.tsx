import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { EditorContent, Extension, Mark, Node, findParentNode, useEditor, useEditorState, type Editor } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import { CharacterCount, Placeholder } from '@tiptap/extensions'
import { TableKit, TableCell, TableHeader, TableView } from '@tiptap/extension-table'
import { Plugin } from '@tiptap/pm/state'
import { NodeRange, Slice, type Node as ProseMirrorNode } from '@tiptap/pm/model'
import { liftTarget } from '@tiptap/pm/transform'
import { closeHistory } from '@tiptap/pm/history'
import { columnResizingPluginKey, findTable, isInTable, TableMap, updateColumnsOnResize } from '@tiptap/pm/tables'
import { BODY_LIMIT, hasImgTag, sanitizeHtml, sanitizePastedHtml, SAFE_URL } from '../lib/richtext'
import { CALLOUT_ICONS, PALETTE_COLORS, parseCalloutClass, calloutClass, isPaletteColor, spanClass, TABLE_WIDTH, TABLE_HEIGHT, clampTableSize, parseTableCellStyle, type CalloutAttrs, type CalloutIcon, type PaletteColor } from '../lib/richtextRules'
import { TableControls } from './TableControls'
import { Tooltip } from './Tooltip'

// 게시판 글쓰기 본문 편집기(위지윅). Tiptap 기반이고, 사진은 넣을 수 없어요.
// 허용 서식: 굵게·기울임·취소선·제목(H2·H3)·글머리/번호 목록·인용·코드 블록·링크·구분선·표·색·콜아웃

const NO_IMAGE = '사진은 올릴 수 없어요'
const TABLE_LIMIT = '표는 최대 10행 6열까지 만들 수 있어요'

/** 글자색과 하이라이트는 독립된 Mark이며 색을 CSS 클래스로 저장해요. */
function paletteMark(name: string, prefix: string) {
  return Mark.create({
    name,
    addAttributes() {
      return { color: { default: null, rendered: false } }
    },
    parseHTML() {
      return [{
        tag: 'span',
        consuming: false,
        getAttrs: (node) => {
          const color = spanClass(node.getAttribute('class'))?.split(' ').find((name) => name.startsWith(prefix))?.slice(prefix.length)
          return isPaletteColor(color) ? { color } : false
        },
      }]
    },
    renderHTML({ mark }) {
      return ['span', isPaletteColor(mark.attrs.color) ? { class: prefix + mark.attrs.color } : {}, 0]
    },
  })
}

const TextColor = paletteMark('textColor', 'rte-c-')
const Highlight = paletteMark('highlightColor', 'rte-h-')
const Callout = Node.create({
  name: 'callout',
  group: 'block',
  content: 'block+',
  defining: true,
  addAttributes() {
    return { color: { default: 'blue', rendered: false }, icon: { default: 'info', rendered: false } }
  },
  parseHTML() {
    return [{ tag: 'div.callout', getAttrs: (node) => {
      return parseCalloutClass(node.getAttribute('class')) || false
    } }]
  },
  renderHTML({ node }) {
    return ['div', { class: calloutClass(node.attrs as CalloutAttrs) }, 0]
  },
})

const findCallout = findParentNode((node) => node.type.name === 'callout')

/** Tiptap의 열 너비 배열은 한 칸짜리 배열만 쓰고 저장 시 셀의 px 스타일로 내보내요. */
function sizedCell(cell: typeof TableCell) {
  return cell.extend({
    addAttributes() {
      return {
        ...this.parent?.(),
        colwidth: {
          default: null,
          parseHTML: (element: HTMLElement) => {
            const { width } = parseTableCellStyle(element.getAttribute('style'))
            return width === undefined ? null : [width]
          },
          renderHTML: (attrs) => {
            const width = attrs.colwidth?.[0]
            return Number.isFinite(width) ? { style: `width: ${clampTableSize(width, TABLE_WIDTH)}px` } : {}
          },
        },
        rowHeight: {
          default: null,
          parseHTML: (element: HTMLElement) => parseTableCellStyle(element.getAttribute('style')).height ?? null,
          renderHTML: (attrs) => Number.isFinite(attrs.rowHeight) ? { style: `height: ${clampTableSize(attrs.rowHeight, TABLE_HEIGHT)}px` } : {},
        },
      }
    },
  })
}

const SizedTableCell = sizedCell(TableCell)
const SizedTableHeader = sizedCell(TableHeader)

/** 크기 지정을 실행 취소하면 Tiptap이 남겨 둔 col의 이전 width도 제거해요. */
class SizedTableView extends TableView {
  update(node: ProseMirrorNode) {
    if (!super.update(node)) return false
    node.firstChild?.forEach((cell, _offset, col) => {
      if (!cell.attrs.colwidth?.[0]) (this.colgroup.children[col] as HTMLElement | undefined)?.style.removeProperty('width')
    })
    return true
  }
}

// 버튼, 키보드(Tab), 붙여넣기 모두 표·콜아웃을 바꾸는 트랜잭션에서 규칙을 확인해요.
const TableLimit = Extension.create<{ notify: (msg: string) => void }>({
  name: 'tableLimit',
  addProseMirrorPlugins() {
    let resize: { pos: number; col: number; startWidth: number; widths: (number | undefined)[]; changed: boolean } | null = null
    return [new Plugin({
      view: (view) => {
        const win = view.dom.ownerDocument.defaultView ?? window
        const escape = (event: KeyboardEvent) => {
          if (event.key !== 'Escape' || !columnResizingPluginKey.getState(view.state)?.dragging) return
          event.preventDefault()
          view.dispatch(view.state.tr.setMeta(columnResizingPluginKey, { setDragging: null }))
        }
        win.addEventListener('keydown', escape)
        return { destroy: () => win.removeEventListener('keydown', escape) }
      },
      filterTransaction: (tr, state) => {
        if (!tr.docChanged) return true
        // 기본 플러그인은 클릭만 해도 비어 있는 colwidth를 채워요. 실제 폭이 같으면 취소해요.
        const active = resize
        if (active && columnResizingPluginKey.getState(state)?.dragging) {
          const oldTable = active.pos < state.doc.content.size ? state.doc.nodeAt(active.pos) : null
          const nextTable = active.pos < tr.doc.content.size ? tr.doc.nodeAt(active.pos) : null
          const width = nextTable?.firstChild?.maybeChild(active.col)?.attrs.colwidth?.[0]
          if (oldTable?.type.name === 'table' && nextTable?.type.name === 'table' &&
            oldTable.childCount === nextTable.childCount && Number.isFinite(width)) {
            let changed = false
            nextTable.forEach((row, _offset, i) => {
              if (row.maybeChild(active.col)?.attrs.colwidth?.[0] !== oldTable.child(i).maybeChild(active.col)?.attrs.colwidth?.[0]) changed = true
            })
            if (changed && !active.changed) {
              if (clampTableSize(width, TABLE_WIDTH) === clampTableSize(active.startWidth, TABLE_WIDTH)) return false
              // 방금 표를 넣었더라도 이번 크기 조절만 한 번에 실행 취소할 수 있어야 해요.
              closeHistory(tr)
              active.changed = true
            }
          }
        }
        let tooLarge = false
        let merged = false
        let nested = false
        let invalidCallout = false
        tr.doc.descendants((node, pos) => {
          if (node.type.name === 'table' && node.childCount > 10) tooLarge = true
          if (node.type.name === 'table' || node.type.name === 'callout') {
            const parent = tr.doc.resolve(pos)
            for (let depth = parent.depth; depth > 0; depth--) {
              const ancestor = parent.node(depth).type.name
              if (node.type.name === 'table' && ancestor === 'table') nested = true
              if (node.type.name === 'callout' && (ancestor === 'table' || ancestor === 'callout')) invalidCallout = true
            }
          }
          if (node.type.name === 'tableRow' && node.childCount > 6) tooLarge = true
          if (node.type.name === 'tableCell' || node.type.name === 'tableHeader') {
            if (node.attrs.colspan !== 1 || node.attrs.rowspan !== 1) merged = true
            if (node.attrs.colwidth !== null && (!Array.isArray(node.attrs.colwidth) || node.attrs.colwidth.length !== 1 || !Number.isFinite(node.attrs.colwidth[0]))) merged = true
          }
        })
        if (tooLarge) this.options.notify(TABLE_LIMIT)
        else if (merged) this.options.notify('표의 셀은 병합할 수 없어요')
        else if (nested) this.options.notify('표 안에는 표를 넣을 수 없어요')
        else if (invalidCallout) this.options.notify('콜아웃 안이나 표 안에는 콜아웃을 넣을 수 없어요')
        return !tooLarge && !merged && !nested && !invalidCallout
      },
      // 첫 드래그를 시작할 때 화면에 보이는 열 너비만 기억해요. 실제 폭이 바뀌는
      // 트랜잭션에 나머지 열 크기를 함께 추가해야 클릭과 실행 취소가 자연스러워요.
      appendTransaction: (transactions, _oldState, state) => {
        const resizing = columnResizingPluginKey.getState(state)
        const started = transactions.find((tr) => tr.getMeta(columnResizingPluginKey)?.setDragging)?.getMeta(columnResizingPluginKey).setDragging
        const handle = resizing?.activeHandle
        const resizeTable = handle !== undefined && handle >= 0 ? findTable(state.doc.resolve(handle)) : null
        if (started && resizeTable && handle !== undefined) {
          const widths: (number | undefined)[] = []
          resizeTable.node.forEach((row) => row.forEach((cell, _offset, col) => {
            const width = cell.attrs.colwidth?.[0]
            if (Number.isFinite(width)) widths[col] ??= clampTableSize(width, TABLE_WIDTH)
          }))
          resizeTable.node.firstChild?.forEach((_cell, offset, col) => {
            if (widths[col] !== undefined) return
            const dom = this.editor.view.nodeDOM(resizeTable.pos + 2 + offset)
            widths[col] = clampTableSize(dom instanceof HTMLElement && dom.offsetWidth > 0 ? dom.offsetWidth : TABLE_WIDTH.default, TABLE_WIDTH)
          })
          resize = { pos: resizeTable.pos, col: TableMap.get(resizeTable.node).colCount(handle - resizeTable.start), startWidth: started.startWidth, widths, changed: false }
        }
        if (resize && !resizing?.dragging) {
          // 클릭과 Escape 취소 시 기본 플러그인이 바꾼 콜그룹 미리보기만 원래 상태로 돌려요.
          const node = resize.pos < state.doc.content.size ? state.doc.nodeAt(resize.pos) : null
          const dom = resize.pos < this.editor.view.state.doc.content.size ? this.editor.view.nodeDOM(resize.pos) : null
          const table = dom instanceof HTMLElement ? dom.querySelector('table') : null
          const colgroup = table?.querySelector('colgroup')
          if (node?.type.name === 'table' && table && colgroup) updateColumnsOnResize(node, colgroup, table, TABLE_WIDTH.min)
          resize = null
        }
        if (!transactions.some((tr) => tr.docChanged)) return null
        const resized = resize?.changed && resizeTable?.pos === resize.pos ? resize : null
        const tr = state.tr
        state.doc.descendants((node, pos) => {
          if (node.type.name !== 'table') return
          const widths: (number | undefined)[] = []
          node.forEach((row) => row.forEach((cell, _offset, col) => {
            const width = cell.attrs.colwidth?.[0]
            if (Number.isFinite(width)) widths[col] ??= clampTableSize(width, TABLE_WIDTH)
          }))
          if (resized?.pos === pos) {
            resized.widths.forEach((width, col) => { widths[col] ??= width })
          }
          const sized = widths.some((width) => width !== undefined)
          node.forEach((row, rowOffset) => {
            let height: number | null = null
            row.forEach((cell) => {
              if (Number.isFinite(cell.attrs.rowHeight)) height = Math.max(height ?? 0, clampTableSize(cell.attrs.rowHeight, TABLE_HEIGHT))
            })
            row.forEach((cell, offset, col) => {
              const width = cell.attrs.colwidth?.[0]
              const clamped = Number.isFinite(width) ? clampTableSize(width, TABLE_WIDTH) : sized ? widths[col] ?? TABLE_WIDTH.default : undefined
              if (width !== clamped || cell.attrs.rowHeight !== height) {
                tr.setNodeMarkup(pos + 2 + rowOffset + offset, undefined, { ...cell.attrs, colwidth: clamped === undefined ? null : [clamped], rowHeight: height })
              }
            })
          })
          return false
        })
        return tr.docChanged ? tr : null
      },
    })]
  },
})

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
  table: svg(<><rect x="3" y="3" width="18" height="18" rx="1" /><path d="M3 9h18M3 15h18M9 3v18M15 3v18" /></>),
  textColor: svg(<path d="M5 16 11 3h2l6 13M8 11h8M4 21h16" />),
  highlight: svg(<><path d="m9 16 10-10-4-4L5 12v4h4ZM4 20h16M5 16l-2 3h5" /></>),
  callout: svg(<><rect x="3" y="3" width="18" height="18" rx="2" /><path d="M12 11v5M12 7h.01" /></>),
  undo: svg(<><path d="M9 14 4 9l5-5" /><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11" /></>),
  redo: svg(<><path d="m15 14 5-5-5-5" /><path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13" /></>),
}

interface Btn { key: string; label: string; tip: string; icon: ReactNode; text?: string; active?: boolean; expanded?: boolean; disabled?: boolean; run: () => void }
const COLOR_LABELS: Record<PaletteColor, string> = { red: '빨강', orange: '주황', yellow: '노랑', green: '초록', blue: '파랑', gray: '회색' }

function Toolbar({ editor, onLink }: { editor: Editor; onLink: () => void }) {
  const [palette, setPalette] = useState<'text' | 'highlight' | null>(null)
  const s = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      bold: e.isActive('bold'), italic: e.isActive('italic'), strike: e.isActive('strike'),
      h2: e.isActive('heading', { level: 2 }), h3: e.isActive('heading', { level: 3 }),
      ul: e.isActive('bulletList'), ol: e.isActive('orderedList'), quote: e.isActive('blockquote'),
      codeBlock: e.isActive('codeBlock'), link: e.isActive('link'),
      table: e.isActive('table'),
      inCallout: !!findCallout(e.state.selection),
      canWrapCallout: e.can().wrapIn('callout'),
      textColor: PALETTE_COLORS.find((color) => e.isActive('textColor', { color })),
      highlightColor: PALETTE_COLORS.find((color) => e.isActive('highlightColor', { color })),
      canUndo: e.can().undo(), canRedo: e.can().redo(),
    }),
  })
  const c = () => editor.chain().focus()
  const togglePalette = (kind: 'text' | 'highlight') => setPalette((current) => current === kind ? null : kind)
  const mark = palette === 'text' ? 'textColor' : 'highlightColor'
  const paletteLabel = palette === 'text' ? '글자색' : '하이라이트'
  const activeColor = palette === 'text' ? s.textColor : s.highlightColor
  const applyColor = (color?: PaletteColor) => {
    if (color) c().setMark(mark, { color }).run()
    else c().unsetMark(mark).run()
    setPalette(null)
  }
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
      { key: 'text-color', label: '글자색', tip: '글자색', icon: ICONS.textColor, active: !!s.textColor, expanded: palette === 'text', run: () => togglePalette('text') },
      { key: 'highlight', label: '하이라이트', tip: '하이라이트', icon: ICONS.highlight, active: !!s.highlightColor, expanded: palette === 'highlight', run: () => togglePalette('highlight') },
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
      { key: 'table', label: '표 넣기', tip: '표 넣기', icon: ICONS.table, disabled: s.table, run: () => c().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run() },
      { key: 'callout', label: '콜아웃 넣기', tip: '콜아웃 넣기', icon: ICONS.callout, disabled: s.table || s.inCallout || !s.canWrapCallout, run: () => c().wrapIn('callout').run() },
    ],
    [
      { key: 'undo', label: '되돌리기', tip: '되돌리기 (Ctrl+Z)', icon: ICONS.undo, disabled: !s.canUndo, run: () => c().undo().run() },
      { key: 'redo', label: '다시하기', tip: '다시하기 (Ctrl+Shift+Z)', icon: ICONS.redo, disabled: !s.canRedo, run: () => c().redo().run() },
    ],
  ]
  const tableButtons = [
    { key: 'row-before', label: '행 위 추가', run: () => c().addRowBefore().run() },
    { key: 'row-after', label: '행 아래 추가', run: () => c().addRowAfter().run() },
    { key: 'col-before', label: '열 앞 추가', run: () => c().addColumnBefore().run() },
    { key: 'col-after', label: '열 뒤 추가', run: () => c().addColumnAfter().run() },
    { key: 'row-delete', label: '행 삭제', run: () => c().deleteRow().run() },
    { key: 'col-delete', label: '열 삭제', run: () => c().deleteColumn().run() },
    { key: 'table-delete', label: '표 삭제', run: () => c().deleteTable().run() },
  ]
  return (
    <>
      <div className="rte-bar" role="toolbar" aria-label="글 서식">
        {groups.map((g, i) => (
          <div className="rte-group" key={i}>
            {g.map((b) => (
              <Tooltip key={b.key} text={b.tip}>
                <button type="button" className="rte-btn" data-key={b.key} aria-label={b.label}
                  aria-pressed={b.active === undefined ? undefined : b.active} aria-expanded={b.expanded} disabled={b.disabled}
                  onMouseDown={(e) => e.preventDefault()} onClick={b.run}>
                  {b.text ?? b.icon}
                </button>
              </Tooltip>
            ))}
          </div>
        ))}
      </div>
      {palette && <div className="rte-palette" role="toolbar" aria-label={paletteLabel}>
        {PALETTE_COLORS.map((color) => (
          <Tooltip key={color} text={COLOR_LABELS[color]}>
            <button type="button" className="rte-swatch" data-kind={palette} data-color={color}
              aria-label={`${paletteLabel} ${COLOR_LABELS[color]}`} aria-pressed={activeColor === color}
              onMouseDown={(e) => e.preventDefault()} onClick={() => applyColor(color)} />
          </Tooltip>
        ))}
        <Tooltip text="색 해제">
          <button type="button" className="rte-swatch" data-kind={palette} data-color="none"
            aria-label={`${paletteLabel} 해제`} aria-pressed={!activeColor}
            onMouseDown={(e) => e.preventDefault()} onClick={() => applyColor()} />
        </Tooltip>
      </div>}
      {s.table && <div className="rte-table-bar" role="toolbar" aria-label="표 편집">
        {tableButtons.map((b) => (
          <Tooltip key={b.key} text={b.label}>
            <button type="button" className="rte-btn" data-key={b.key} aria-label={b.label}
              onMouseDown={(e) => e.preventDefault()} onClick={b.run}>{b.label}</button>
          </Tooltip>
        ))}
      </div>}
    </>
  )
}

const ICON_LABELS: Record<CalloutIcon, string> = {
  info: '정보', check: '성공', warning: '주의', danger: '경고', star: '별', bulb: '전구',
  pin: '핀', heart: '하트', question: '질문', flag: '깃발',
}

function CalloutControls({ editor }: { editor: Editor }) {
  const [dismissed, setDismissed] = useState(false)
  const bar = useRef<HTMLDivElement>(null)
  const active = useEditorState({ editor, selector: ({ editor: e }) => {
    const found = findCallout(e.state.selection)
    return found ? { pos: found.pos, attrs: found.node.attrs as CalloutAttrs } : null
  } })
  useEffect(() => {
    const dom = editor.view.dom
    const show = () => setDismissed(false)
    const pointer = (event: PointerEvent) => {
      if (!(event.target instanceof Element) || dom.contains(event.target) || bar.current?.contains(event.target)) return
      if (!dom.closest('.rte')?.contains(event.target)) setDismissed(true)
    }
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || !bar.current) return
      if (bar.current.contains(document.activeElement)) editor.commands.focus()
      setDismissed(true)
    }
    editor.on('selectionUpdate', show)
    dom.addEventListener('pointerdown', show)
    document.addEventListener('pointerdown', pointer)
    document.addEventListener('keydown', escape)
    return () => {
      editor.off('selectionUpdate', show)
      dom.removeEventListener('pointerdown', show)
      document.removeEventListener('pointerdown', pointer)
      document.removeEventListener('keydown', escape)
    }
  }, [editor])
  useLayoutEffect(() => {
    const toolbar = bar.current
    if (!active || dismissed || !toolbar) return
    const refresh = () => {
      const node = findCallout(editor.state.selection)
      const anchor = node && editor.view.nodeDOM(node.pos)
      if (!(anchor instanceof HTMLElement)) return
      const rect = anchor.getBoundingClientRect()
      const frame = editor.view.dom.closest('.rte')!
      const bounds = frame.getBoundingClientRect()
      // 서식 툴바(sticky 포함)·팔레트와 겹치지 않도록 본문 영역 안에서만 띄워요.
      const top = Math.max(8, frame.querySelector('.rte-bar')!.getBoundingClientRect().bottom + 4, editor.view.dom.getBoundingClientRect().top)
      const bottom = window.innerHeight - 8
      const left = Math.max(8, bounds.left, rect.left)
      const right = Math.min(window.innerWidth - 8, bounds.right)
      toolbar.style.left = `${left}px`
      toolbar.style.maxWidth = `${Math.max(0, right - left)}px`
      toolbar.style.maxHeight = `${Math.max(0, bottom - top)}px`
      const height = toolbar.offsetHeight
      // 위에 공간이 없으면 아래쪽, 둘 다 부족하면 화면 안쪽 끝(콜아웃이 위로 지나갔으면 위, 아니면 아래)에 붙여요.
      const above = rect.top - height - 6
      const below = rect.bottom + 6
      const y = above >= top ? above : below + height <= bottom ? below : rect.top < top ? top : Math.max(top, Math.min(below, bottom - height))
      toolbar.style.top = `${y}px`
      toolbar.style.visibility = rect.height && (rect.bottom < top || rect.top > bottom) ? 'hidden' : 'visible'
    }
    refresh()
    window.addEventListener('scroll', refresh, true)
    window.addEventListener('resize', refresh)
    editor.on('transaction', refresh)
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(refresh) : null
    observer?.observe(editor.view.dom)
    observer?.observe(editor.view.dom.closest('.rte')!) // 팔레트가 열려 본문이 밀려도 따라가요.
    observer?.observe(toolbar)
    return () => {
      window.removeEventListener('scroll', refresh, true)
      window.removeEventListener('resize', refresh)
      editor.off('transaction', refresh)
      observer?.disconnect()
    }
  }, [editor, active, dismissed])
  if (!active || dismissed) return null
  const { attrs } = active
  const update = (change: Partial<CalloutAttrs>) => editor.commands.command(({ tr, dispatch }) => {
    const parent = findCallout(tr.selection)
    if (!parent) return false
    if (dispatch) closeHistory(tr).setNodeMarkup(parent.pos, undefined, { ...parent.node.attrs, ...change })
    return true
  })
  const unwrapCallout = () => editor.chain().focus().command(({ tr, dispatch }) => {
    const parent = findCallout(tr.selection)
    if (!parent) return false
    const range = new NodeRange(tr.doc.resolve(parent.pos + 1), tr.doc.resolve(parent.pos + parent.node.nodeSize - 1), parent.depth)
    const target = liftTarget(range)
    if (target === null) return false
    if (dispatch) closeHistory(tr).lift(range, target)
    return true
  }).run()
  return <div ref={bar} className="rte-callout-bar" role="toolbar" aria-label="콜아웃 편집" onMouseDown={(e) => e.preventDefault()}>
    <div className="rte-callout-group" role="group" aria-label="콜아웃 색">
      {PALETTE_COLORS.map((color) => <Tooltip key={color} text={COLOR_LABELS[color]}>
        <button type="button" className="rte-swatch" data-kind="text" data-color={color}
          aria-label={`콜아웃 색 ${COLOR_LABELS[color]}`} aria-pressed={attrs.color === color} onClick={() => update({ color })} />
      </Tooltip>)}
    </div>
    <div className="rte-callout-group" role="group" aria-label="콜아웃 아이콘">
      {CALLOUT_ICONS.map((icon) => <Tooltip key={icon} text={ICON_LABELS[icon]}>
        <button type="button" className={`rte-btn callout-i-${icon}`} aria-label={`콜아웃 아이콘 ${ICON_LABELS[icon]}`}
          aria-pressed={attrs.icon === icon} onClick={() => update({ icon })}><span className="rte-callout-icon" aria-hidden="true" /></button>
      </Tooltip>)}
    </div>
    <div className="rte-callout-group">
      <Tooltip text="콜아웃 해제">
        <button type="button" className="rte-btn" aria-label="콜아웃 해제" onClick={unwrapCallout}>해제</button>
      </Tooltip>
    </div>
  </div>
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
  const initialContent = useMemo(() => sanitizeHtml(initialHtml), [initialHtml])
  // 콜백은 최신 것을 쓰되 편집기를 다시 만들지는 않아요
  const cb = useRef({ notify, onChange, onReady })
  cb.current = { notify, onChange, onReady }

  const editor = useEditor({
    content: initialContent,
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
      TableKit.configure({ table: { resizable: true, cellMinWidth: TABLE_WIDTH.min, renderWrapper: true, View: SizedTableView }, tableCell: false, tableHeader: false }),
      SizedTableCell, SizedTableHeader,
      TextColor, Highlight, Callout,
      TableLimit.configure({ notify: (msg) => cb.current.notify(msg) }),
    ],
    editorProps: {
      attributes: { id, class: 'rte-content post-body', role: 'textbox', 'aria-multiline': 'true', 'aria-label': '본문' },
      // 붙여 넣은 HTML은 허용한 서식만 남겨요(script·style·사진 등은 이 단계에서 사라져요)
      transformPastedHTML: (html, view) => sanitizePastedHtml(html, isInTable(view.state), cb.current.notify, !!findCallout(view.state.selection)),
      // 열린 슬라이스는 문단 안에 붙일 때 가장 바깥 콜아웃을 잃을 수 있어요.
      transformPasted: (slice) => new Slice(slice.content,
        slice.content.firstChild?.type.name === 'callout' ? 0 : slice.openStart,
        slice.content.lastChild?.type.name === 'callout' ? 0 : slice.openEnd),
      handlePaste: (view, event, slice) => {
        const dt = event.clipboardData
        if (!dt) return false
        const files = [...dt.files]
        const html = dt.getData('text/html')
        const text = dt.getData('text/plain')
        // Excel처럼 글과 그림 파일을 함께 주는 경우는 글만 넣고, 사진을 실제로 버릴 때만 알려요.
        const hasContent = !!text.trim() || !!slice.content.textBetween(0, slice.content.size).trim()
        const imageOnly = !hasContent && files.some((f) => f.type.startsWith('image/'))
        if (imageOnly || hasImgTag(html)) cb.current.notify(NO_IMAGE)
        if (files.length && !hasContent) { event.preventDefault(); return true } // 파일만 붙여 넣은 경우
        // 글자 수 상한: 단순 글은 넘는 부분을 자르고, 여러 블록이 섞인 글은 전체를 거부해요.
        const { from, to } = view.state.selection
        let structured = /<table[\s/>]/i.test(html)
        let textBlocks = 0
        slice.content.descendants((node) => {
          if (node.type.name === 'callout') structured = true
          if (node.isTextblock) textBlocks++
        })
        structured ||= textBlocks > 1
        const incoming = [...(structured ? slice.content.textBetween(0, slice.content.size, undefined, ' ') : text || '')].length
        const cur = view.state.doc.textBetween(0, view.state.doc.content.size, undefined, ' ')
        const sel = [...view.state.doc.textBetween(from, to, undefined, ' ')].length
        if ([...cur].length - sel + incoming > BODY_LIMIT) {
          // 표·콜아웃·여러 문단은 CharacterCount가 일부만 자르기 어려워요.
          if (structured) {
            cb.current.notify('본문은 10,000자까지만 쓸 수 있어요. 붙여 넣지 못했어요')
            return true
          }
          cb.current.notify('본문은 10,000자까지만 쓸 수 있어요. 넘는 부분은 잘랐어요')
        }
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
        if (n + [...text].length > BODY_LIMIT) cb.current.notify('본문은 10,000자까지만 쓸 수 있어요')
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
      <CalloutControls editor={editor} />
      <TableControls editor={editor} notify={(message) => cb.current.notify(message)} />
    </div>
  )
}
