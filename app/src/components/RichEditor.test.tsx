import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import type { Editor } from '@tiptap/react'
import { columnResizingPluginKey } from '@tiptap/pm/tables'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import RichEditor from './RichEditor'
import { bodyToSave, bodyToSafeHtml } from '../lib/richtext'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let box: HTMLDivElement
let root: Root
const notify = vi.fn()
const content = () => box.querySelector<HTMLElement>('.rte-content')!
const editor = () => (content() as HTMLElement & { editor: Editor }).editor
const click = (label: string) => act(async () => { box.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!.click() })
const render = (initialHtml = '') => act(async () => root.render(<RichEditor id="body" initialHtml={initialHtml} notify={notify} onChange={() => {}} />))
const table = (rows: number, cols: number, text = '가') => '<table><tbody>' + ('<tr>' + `<td>${text}</td>`.repeat(cols) + '</tr>').repeat(rows) + '</tbody></table>'
const cells = () => [...content().querySelectorAll('tr')].map((row) => [...row.querySelectorAll(':scope > td, :scope > th')].map((cell) => cell.textContent))
const transfer = (html: string, text: string) => ({
  files: [], items: [], getData: (type: string) => ({ 'text/html': html, 'text/plain': text } as Record<string, string>)[type] ?? '',
})
const paste = (html: string, text = '') => act(async () => {
  const event = new Event('paste', { bubbles: true, cancelable: true })
  Object.defineProperty(event, 'clipboardData', { value: transfer(html, text) })
  content().dispatchEvent(event)
})

beforeEach(() => {
  box = document.body.appendChild(document.createElement('div'))
  root = createRoot(box)
  notify.mockClear()
  // jsdom에는 ProseMirror의 커서 스크롤에 필요한 Range 좌표 API가 없어요.
  Object.defineProperties(Range.prototype, {
    getClientRects: { configurable: true, value: () => [] },
    getBoundingClientRect: { configurable: true, value: () => new DOMRect() },
  })
})

afterEach(async () => {
  await act(async () => root.unmount())
  box.remove()
  Reflect.deleteProperty(Range.prototype, 'getClientRects')
  Reflect.deleteProperty(Range.prototype, 'getBoundingClientRect')
})

it('표를 넣고 행·열을 편집할 때 한도를 넘지 않아요', async () => {
  await render()
  expect(box.querySelector('.rte-table-bar')).toBeNull()
  await click('표 넣기')
  expect(box.querySelectorAll('tr')).toHaveLength(3)
  expect(box.querySelectorAll('tr:first-child th')).toHaveLength(3)
  expect(box.querySelector('.rte-table-bar')).not.toBeNull()
  for (let i = 0; i < 8; i++) await click('행 아래 추가')
  expect(box.querySelectorAll('tr')).toHaveLength(10)
  for (let i = 0; i < 4; i++) await click('열 뒤 추가')
  expect(box.querySelectorAll('tr:first-child th')).toHaveLength(6)
  expect(notify).toHaveBeenCalledTimes(2)
  expect(notify).toHaveBeenCalledWith('표는 최대 10행 6열까지 만들 수 있어요')
  await click('행 삭제')
  expect(box.querySelectorAll('tr')).toHaveLength(9)
  await click('열 삭제')
  expect(box.querySelectorAll('tr:first-child > *')).toHaveLength(5)
  await click('표 삭제')
  expect(box.querySelector('table')).toBeNull()
  expect(box.querySelector('.rte-table-bar')).toBeNull()
  await paste(table(10, 1))
  expect(box.querySelectorAll('tr')).toHaveLength(10)
})

it.each([[11, 2], [2, 7]])('%i행 %i열 표를 붙여 넣으면 글은 남고 표만 일반 문단이 돼요', async (rows, cols) => {
  await render('<p>기존</p>')
  await act(async () => { editor().commands.setTextSelection(3) })
  await paste('<p>앞글</p>' + table(rows, cols) + '<p>뒷글</p>', '앞글' + '가'.repeat(rows * cols) + '뒷글')
  expect(content().querySelector('table')).toBeNull()
  expect(content().textContent).toContain('앞글')
  expect(content().textContent).toContain('뒷글')
  expect(content().textContent).toContain('기존')
  expect(content().textContent!.match(/가/g)).toHaveLength(rows * cols)
  expect(notify).toHaveBeenCalledWith(expect.stringContaining('10행 6열'))
})

it.each([[2, 200], [9990, 1], [2, 12000]])('기존 %i자에 칸당 %i자인 표를 붙여 넣을 수 없으면 실제 결과를 알려요', async (existing, cellSize) => {
  await render('<p>' + '기'.repeat(existing) + '</p>')
  const rows = cellSize === 12000 ? 1 : 10
  const cols = cellSize === 12000 ? 1 : 6
  await paste(table(rows, cols, '가'.repeat(cellSize)), '가'.repeat(rows * cols * cellSize))
  expect(content().textContent).toBe('기'.repeat(existing))
  expect(content().querySelector('table')).toBeNull()
  expect(notify).toHaveBeenCalledWith(expect.stringContaining('붙여 넣지 못했어요'))
})

it.each([
  ['<tr><td rowspan="2">A</td><td>B</td></tr><tr><td>C</td></tr>', [['A', 'B'], ['', 'C']]],
  ['<tr><td colspan="2">제목</td><td>비고</td></tr><tr><td>1</td><td>2</td><td>3</td></tr>', [['제목', '', '비고'], ['1', '2', '3']]],
  ['<tr><td rowspan="2" colspan="2">A</td><td>B</td></tr><tr><td>C</td></tr>', [['A', '', 'B'], ['', '', 'C']]],
])('병합된 칸을 빈 칸으로 펼쳐 위치를 유지해요', async (rows, expected) => {
  await render()
  await paste('<table>' + rows + '</table>')
  expect(cells()).toEqual(expected)
  expect(notify).toHaveBeenCalledWith(expect.stringContaining('병합'))
})

