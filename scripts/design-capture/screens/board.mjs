// 게시판(SCR-BOARD)
import { editStore } from '../lib/capture.mjs'

const editorReady = (page) => page.waitForSelector('.ProseMirror', { timeout: 8000 })
const clickAria = (page, label) => page.evaluate((l) => {
  const e = document.querySelector(`[aria-label="${l}"]`)
  if (!e) throw new Error('없음 ' + l)
  e.click()
}, label)

export default [
  { file: 'SCR-BOARD-01-board-guest', title: 'SCR-BOARD-01 게시판 목록 (비로그인)', who: 'guest', path: '/board' },
  { file: 'SCR-BOARD-01-board-noprofile', title: 'SCR-BOARD-01 게시판 목록 (프로필 미등록)', who: 'noprofile', path: '/board' },
  { file: 'SCR-BOARD-01-board-pending', title: 'SCR-BOARD-01 게시판 목록 (승인 대기)', who: 'pending', path: '/board' },
  { file: 'SCR-BOARD-01-board', title: 'SCR-BOARD-01 게시판 목록 (프로필 등록 완료)', who: 'member', path: '/board' },
  {
    file: 'SCR-BOARD-01-board-empty', title: 'SCR-BOARD-01 게시판 목록 (검색 결과 없음)', who: 'member', path: '/board',
    after: async ({ page }) => {
      await page.fill('label.search input', '없는검색어xyz')
      await page.waitForTimeout(500)
      await page.keyboard.press('Enter')
      await page.waitForFunction(() => /없어요/.test(document.querySelector('#main')?.innerText ?? ''), undefined, { timeout: 4000 })
    },
  },
  {
    // 시드 데이터에는 홍보 글이 없어서 저장소에 하나 넣고 찍어요
    file: 'SCR-BOARD-01-board-promo', title: 'SCR-BOARD-01 게시판 목록 (홍보 글이 있을 때)', who: 'member', path: '/board',
    before: ({ page }) => editStore(page, (s) => {
      s.db.posts.push({ id: 'p30', authorId: 'u03', category: 'promo', title: '다음 주 포트폴리오 모각작, 같이 하실 분 모아요', body: '수요일 저녁 7시, 영등포 강의실에서 같이 포트폴리오를 다듬어요.', views: 12, viewedBy: [], createdAt: '2026-12-18T20:00:00+09:00', pinned: false })
    }),
  },
  { file: 'SCR-BOARD-02-post', title: 'SCR-BOARD-02 게시글 상세', who: 'member', path: '/board/p14' },
  { file: 'SCR-BOARD-02-post-mine', title: 'SCR-BOARD-02 게시글 상세 (내 글)', who: 'member', path: '/board/p13' },
  { file: 'SCR-BOARD-02-post-noprofile', title: 'SCR-BOARD-02 게시글 상세 (프로필 미등록)', who: 'noprofile', path: '/board/p14' },
  { file: 'SCR-BOARD-02-post-pending', title: 'SCR-BOARD-02 게시글 상세 (승인 대기 · 읽기만)', who: 'pending', path: '/board/p14' },
  { file: 'SCR-BOARD-02-post-notice', title: 'SCR-BOARD-02 게시글 상세 (공지 · 관리자 글)', who: 'member', path: '/board/p00' },
  { file: 'SCR-BOARD-02-post-notice-admin', title: 'SCR-BOARD-02 게시글 상세 (관리자가 봄 · 이름 선택)', who: 'admin', path: '/board/p00' },
  { file: 'SCR-BOARD-03-write', title: 'SCR-BOARD-03 글쓰기', who: 'member', path: '/board/new', after: ({ page }) => editorReady(page) },
  { file: 'SCR-BOARD-03-write-notice', title: 'SCR-BOARD-03 글쓰기 (관리자 모드 · 공지 등록)', who: 'admin', path: '/board/new?as=admin', after: ({ page }) => editorReady(page) },
  {
    file: 'SCR-BOARD-03-write-editor', title: 'SCR-BOARD-03 글쓰기 (표·콜아웃 넣은 편집기)', who: 'member', path: '/board/new?category=promo',
    after: async ({ page }) => {
      await editorReady(page)
      await page.fill('input[placeholder*="제목"], input.input', '포트폴리오 모각작 같이 하실 분')
      await page.click('.ProseMirror')
      await page.keyboard.type('이번 주 수요일 저녁에 모여서 포트폴리오를 같이 다듬어요.')
      await page.keyboard.press('Enter')
      await clickAria(page, '표 넣기')
      await page.waitForSelector('.ProseMirror table')
      await page.waitForTimeout(300)
      await clickAria(page, '콜아웃 넣기')
      await page.waitForTimeout(400)
      await page.keyboard.type('장소는 영등포 강의실이에요.')
      await page.waitForTimeout(300)
    },
  },
  {
    file: 'SCR-BOARD-03-write-editor-color', title: 'SCR-BOARD-03 글쓰기 (글자색 고르기)', who: 'member', path: '/board/new',
    after: async ({ page }) => {
      await editorReady(page)
      await page.click('.ProseMirror')
      await page.keyboard.type('색을 입혀 볼 문장이에요')
      await page.keyboard.press('Shift+Home')
      await clickAria(page, '글자색')
      await page.waitForTimeout(400)
    },
  },
  { file: 'SCR-BOARD-04-edit', title: 'SCR-BOARD-04 글 수정', who: 'member', path: '/board/p13/edit', after: ({ page }) => editorReady(page) },
]
