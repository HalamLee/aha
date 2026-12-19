import { act, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { StoreCtx } from '../store/context'
import { DemoStoreProvider } from '../store/DemoStore'
import { useStore } from '../store/AppStore'
import type { Post } from '../mock'
import { Comments } from './Comments'
import { UiProvider } from './Ui'

// QA-ERR-02·SECURITY-REVIEW 재검증 2: 댓글 저장이 실패하면 쓴 글을 그대로 두고, 해가 없는 숨은 글자는 지워서 보내요
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let root: Root
let box: HTMLDivElement
let sent: string[]
let failNext: boolean

/** 데모 저장소의 댓글 등록만 가로채요: 보낸 본문을 모으고, failNext면 서버 실패처럼 거절해요 */
function Intercept({ children }: { children: ReactNode }) {
  const store = useStore()
  const addComment: typeof store.act.addComment = (postId, body, parentId, asAdmin) => {
    sent.push(body)
    return failNext ? Promise.reject(new Error('network')) : store.act.addComment(postId, body, parentId, asAdmin)
  }
  return <StoreCtx.Provider value={{ ...store, act: { ...store.act, addComment } }}>{children}</StoreCtx.Provider>
}

function PostComments() {
  const post = useStore().db.posts.find((p) => !p.deletedAt) as Post
  return <Comments post={post} />
}

async function render() {
  await act(async () => {
    root.render(<DemoStoreProvider><Intercept><UiProvider><PostComments /></UiProvider></Intercept></DemoStoreProvider>)
  })
}

const textarea = () => box.querySelector<HTMLTextAreaElement>('textarea')!

async function type(value: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(textarea(), value)
    textarea().dispatchEvent(new Event('input', { bubbles: true }))
  })
}

async function submit() {
  const button = [...box.querySelectorAll<HTMLButtonElement>('.c-input button')].find((b) => b.textContent === '등록')!
  await act(async () => { button.click() })
}

const errorText = () => box.querySelector('.c-input .field-error')?.textContent

beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
  sent = []
  failNext = false
  box = document.createElement('div')
  document.body.appendChild(box)
  root = createRoot(box)
})

afterEach(async () => {
  await act(async () => root.unmount())
  box.remove()
})

describe('댓글 입력', () => {
  it('저장이 실패하면 쓴 댓글이 입력 칸에 그대로 남아요', async () => {
    await render()
    failNext = true
    await type('가상 댓글이에요')
    await submit()
    expect(sent).toEqual(['가상 댓글이에요'])
    expect(textarea().value).toBe('가상 댓글이에요')
  })

  it('저장이 되면 입력 칸을 비워요', async () => {
    await render()
    await type('가상 댓글이에요')
    await submit()
    expect(textarea().value).toBe('')
  })

  it('폭 없는 빈칸은 지워서 보내고, ZWJ만이면 "필수 항목이에요", 방향 뒤집기는 보내지 않고 알려요', async () => {
    await render()
    await type('반가\u200b워요\ufeff')
    await submit()
    expect(sent).toEqual(['반가워요'])

    await type('\u200d\u200b')
    await submit()
    expect(errorText()).toBe('필수 항목이에요')

    await type('방향\u202e뒤집기')
    await submit()
    expect(errorText()).toContain('보이지 않는 특수 글자')
    expect(sent).toEqual(['반가워요'])
    expect(textarea().value).toBe('방향\u202e뒤집기')
  })
})