it('병합을 펼쳤을 때 7열이면 표만 일반 문단으로 바꿔요', async () => {
  await render()
  await paste('<table><tr><td colspan="6">제목</td><td>비고</td></tr></table>')
  expect(content().querySelector('table')).toBeNull()
  expect(content().textContent).toContain('제목 비고')
  expect(notify).toHaveBeenCalledWith(expect.stringContaining('병합'))
  expect(notify).toHaveBeenCalledWith(expect.stringContaining('10행 6열'))
})

it('표 제목은 표 앞에 문단으로 붙여요', async () => {
  await render()
  await paste('<table><caption>제목</caption><tr><td>내용</td></tr></table>')
  expect(content().firstElementChild?.outerHTML).toBe('<p>제목</p>')
  expect(cells()).toEqual([['내용']])
})

it('중첩 표를 풀어서 붙이고 표 안에서는 표 넣기 버튼을 비활성화해요', async () => {
  await render()
  await paste('<table><tr><td>바깥<table><tr><td>안쪽</td></tr></table></td></tr></table>')
  expect(content().querySelectorAll('table')).toHaveLength(1)
  expect(content().querySelector('td')!.textContent).toContain('안쪽')
  await act(async () => { editor().commands.setTextSelection(4) })
  expect(box.querySelector<HTMLButtonElement>('button[aria-label="표 넣기"]')!.disabled).toBe(true)
  expect(notify).toHaveBeenCalledWith(expect.stringContaining('표 안'))
})

it('꽉 찬 표의 칸에 다른 표를 붙이면 일반 글로 넣어요', async () => {
  await render(table(10, 6, '기'))
  await act(async () => { editor().commands.setTextSelection(4) })
  await paste(table(3, 3, '가'), '가'.repeat(9))
  expect(content().querySelectorAll('table')).toHaveLength(1)
  expect(cells()).toHaveLength(10)
  expect(cells()[0]).toHaveLength(6)
  expect(content().textContent!.match(/가/g)).toHaveLength(9)
  expect(notify).toHaveBeenCalledWith(expect.stringContaining('표 안'))
})

it('끌어 놓은 11행 표가 표 한도를 넘기지 않아요', async () => {
  await render('<p>기존</p>')
  vi.spyOn(editor().view, 'posAtCoords').mockReturnValue({ pos: 1, inside: -1, affinity: 0 })
  await act(async () => {
    const event = new Event('drop', { bubbles: true, cancelable: true })
    Object.defineProperty(event, 'dataTransfer', { value: transfer(table(11, 1), '가'.repeat(11)) })
    content().dispatchEvent(event)
  })
  expect(content().querySelector('table')).toBeNull()
  expect(content().textContent).toContain('기존')
  expect(content().textContent!.match(/가/g)).toHaveLength(11)
  expect(notify).toHaveBeenCalledWith(expect.stringContaining('10행 6열'))
})

const choose = (kind: string, color: string) => act(async () => {
  box.querySelector<HTMLButtonElement>(`.rte-swatch[data-kind="${kind}"][data-color="${color}"]`)!.click()
})

it('6색 글자색과 하이라이트를 독립적으로 적용하고 해제해요', async () => {
  await render('<p>가나다</p>')
  await act(async () => { editor().commands.setTextSelection({ from: 1, to: 4 }) })
  await click('글자색')
  expect([...box.querySelectorAll('.rte-swatch')].map((b) => b.getAttribute('data-color'))).toEqual(['red', 'orange', 'yellow', 'green', 'blue', 'gray', 'none'])
  expect(box.querySelector('[data-color="red"]')?.getAttribute('aria-label')).toBe('글자색 빨강')
  await choose('text', 'red')
  expect(content().querySelector('.rte-c-red')?.textContent).toBe('가나다')
  await click('하이라이트')
  expect(box.querySelector('[data-color="yellow"]')?.getAttribute('aria-label')).toBe('하이라이트 노랑')
  await choose('highlight', 'yellow')
  expect(content().querySelector('.rte-c-red')?.textContent).toBe('가나다')
  expect(content().querySelector('.rte-h-yellow')?.textContent).toBe('가나다')
  await click('글자색')
  await choose('text', 'none')
  expect(content().querySelector('.rte-c-red')).toBeNull()
  expect(content().querySelector('.rte-h-yellow')?.textContent).toBe('가나다')
  await click('하이라이트')
  await choose('highlight', 'none')
  expect(content().querySelector('span')).toBeNull()
  expect(content().textContent).toBe('가나다')
})

it('한 span에 글자색과 하이라이트가 함께 있어도 두 색을 다시 편집할 수 있어요', async () => {
  await render('<p><span class="rte-c-red rte-h-yellow">가</span></p>')
  expect(content().querySelector('.rte-c-red')?.textContent).toBe('가')
  expect(content().querySelector('.rte-h-yellow')?.textContent).toBe('가')
  await act(async () => { editor().commands.setTextSelection({ from: 1, to: 2 }) })
  await click('하이라이트')
  await choose('highlight', 'none')
  expect(content().querySelector('.rte-c-red')?.textContent).toBe('가')
  expect(content().querySelector('.rte-h-yellow')).toBeNull()
})

