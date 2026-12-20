import { act as settle, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeAll, beforeEach, expect, it } from 'vitest'
import { UiProvider } from '../components/Ui'
import { useStore } from '../store/context'
import { DemoStoreProvider } from '../store/DemoStore'
import { visiblePosts } from '../store/selectors'
import type { Store } from '../store/types'
import Admin from './Admin'
import PostPage from './Post'

// ADMIN-03: 남의 글 삭제는 게시글 상세가 아니라 관리자 화면(게시글 관리)에서만
let root: Root
let box: HTMLElement
let store: Store

function Spy() { store = useStore(); return null }
const show = (el: ReactNode) => settle(async () => root.render(<DemoStoreProvider><UiProvider><Spy />{el}</UiProvider></DemoStoreProvider>))
const button = (label: string, within: ParentNode = box) => [...within.querySelectorAll('button')].find((b) => b.textContent === label)
const asAdmin = async () => { await show(null); await settle(async () => store.demo!.setDemo('admin')) }

beforeAll(() => { Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true }) })
beforeEach(() => { localStorage.clear(); sessionStorage.clear(); box = document.body.appendChild(document.createElement('div')); root = createRoot(box) })
afterEach(async () => { await settle(async () => root.unmount()); box.remove() })

it('관리자도 게시글 상세에서는 남의 글을 삭제할 수 없어요', async () => {
  await asAdmin()
  const other = visiblePosts(store.db).find((p) => !p.asAdmin && p.authorId !== store.me!.id)!
  await show(<PostPage id={other.id} />)
  expect(box.querySelector('h1')!.textContent).toBe(other.title)
  expect(box.querySelector('.post-head .owner')).toBeNull()
})

it('내 글과 관리자 모드 글에는 수정·삭제가 있어요', async () => {
  await asAdmin()
  await settle(async () => { await store.act.createPost({ category: 'free', title: '내가 쓴 글', body: '<p>본문</p>' }) })
  const mine = visiblePosts(store.db).find((p) => p.title === '내가 쓴 글')!
  const notice = visiblePosts(store.db).find((p) => p.asAdmin)!
  for (const post of [mine, notice]) {
    await show(<PostPage key={post.id} id={post.id} />)
    expect(button('삭제', box.querySelector('.post-head .owner')!)).toBeTruthy()
  }
})

it('관리자 화면에서 남의 글을 찾아 삭제하면 게시판에서 사라져요', async () => {
  await asAdmin()
  const other = visiblePosts(store.db).find((p) => !p.asAdmin && p.authorId !== store.me!.id)!
  await show(<Admin path="/admin/posts" />)
  const row = () => [...box.querySelectorAll('tbody tr')].find((r) => r.querySelector('a')?.getAttribute('href') === `#/board/${other.id}`)
  await settle(async () => button('삭제', row()!)!.click())
  await settle(async () => button('삭제', document.querySelector('[role="dialog"], [role="alertdialog"]')!)!.click())
  expect(row()).toBeUndefined()
  expect(visiblePosts(store.db).some((p) => p.id === other.id)).toBe(false)
  expect(store.db.posts.find((p) => p.id === other.id)!.deletedBy).toBe('admin')
})
