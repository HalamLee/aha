import { useEffect, useRef, useState, type MouseEvent as ReactMouseEvent } from 'react'
import { createPortal } from 'react-dom'
import type { Editor } from '@tiptap/react'
import { findTable } from '@tiptap/pm/tables'
import { clampTableSize, TABLE_HEIGHT } from '../lib/richtextRules'

interface TableGeometry {
  wrapper: HTMLElement
  left: number
  width: number
  top: number
  rows: number[]
  cols: number[]
}

/** 손잡이 위치는 가로 스크롤되는 tableWrapper의 내용 좌표를 기준으로 해요. */
function measure(wrapper: HTMLElement): TableGeometry | null {
  const table = wrapper.querySelector('table')
  const first = table?.rows[0]
  if (!table || !first) return null
  const origin = wrapper.getBoundingClientRect()
  const x = (value: number) => value - origin.left + wrapper.scrollLeft
  const y = (value: number) => value - origin.top + wrapper.scrollTop
  const rect = table.getBoundingClientRect()
  return {
    wrapper, left: x(rect.left), width: rect.width, top: y(first.getBoundingClientRect().top),
    rows: [...table.rows].map((row) => y(row.getBoundingClientRect().bottom)),
    cols: [...first.cells].map((cell) => x(cell.getBoundingClientRect().right)),
  }
}

interface Props { editor: Editor; notify: (message: string) => void }