it('콜아웃 삽입·종류 변경·표 추가·해제가 내용을 유지해요', async () => {
  await render('<p>안내</p>')
  await click('콜아웃 넣기')
  expect(content().querySelector('.callout-c-blue.callout-i-info')?.textContent).toBe('안내')
  expect(box.querySelector('.rte-callout-bar')).not.toBeNull()
  expect(box.querySelector<HTMLButtonElement>('button[aria-label="콜아웃 넣기"]')?.disabled).toBe(true)
  expect(box.querySelectorAll('.rte-callout-bar button')).toHaveLength(17) // 색 6 + 아이콘 10 + 해제. 종류 프리셋은 없어요
  await click('콜아웃 색 노랑')
  expect(content().querySelector('.callout-c-yellow')?.textContent).toBe('안내')
  await click('표 넣기')
  expect(content().querySelector('.callout-c-yellow table')).not.toBeNull()
  await click('콜아웃 색 초록')
  expect(content().querySelector('.callout-c-green table')).not.toBeNull()
  await click('콜아웃 해제')
  expect(content().querySelector('.callout')).toBeNull()
  expect(content().querySelector('table')).not.toBeNull()
  expect(content().textContent).toContain('안내')
})

it('붙여넣기에서 외부 style 색과 임의 class를 제거하고 팔레트 클래스만 보존해요', async () => {
  await render()
  await paste('<p><span style="color:red;background-color:yellow" class="x">가</span><span class="rte-c-blue rte-h-gray" style="font-size:80px" onclick="x()">나</span><span class="rte-c-purple">다</span></p>')
  expect(content().textContent).toBe('가나다')
  expect(content().querySelector('.rte-c-blue')?.textContent).toBe('나')
  expect(content().querySelector('.rte-h-gray')?.textContent).toBe('나')
  expect(content().querySelector('[style], [onclick], .x, .rte-c-purple')).toBeNull()
})

it('붙여넣은 콜아웃 안쪽 콜아웃은 풀고, 콜아웃 안에 붙인 콜아웃도 일반 글로 넣어요', async () => {
  await render()
  await paste('<div class="callout callout-info"><p>밖</p><div class="callout callout-danger"><p>안</p></div></div>')
  expect(content().querySelectorAll('.callout')).toHaveLength(1)
  expect(content().querySelector('.callout')?.textContent).toBe('밖안')
  await act(async () => { editor().commands.setTextSelection(3) })
  await paste('<div class="callout callout-success"><p>새 글</p></div>')
  expect(content().querySelectorAll('.callout')).toHaveLength(1)
  expect(content().querySelector('.callout')?.textContent).toContain('새 글')
})

it('표 안에는 콜아웃 버튼을 막고 붙여넣은 콜아웃의 글자만 남겨요', async () => {
  await render(table(1, 1, '기'))
  await act(async () => { editor().commands.setTextSelection(4) })
  expect(box.querySelector<HTMLButtonElement>('button[aria-label="콜아웃 넣기"]')!.disabled).toBe(true)
  await paste('<div class="callout callout-warning"><p>주의</p></div>')
  expect(content().querySelector('.callout')).toBeNull()
  expect(content().querySelector('td')?.textContent).toContain('주의')
})

it('기존 콜아웃을 다시 열 때 중첩된 콜아웃은 풀고, 직접 중첩하는 변경도 막아요', async () => {
  await render('<div class="callout callout-info"><p>밖</p><div class="callout callout-danger"><p>안</p></div></div>')
  expect(content().querySelectorAll('.callout')).toHaveLength(1)
  await act(async () => { editor().commands.setTextSelection(3) })
  await act(async () => { editor().commands.wrapIn('callout', { color: 'yellow' }) })
  expect(content().querySelectorAll('.callout')).toHaveLength(1)
  expect(notify).toHaveBeenCalledWith(expect.stringContaining('콜아웃 안'))
})

it('10,000자를 넘는 콜아웃 붙여넣기는 기존 글을 유지하고 정확히 알려요', async () => {
  await render('<p>기존</p>')
  await paste('<div class="callout callout-info"><p>' + '가'.repeat(10000) + '</p></div>')
  expect(content().querySelector('.callout')).toBeNull()
  expect(content().textContent).toBe('기존')
  expect(notify).toHaveBeenCalledWith(expect.stringContaining('붙여 넣지 못했어요'))
})

it.each(['ul', 'ol'])('%s 목록 항목에서 콜아웃을 넣을 수 없으면 버튼을 비활성화해요', async (tag) => {
  await render(`<${tag}><li><p>항목</p></li></${tag}><p>문단</p>`)
  await act(async () => { editor().commands.setTextSelection(3) })
  const button = box.querySelector<HTMLButtonElement>('button[aria-label="콜아웃 넣기"]')!
  expect(button.disabled).toBe(true)
  await click('콜아웃 넣기')
  expect(content().querySelector('.callout')).toBeNull()
  await act(async () => { editor().commands.setTextSelection(editor().state.doc.content.size - 1) })
  expect(button.disabled).toBe(false)
})

it.each(['글자색', '하이라이트'])('%s 버튼의 적용 상태와 팔레트 열림 상태를 따로 알려요', async (label) => {
  await render('<p>가나다</p>')
  await act(async () => { editor().commands.setTextSelection({ from: 1, to: 4 }) })
  const button = box.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!
  expect(button.getAttribute('aria-pressed')).toBe('false')
  expect(button.getAttribute('aria-expanded')).toBe('false')
  await click(label)
  expect(button.getAttribute('aria-pressed')).toBe('false')
  expect(button.getAttribute('aria-expanded')).toBe('true')
  const kind = label === '글자색' ? 'text' : 'highlight'
  await choose(kind, 'red')
  expect(button.getAttribute('aria-pressed')).toBe('true')
  expect(button.getAttribute('aria-expanded')).toBe('false')
  await click(label)
  await choose(kind, 'none')
  expect(button.getAttribute('aria-pressed')).toBe('false')
  expect(button.getAttribute('aria-expanded')).toBe('false')
})

it.each([
  ['', 24, 500],
  ['<div class="callout callout-info"><p>기존</p></div>', 8, 1500],
])('여러 문단의 12,000자 붙여넣기는 실제 거부 결과대로 알려요', async (initial, rows, size) => {
  await render(initial)
  const original = content().textContent
  const text = '가'.repeat(size)
  await paste(`<p>${text}</p>`.repeat(rows), Array(rows).fill(text).join('\n'))
  expect(content().textContent).toBe(original)
  expect(notify).toHaveBeenCalledWith(expect.stringContaining('붙여 넣지 못했어요'))
  expect(notify).not.toHaveBeenCalledWith(expect.stringContaining('넘는 부분은 잘랐어요'))
})

it('한 문단의 12,000자 붙여넣기는 기존처럼 10,000자까지 잘라요', async () => {
  await render()
  const text = '가'.repeat(12000)
  await paste('<p>' + text + '</p>', text)
  expect(content().textContent).toBe('가'.repeat(10000))
  expect(notify).toHaveBeenCalledWith(expect.stringContaining('넘는 부분은 잘랐어요'))
})

it('HTML 없이 여러 문단의 12,000자를 붙여 넣을 때도 거부를 알려요', async () => {
  await render()
  await paste('', Array(24).fill('가'.repeat(500)).join('\n'))
  expect(content().textContent).toBe('')
  expect(notify).toHaveBeenCalledWith(expect.stringContaining('붙여 넣지 못했어요'))
})

it.each([
  ['<b id="docs-internal-guid-x" style="font-weight:normal"><span style="color:#ff0000;background-color:#ffff00">구글</span></b>', '구글'],
  ['<p class="MsoNormal"><span style="color:red;mso-highlight:yellow">워드</span></p>', '워드'],
  ['<font color="red">글자</font><mark style="background-color:yellow">강조</mark>', '글자강조'],
])('외부 문서 색상 마크업은 제거하고 글자를 유지해요', async (html, text) => {
  await render()
  await paste(html, text)
  expect(content().textContent).toBe(text)
  expect(content().querySelector('[style], [class*="rte-c-"], [class*="rte-h-"], font, mark')).toBeNull()
})

it('편집기에서 같은 범위에 적용된 색과 하이라이트는 하나의 span으로 저장하고 다시 열 수 있어요', async () => {
  await render('<p>가나다</p>')
  await act(async () => {
    editor().commands.setTextSelection({ from: 1, to: 4 })
    editor().commands.setMark('textColor', { color: 'red' })
    editor().commands.setMark('highlightColor', { color: 'yellow' })
  })
  const saved = bodyToSave(editor().getHTML())
  expect(saved).toBe('<p><span class="rte-c-red rte-h-yellow">가나다</span></p>')
  await act(async () => { editor().commands.setContent(saved) })
  expect(content().querySelector('.rte-c-red')?.textContent).toBe('가나다')
  expect(content().querySelector('.rte-h-yellow')?.textContent).toBe('가나다')
})

it('표 셀에 저장한 크기를 다시 편집할 수 있고 열 너비를 모든 행에 이어받아요', async () => {
  await render('<table><tr><th style="width:120px">A</th><th>B</th></tr><tr><td style="width:120px">C</td><td>D</td></tr></table>')
  expect(bodyToSave(editor().getHTML())).toContain('style="width: 120px"')
  await act(async () => { editor().commands.setTextSelection(4) })
  await click('행 아래 추가')
  const result = document.createElement('div')
  result.innerHTML = bodyToSave(editor().getHTML())
  expect([...result.querySelectorAll('tr')].map((row) => row.firstElementChild?.getAttribute('style'))).toEqual(['width: 120px', 'width: 120px', 'width: 120px'])
})

it('붙여넣은 외부 표의 크기 스타일과 col 속성을 제거해요', async () => {
  await render()
  await paste('<table style="width:500px"><colgroup><col width="500"></colgroup><tr><th width="500" style="width:500px;height:200px">가</th><td colwidth="500" height="200">나</td></tr></table>')
  const saved = document.createElement('div')
  saved.innerHTML = bodyToSave(editor().getHTML())
  expect(saved.querySelector('table')).not.toBeNull()
  expect(saved.querySelector('[style], [width], [height], [colwidth], colgroup, col')).toBeNull()
})

const hoverTable = () => act(async () => {
  const cell = content().querySelector('td, th')!
  vi.spyOn(cell, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 100, 50))
  cell.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 50, clientY: 25 }))
})
const addControls = (kind: string) => [...content().querySelectorAll<HTMLButtonElement>(`.rte-table-add[data-kind="${kind}"]`)]

it('호버한 표의 행·열 경계 버튼이 그 위치에 행과 열을 추가해요', async () => {
  await render('<table><tr><td>A</td><td>B</td></tr><tr><td>C</td><td>D</td></tr></table>')
  expect(addControls('row')).toHaveLength(0)
  await hoverTable()
  expect(addControls('row')).toHaveLength(2)
  expect(addControls('col')).toHaveLength(2)
  expect(addControls('row')[0].getAttribute('aria-label')).toBe('1행 아래에 행 추가')
  await act(async () => { addControls('row')[0].click() })
  expect(cells()).toEqual([['A', 'B'], ['', ''], ['C', 'D']])
  expect(addControls('col')[0].getAttribute('aria-label')).toBe('1열 오른쪽에 열 추가')
  await act(async () => { addControls('col')[0].click() })
  expect(cells()).toEqual([['A', '', 'B'], ['', '', ''], ['C', '', 'D']])
})