export function TableControls({ editor, notify }: Props) {
  const [geometry, setGeometry] = useState<TableGeometry | null>(null)
  const [drag, setDrag] = useState<{ index: number; offset: number } | null>(null)
  const hovered = useRef<HTMLElement | null>(null)
  const stopDrag = useRef<(() => void) | null>(null)

  useEffect(() => {
    const dom = editor.view.dom
    const refresh = () => {
      const wrapper = hovered.current
      setGeometry(wrapper && dom.contains(wrapper) ? measure(wrapper) : null)
    }
    const move = (event: MouseEvent) => {
      if (stopDrag.current) return
      hovered.current = event.target instanceof Element ? event.target.closest<HTMLElement>('.tableWrapper') : null
      refresh()
    }
    const leave = () => {
      if (stopDrag.current) return
      hovered.current = null
      refresh()
    }
    dom.addEventListener('mousemove', move)
    dom.addEventListener('mouseleave', leave)
    window.addEventListener('resize', refresh)
    editor.on('transaction', refresh)
    return () => {
      dom.removeEventListener('mousemove', move)
      dom.removeEventListener('mouseleave', leave)
      window.removeEventListener('resize', refresh)
      editor.off('transaction', refresh)
      stopDrag.current?.()
    }
  }, [editor])

  if (!geometry) return null
  const { wrapper, rows, cols, left, top, width } = geometry

  const add = (kind: 'row' | 'col', index: number) => {
    const table = wrapper.querySelector('table')
    if (!table || !editor.view.dom.contains(wrapper)) return
    const full = kind === 'row' ? table.rows.length >= 10 : table.rows[0].cells.length >= 6
    if (full) {
      notify('표는 최대 10행 6열까지 만들 수 있어요')
      return
    }
    const cell = kind === 'row' ? table.rows[index]?.cells[0] : table.rows[0]?.cells[index]
    if (!cell) return
    const chain = editor.chain().focus().setTextSelection(editor.view.posAtDOM(cell, 0) + 1)
    if (kind === 'row') chain.addRowAfter().run()
    else chain.addColumnAfter().run()
  }

  const resizeRow = (event: ReactMouseEvent, index: number) => {
    if (event.button !== 0 || stopDrag.current) return
    const row = wrapper.querySelector('table')?.rows[index]
    if (!row) return
    event.preventDefault()
    event.stopPropagation()
    const startY = event.clientY
    const startHeight = row.getBoundingClientRect().height
    const heightAt = (y: number) => clampTableSize(startHeight + y - startY, TABLE_HEIGHT)
    const move = (next: MouseEvent) => {
      if (!(next.buttons & 1)) { cancel(); return }
      setDrag({ index, offset: heightAt(next.clientY) - startHeight })
    }
    const escape = (next: KeyboardEvent) => {
      if (next.key !== 'Escape') return
      next.preventDefault()
      cancel()
    }
    const otherButton = (next: MouseEvent) => {
      if (next.button !== 0) cancel()
    }
    const stop = () => {
      window.removeEventListener('mousemove', move)
      window.removeEventListener('mousedown', otherButton)
      window.removeEventListener('mouseup', finish)
      window.removeEventListener('blur', cancel)
      window.removeEventListener('keydown', escape)
      stopDrag.current = null
    }
    const cancel = () => {
      stop()
      setDrag(null)
      hovered.current = null
      setGeometry(null)
    }
    const finish = (next: MouseEvent) => {
      if (next.button !== 0) { cancel(); return }
      stop()
      setDrag(null)
      if (!(next.target instanceof Node) || !wrapper.contains(next.target)) {
        hovered.current = null
        setGeometry(null)
      }
      const cell = wrapper.querySelector('table')?.rows[index]?.cells[0]
      if (!cell || !editor.view.dom.contains(wrapper)) return
      const { view, state } = editor
      const table = findTable(state.doc.resolve(view.posAtDOM(cell, 0)))
      if (!table) return
      const tr = state.tr
      const height = heightAt(next.clientY)
      table.node.forEach((node, rowOffset, rowIndex) => {
        if (index !== rowIndex) return
        node.forEach((current, cellOffset) => {
          tr.setNodeMarkup(table.start + rowOffset + 1 + cellOffset, undefined, { ...current.attrs, rowHeight: height })
        })
      })
      if (tr.docChanged) view.dispatch(tr)
    }
    setDrag({ index, offset: 0 })
    stopDrag.current = stop
    window.addEventListener('mousemove', move)
    window.addEventListener('mousedown', otherButton)
    window.addEventListener('mouseup', finish)
    window.addEventListener('blur', cancel)
    window.addEventListener('keydown', escape)
  }

  const keepSelection = (event: ReactMouseEvent) => { event.preventDefault(); event.stopPropagation() }
  return createPortal(
    <div contentEditable={false}>
      {rows.map((end, index) => (
        <button key={`row-${index}`} type="button" className="rte-table-add" data-kind="row"
          style={{ left: Math.max(0, left), top: end - 12, bottom: 'auto' }}
          aria-label={`${index + 1}행 아래에 행 추가`} title={`${index + 1}행 아래에 행 추가`} aria-disabled={rows.length >= 10}
          onMouseDown={keepSelection} onClick={(event) => { event.stopPropagation(); add('row', index) }}>+</button>
      ))}
      {cols.map((end, index) => (
        <button key={`col-${index}`} type="button" className="rte-table-add" data-kind="col"
          style={{ left: end - 12, top: Math.max(0, top - 12), right: 'auto' }}
          aria-label={`${index + 1}열 오른쪽에 열 추가`} title={`${index + 1}열 오른쪽에 열 추가`} aria-disabled={cols.length >= 6}
          onMouseDown={keepSelection} onClick={(event) => { event.stopPropagation(); add('col', index) }}>+</button>
      ))}
      {rows.map((end, index) => (
        <div key={`resize-${index}`} className={`rte-row-resize${drag?.index === index ? ' dragging' : ''}`}
          style={{ left: left + 24, width: Math.max(0, width - 24), right: 'auto', bottom: 'auto', top: end - 3 + (drag?.index === index ? drag.offset : 0) }}
          aria-hidden="true" title="행 높이 조절" onMouseDown={(event) => resizeRow(event, index)} />
      ))}
    </div>,
    wrapper,
  )
}