it('호버 버튼도 최대 10행 6열 한도를 지켜요', async () => {
  await render(table(10, 6))
  await hoverTable()
  expect(addControls('row')).toHaveLength(10)
  expect(addControls('col')).toHaveLength(6)
  expect(addControls('row')[0].getAttribute('aria-disabled')).toBe('true')
  expect(addControls('col')[0].getAttribute('aria-disabled')).toBe('true')
  await act(async () => { addControls('row')[0].click(); addControls('col')[0].click() })
  expect(cells()).toHaveLength(10)
  expect(cells()[0]).toHaveLength(6)
  expect(notify).toHaveBeenCalledWith(expect.stringContaining('10행 6열'))
})

it.each([[80, 80], [1000, 400], [0, 32]])('행 높이 손잡이 드래그 후 해당 행 모든 칸에 높이가 저장돼요(%i → %i)', async (endY, expected) => {
  await render('<table><tr><td>A</td><td>B</td></tr><tr><td>C</td><td>D</td></tr></table>')
  const row = content().querySelector('tr')!
  vi.spyOn(row, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 200, 50))
  await hoverTable()
  const handle = content().querySelector<HTMLElement>('.rte-row-resize')!
  expect(handle).not.toBeNull()
  await act(async () => {
    handle.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0, clientY: 50 }))
    window.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, buttons: 1, clientY: endY }))
    window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, button: 0, clientY: endY }))
  })
  const saved = document.createElement('div')
  saved.innerHTML = bodyToSave(editor().getHTML())
  expect([...saved.querySelectorAll('tr:first-child td')].map((cell) => cell.getAttribute('style'))).toEqual([`height: ${expected}px`, `height: ${expected}px`])
  expect(saved.querySelector('tr:nth-child(2) td')?.getAttribute('style')).toBeNull()
})

it.each([[170, 220], [1000, 600], [-100, 48]])('Tiptap 열 손잡이 드래그 후 모든 행의 너비를 저장해요(%i → %i)', async (endX, expected) => {
  await render('<table><tr><th style="width:150px">A</th><th>B</th></tr><tr><td style="width:150px">C</td><td>D</td></tr></table>')
  const { view } = editor()
  const cell = content().querySelector('th')!
  const cellPos = view.posAtDOM(cell, 0) - 1
  // jsdom에는 실제 열 좌표 측정이 없어서 기본 플러그인의 호버한 셀 위치만 설정해요.
  vi.spyOn(view, 'posAtCoords').mockReturnValue(null)
  await act(async () => { view.dispatch(view.state.tr.setMeta(columnResizingPluginKey, { setHandle: cellPos })) })
  expect(content().querySelector('.column-resize-handle')).not.toBeNull()
  await act(async () => {
    cell.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0, clientX: 100 }))
    window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, button: 0, clientX: endX }))
  })
  const saved = document.createElement('div')
  saved.innerHTML = bodyToSave(editor().getHTML())
  expect([...saved.querySelectorAll('tr > :first-child')].map((node) => node.getAttribute('style'))).toEqual([`width: ${expected}px`, `width: ${expected}px`])
})

it('행 높이를 지정한 뒤 열을 추가하면 새 칸도 같은 높이를 이어받아요', async () => {
  await render('<table><tr><td style="height:60px">A</td><td style="height:60px">B</td></tr><tr><td>C</td><td>D</td></tr></table>')
  await hoverTable()
  await act(async () => { addControls('col')[0].click() })
  const saved = document.createElement('div')
  saved.innerHTML = bodyToSave(editor().getHTML())
  expect([...saved.querySelectorAll('tr:first-child td')].map((cell) => cell.getAttribute('style'))).toEqual(['height: 60px', 'height: 60px', 'height: 60px'])
})

it('크기 없는 표에서 처음 열을 드래그해도 저장되고 추가 행에 이어져요', async () => {
  await render(table(2, 2))
  const { view } = editor()
  const cell = content().querySelector('td')!
  const cellPos = view.posAtDOM(cell, 0) - 1
  Object.defineProperty(cell, 'offsetWidth', { value: 100 })
  vi.spyOn(view, 'posAtCoords').mockReturnValue(null)
  await act(async () => { view.dispatch(view.state.tr.setMeta(columnResizingPluginKey, { setHandle: cellPos })) })
  await act(async () => {
    cell.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0, clientX: 100 }))
    window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, button: 0, clientX: 150 }))
  })
  await hoverTable()
  await act(async () => { addControls('row')[0].click() })
  const saved = document.createElement('div')
  saved.innerHTML = bodyToSave(editor().getHTML())
  expect([...saved.querySelectorAll('tr > :first-child')].map((node) => node.getAttribute('style'))).toEqual(['width: 150px', 'width: 150px', 'width: 150px'])
})

it.each([[96, 96, 96], [96, 140, 110]])('첫 열을 조절해도 다른 열의 폭을 유지하고 새 열·행에도 알맞은 폭을 저장해요(%i, %i, %i)', async (first, second, third) => {
  await render(table(3, 3))
  const { view } = editor()
  const widths = [first, second, third]
  const rowCells = [...content().querySelectorAll('tr:first-child td')]
  rowCells.forEach((cell, index) => Object.defineProperty(cell, 'offsetWidth', { value: widths[index] }))
  const cell = rowCells[0]
  const cellPos = view.posAtDOM(cell, 0) - 1
  vi.spyOn(view, 'posAtCoords').mockReturnValue(null)
  await act(async () => { view.dispatch(view.state.tr.setMeta(columnResizingPluginKey, { setHandle: cellPos })) })
  await act(async () => { cell.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0, clientX: first })) })
  await act(async () => { window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, button: 0, clientX: 177 })) })
  const savedWidths = () => {
    const el = document.createElement('div')
    el.innerHTML = bodyToSafeHtml(bodyToSave(editor().getHTML()))
    return [...el.querySelectorAll('tr')].map((row) => [...row.querySelectorAll('td, th')].map((cell) => (cell as HTMLElement).style.width))
  }
  const original = ['177px', `${second}px`, `${third}px`]
  expect(savedWidths()).toEqual(Array(3).fill(original))

  await hoverTable()
  await act(async () => { addControls('col')[0].click() })
  const added = ['177px', '96px', `${second}px`, `${third}px`]
  expect(savedWidths()).toEqual(Array(3).fill(added))
  await act(async () => { addControls('row')[0].click() })
  expect(savedWidths()).toEqual(Array(4).fill(added))
})

async function startColumnResize() {
  const { view } = editor()
  const firstRow = [...content().querySelectorAll('tr:first-child > *')]
  firstRow.forEach((cell) => Object.defineProperty(cell, 'offsetWidth', { configurable: true, value: 96 }))
  const cell = firstRow[0]
  const cellPos = view.posAtDOM(cell, 0) - 1
  vi.spyOn(view, 'posAtCoords').mockReturnValue(null)
  await act(async () => {
    view.dispatch(view.state.tr.setMeta(columnResizingPluginKey, { setHandle: cellPos }))
    cell.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0, clientX: 100 }))
  })
}

it('열 경계를 누르고 그대로 놓으면 문서와 되돌리기 기록이 바뀌지 않아요', async () => {
  await render(table(2, 3) + '<p></p>')
  const original = editor().getJSON()
  const originalCols = [...content().querySelectorAll('col')].map((col) => col.style.width)
  await startColumnResize()
  const afterDown = editor().getJSON()
  await act(async () => { window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, button: 0, clientX: 100 })) })
  expect(afterDown).toEqual(original)
  expect(editor().getJSON()).toEqual(original)
  expect([...content().querySelectorAll('col')].map((col) => col.style.width)).toEqual(originalCols)
  expect(editor().can().undo()).toBe(false)
})

it('첫 열을 조절하기 전에는 문서가 바뀌지 않고 오래 끌어도 되돌리기 한 번으로 복구돼요', async () => {
  await render(table(2, 3) + '<p></p>')
  const original = editor().getJSON()
  const originalCols = [...content().querySelectorAll('col')].map((col) => col.style.width)
  const now = Date.now()
  const date = vi.spyOn(Date, 'now').mockReturnValue(now)
  try {
    await startColumnResize()
    const afterDown = editor().getJSON()
    date.mockReturnValue(now + 900)
    await act(async () => { window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, button: 0, clientX: 180 })) })
    const resized = bodyToSave(editor().getHTML())
    await act(async () => { editor().commands.undo() })
    expect(afterDown).toEqual(original)
    expect(resized).toContain('width: 176px')
    expect(editor().getJSON()).toEqual(original)
    expect([...content().querySelectorAll('col')].map((col) => col.style.width)).toEqual(originalCols)
    expect(editor().can().undo()).toBe(false)
  } finally {
    date.mockRestore()
  }
})

it('표를 넣은 직후 열을 조절해도 되돌리기 한 번으로 표 삽입까지 취소하지 않아요', async () => {
  await render()
  const date = vi.spyOn(Date, 'now').mockReturnValue(Date.now())
  try {
    await click('표 넣기')
    const original = editor().getJSON()
    await startColumnResize()
    await act(async () => { window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, button: 0, clientX: 180 })) })
    await act(async () => { editor().commands.undo() })
    expect(editor().getJSON()).toEqual(original)
    expect(editor().can().undo()).toBe(true)
  } finally {
    date.mockRestore()
  }
})

it('열 드래그 ESC 취소 후 놓아도 크기는 저장되지 않아요', async () => {
  await render(table(2, 3) + '<p></p>')
  const original = editor().getJSON()
  const originalCols = [...content().querySelectorAll('col')].map((col) => col.style.width)
  await startColumnResize()
  await act(async () => {
    content().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
    window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, button: 0, clientX: 180 }))
  })
  expect(editor().getJSON()).toEqual(original)
  expect([...content().querySelectorAll('col')].map((col) => col.style.width)).toEqual(originalCols)
  expect(editor().can().undo()).toBe(false)
})

async function startRowResize() {
  const row = content().querySelector('tr')!
  vi.spyOn(row, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 200, 50))
  await hoverTable()
  const handle = content().querySelector<HTMLElement>('.rte-row-resize')!
  await act(async () => {
    handle.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0, clientY: 50 }))
    window.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, buttons: 1, clientY: 80 }))
  })
}

it.each(['Escape', '우클릭', '우클릭 시작', '버튼 없음', 'blur'])('행 드래그 %s 취소 뒤 놓아도 높이를 저장하지 않아요', async (cause) => {
  await render(table(2, 2))
  const original = editor().getJSON()
  await startRowResize()
  expect(content().querySelector('.rte-row-resize.dragging')).not.toBeNull()
  await act(async () => {
    if (cause === 'Escape') window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    else if (cause === '우클릭') window.dispatchEvent(new MouseEvent('mouseup', { button: 2, clientY: 80 }))
    else if (cause === '우클릭 시작') window.dispatchEvent(new MouseEvent('mousedown', { button: 2, clientY: 80 }))
    else if (cause === '버튼 없음') window.dispatchEvent(new MouseEvent('mousemove', { buttons: 0, clientY: 80 }))
    else window.dispatchEvent(new Event('blur'))
    window.dispatchEvent(new MouseEvent('mouseup', { button: 0, clientY: 150 }))
  })
  expect(editor().getJSON()).toEqual(original)
  expect(content().querySelector('.rte-row-resize.dragging')).toBeNull()
})

it('행 드래그 중 편집기를 닫으면 모든 드래그 리스너를 해제해요', async () => {
  await render(table(2, 2))
  const add = vi.spyOn(window, 'addEventListener')
  const remove = vi.spyOn(window, 'removeEventListener')
  try {
    await startRowResize()
    const types = ['mousemove', 'mousedown', 'mouseup', 'blur', 'keydown']
    const registered = add.mock.calls.filter(([type]) => types.includes(type))
    await act(async () => root.render(null))
    // 등록된 콜백 자체가 해제됐는지 확인해서 다른 리스너 제거와 구분해요.
    expect(registered.map(([type]) => type).sort()).toEqual(types.sort())
    for (const [type, callback] of registered) {
      expect(remove.mock.calls.some(([removedType, removed]) => removedType === type && removed === callback)).toBe(true)
    }
  } finally {
    add.mockRestore()
    remove.mockRestore()
  }
})

it('행·열 호버 버튼의 접근 가능한 이름에 위치 번호가 있어요', async () => {
  await render(table(3, 3))
  await hoverTable()
  expect(addControls('row').map((button) => button.getAttribute('aria-label'))).toEqual(['1행 아래에 행 추가', '2행 아래에 행 추가', '3행 아래에 행 추가'])
  expect(addControls('col').map((button) => button.getAttribute('aria-label'))).toEqual(['1열 오른쪽에 열 추가', '2열 오른쪽에 열 추가', '3열 오른쪽에 열 추가'])
})

it('콜아웃 플로팅 도구는 선택 위치에 따라 표시되고 ESC로 닫혀요', async () => {
  await render('<p>앞</p><div class="callout callout-info"><p>안내</p></div><p>뒤</p>')
  const toolbar = () => box.querySelector<HTMLElement>('[aria-label="콜아웃 편집"]')
  expect(toolbar()).toBeNull()
  await act(async () => { editor().commands.setTextSelection(6) })
  expect(toolbar()?.getAttribute('role')).toBe('toolbar')
  expect(content().compareDocumentPosition(toolbar()!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  await act(async () => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })) })
  expect(toolbar()).toBeNull()
  await act(async () => { editor().commands.setTextSelection(7) })
  expect(toolbar()).not.toBeNull()
  await act(async () => { editor().commands.setTextSelection(1) })
  expect(toolbar()).toBeNull()
})

it('콜아웃 색·아이콘을 각각 변경하고 한 번씩 실행 취소해요', async () => {
  await render('<div class="callout callout-info"><p>안내</p></div>')
  await act(async () => { editor().commands.setTextSelection(2) })
  const html = () => bodyToSave(editor().getHTML())
  await click('콜아웃 색 주황')
  expect(html()).toBe('<div class="callout callout-c-orange callout-i-info"><p>안내</p></div>')
  await click('콜아웃 아이콘 별')
  expect(html()).toContain('callout-c-orange callout-i-star')
  expect(box.querySelector('[aria-label="콜아웃 아이콘 별"]')?.getAttribute('aria-pressed')).toBe('true')
  await click('되돌리기')
  expect(html()).not.toContain('callout-i-star')
  expect(html()).toContain('callout-c-orange')
  for (const name of ['콜아웃 정보', '콜아웃 성공', '콜아웃 주의', '콜아웃 경고']) expect(box.querySelector(`[aria-label="${name}"]`)).toBeNull()
})

it('콜아웃의 색과 아이콘을 불러오고 붙여넣고 저장할 때 보존해요', async () => {
  const custom = '<div class="callout callout-c-gray callout-i-flag"><p>알림</p></div>'
  await render(custom + '<p>끝</p>')
  expect(bodyToSave(editor().getHTML())).toContain(custom)
  await act(async () => { editor().commands.setTextSelection(editor().state.doc.content.size - 1) })
  await paste('<div class="callout-i-bulb callout-c-red callout callout-info"><p>새 글</p></div>')
  expect(bodyToSave(editor().getHTML())).toContain('<div class="callout callout-c-red callout-i-bulb"><p>새 글</p></div>')
})

it('위에 자리가 없으면 콜아웃 도구가 서식 툴바를 가리지 않고 아래로 뒤집혀요', async () => {
  await render('<div class="callout callout-info"><p>안내</p></div>')
  const rect = (top: number, bottom: number) => ({ top, bottom, left: 0, right: 800, width: 800, height: bottom - top, x: 0, y: top, toJSON: () => ({}) }) as DOMRect
  const spies = [
    vi.spyOn(box.querySelector('.rte-bar')!, 'getBoundingClientRect').mockReturnValue(rect(100, 150)),
    vi.spyOn(content(), 'getBoundingClientRect').mockReturnValue(rect(150, 500)),
    vi.spyOn(content().querySelector('.callout')!, 'getBoundingClientRect').mockReturnValue(rect(170, 220)),
    vi.spyOn(box.querySelector('.rte')!, 'getBoundingClientRect').mockReturnValue(rect(100, 500)),
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(50),
  ]
  await act(async () => { editor().commands.setTextSelection(2) })
  expect(box.querySelector<HTMLElement>('[aria-label="콜아웃 편집"]')!.style.top).toBe('226px')
  spies.forEach((spy) => spy.mockRestore())
})

it('위아래 모두 좁으면 콜아웃 도구를 화면 아래쪽에 붙여 글을 덜 가려요', async () => {
  await render('<div class="callout callout-info"><p>안내</p></div>')
  const rect = (top: number, bottom: number) => ({ top, bottom, left: 0, right: 800, width: 800, height: bottom - top, x: 0, y: top, toJSON: () => ({}) }) as DOMRect
  const end = window.innerHeight - 8
  const spies = [
    vi.spyOn(content(), 'getBoundingClientRect').mockReturnValue(rect(end - 80, end + 200)),
    vi.spyOn(content().querySelector('.callout')!, 'getBoundingClientRect').mockReturnValue(rect(end - 70, end - 20)),
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(50),
  ]
  await act(async () => { editor().commands.setTextSelection(2) })
  expect(box.querySelector<HTMLElement>('[aria-label="콜아웃 편집"]')!.style.top).toBe(`${end - 50}px`)
  spies.forEach((spy) => spy.mockRestore())
})

// Excel 범위를 복사하면 글·HTML과 함께 그림(image/png) 파일도 클립보드에 담겨요.
const pasteWithImage = (html: string, text: string) => act(async () => {
  const event = new Event('paste', { bubbles: true, cancelable: true })
  const png = new File(['x'], 'image.png', { type: 'image/png' })
  Object.defineProperty(event, 'clipboardData', { value: { ...transfer(html, text), files: [png] } })
  content().dispatchEvent(event)
})

it('글·HTML과 그림 파일이 함께 있는 붙여넣기는 사진 알림 없이 글을 넣어요', async () => {
  await render()
  await pasteWithImage(table(2, 2), '가\t가\n가\t가')
  expect(content().querySelectorAll('tr')).toHaveLength(2)
  expect(notify).not.toHaveBeenCalledWith('사진은 올릴 수 없어요')
})

it('그림 파일만 붙여 넣으면 사진 알림을 띄워요', async () => {
  await render()
  await pasteWithImage('', '')
  expect(notify).toHaveBeenCalledWith('사진은 올릴 수 없어요')
  expect(content().textContent).toBe('')
})

it('그림 파일이 함께 있어도 표 한도 안내가 마지막 알림으로 남아요', async () => {
  await render()
  await pasteWithImage(table(11, 2), '가\t가')
  expect(content().querySelector('table')).toBeNull()
  expect(notify).toHaveBeenLastCalledWith('표는 최대 10행 6열까지 만들 수 있어요. 넘는 표는 일반 글로 바꿨어요')
})

// 목록 편집기(Slate/Plate 계열)는 항목마다 <div class="slate-indent-N"> 안에 목록 태그를 하나씩 따로 담아 내보내요.
const slateItem = (indent: number, tag: 'ul' | 'ol', text: string, start?: number) =>
  `<div data-slate-node="element" class="slate-p slate-indent-${indent} m-0 px-0 py-1" style="position: relative; margin-left: ${indent * 24}px;">`
  + `<${tag} class="relative m-0 p-0"${start ? ` start="${start}"` : ''} style="list-style-type: ${tag === 'ol' ? 'decimal' : 'disc'};">`
  + `<li><span data-slate-node="text"><span data-slate-leaf="true"><span data-slate-string="true">${text}</span></span></span></li></${tag}></div>`
const slateList = '<h2 class="slate-h2">핀테크 회사가 주니어에게 기대하는 것</h2>'
  + slateItem(1, 'ol', '사용자의 불편을 보는 눈') + slateItem(2, 'ul', '누가 어디서 막히는지 찾는다.')
  + slateItem(1, 'ol', '복잡한 흐름을 이해하는 힘', 2) + slateItem(2, 'ul', '얽힌 흐름을 끝까지 따라간다.')
  + slateItem(1, 'ol', '규범의 취지를 이해하는 힘', 3) + slateItem(2, 'ul', '이 규칙은 누구를 보호하나?') + slateItem(2, 'ul', '두 번째 하위 항목', 2)
  + slateItem(1, 'ol', '숫자 감각', 4) + slateItem(1, 'ol', '문서로 말하는 힘', 5)

it('들여쓰기로 나눠 담은 목록을 붙여 넣으면 번호가 이어지고 하위 목록이 안쪽에 들어가요', async () => {
  await render()
  await paste(slateList, '핀테크 회사가 주니어에게 기대하는 것\n1. 사용자의 불편을 보는 눈')
  expect(content().querySelectorAll('ol')).toHaveLength(1)
  const items = [...content().querySelectorAll(':scope > ol > li')]
  expect(items.map((li) => li.querySelector(':scope > p')?.textContent)).toEqual(
    ['사용자의 불편을 보는 눈', '복잡한 흐름을 이해하는 힘', '규범의 취지를 이해하는 힘', '숫자 감각', '문서로 말하는 힘'])
  expect([...items].map((li) => [...li.querySelectorAll(':scope > ul > li')].map((sub) => sub.textContent))).toEqual(
    [['누가 어디서 막히는지 찾는다.'], ['얽힌 흐름을 끝까지 따라간다.'], ['이 규칙은 누구를 보호하나?', '두 번째 하위 항목'], [], []])
  expect(content().querySelector('h2')?.textContent).toBe('핀테크 회사가 주니어에게 기대하는 것')
})

it('들여쓰기 목록이 세 단계이거나 종류가 바뀌어도 구조를 유지해요', async () => {
  await render()
  await paste(slateItem(1, 'ul', '가') + slateItem(2, 'ul', '나') + slateItem(3, 'ul', '다') + slateItem(1, 'ul', '라')
    + slateItem(1, 'ol', '마') + '<p>끝</p>' + slateItem(1, 'ul', '바'))
  const root = content()
  expect(root.querySelectorAll(':scope > ul')).toHaveLength(2)
  expect(root.querySelector(':scope > ul > li > ul > li > ul > li')?.textContent).toBe('다')
  expect(root.querySelectorAll(':scope > ul')[0].querySelectorAll(':scope > li')).toHaveLength(2)
  expect(root.querySelectorAll(':scope > ol > li')).toHaveLength(1)
})
