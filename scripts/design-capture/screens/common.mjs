// 공통 요소(CMP): 창·토스트·팝오버·메뉴처럼 눌러야 나오는 것들.
// CMP-00-components.html(모음 시안)은 캡처하지 않아요. tools/cmp00.py로 갱신해요.
import { click, clickText, waitDialog } from '../lib/capture.mjs'

// 게시판에서 버튼을 눌러 막는 창을 띄워요
const gate = (file, title, who, text) => ({
  file, title, who, path: '/board',
  after: async ({ page }) => { await clickText(page, 'button, a', text); await waitDialog(page) },
})
// 게시글의 작성자 이름을 눌러 카드 창을 띄워요
const authorCard = (file, title, path) => ({
  file, title, who: 'member', path,
  after: async ({ page }) => { await page.evaluate(() => document.querySelector('.post-meta .who a')?.click()); await waitDialog(page) },
})
const headerMenu = (file, title, who) => ({
  file, title, who, path: '/',
  after: async ({ page }) => { await click(page, '.me-button'); await page.waitForSelector('.me-menu', { timeout: 4000 }) },
})
const drawer = (file, title, who) => ({
  file, title, who, path: '/', width: 375,
  after: async ({ page }) => { await click(page, '.menu-btn'); await page.waitForTimeout(500) },
})

export default [
  {
    file: 'CMP-GATE-LOGIN', title: 'CMP-GATE-LOGIN 로그인 필요 창', who: 'guest', path: '/board',
    after: async ({ page }) => { await click(page, '.post-row a, .post-row'); await waitDialog(page) },
  },
  gate('CMP-GATE-PROFILE', 'CMP-GATE-PROFILE 프로필 등록 필요 창', 'noprofile', '글쓰기'),
  gate('CMP-GATE-PENDING', 'CMP-GATE-PENDING 승인 대기 안내 창 (+ 승인 대기 띠)', 'pending', '글쓰기'),
  {
    file: 'CMP-CONFIRM', title: 'CMP-CONFIRM 확인 창', who: 'member', path: '/board/p13',
    after: async ({ page }) => { await clickText(page, 'button', '삭제'); await waitDialog(page) },
  },
  {
    file: 'CMP-TOAST', title: 'CMP-TOAST 알림 토스트 (스크랩)', who: 'member', path: '/jobs/j03',
    after: async ({ page }) => { await clickText(page, '#main button', '스크랩'); await page.waitForSelector('.toast', { timeout: 4000 }) },
  },
  authorCard('CMP-MEMBER-MODAL', 'CMP-MEMBER-MODAL 카드 창 (수강생 카드)', '/board/p14'),
  authorCard('CMP-STAFF-CARD', 'CMP-STAFF-CARD 강사·매니저 간단 카드 (강사)', '/board/p29'),
  authorCard('CMP-STAFF-CARD-manager', 'CMP-STAFF-CARD 강사·매니저 간단 카드 (매니저)', '/board/p28'),
  {
    file: 'CMP-NOTI-POPOVER', title: 'CMP-NOTI-BELL·CMP-NOTI-POPOVER 알림 종과 팝오버', who: 'member', path: '/',
    after: async ({ page }) => { await click(page, '.notif-btn'); await page.waitForSelector('.notif-pop, .notif-panel, [role=dialog]', { timeout: 4000 }); await page.waitForTimeout(300) },
  },
  headerMenu('CMP-HEADER-MENU', 'CMP-HEADER 내 메뉴 펼침 (관리자 · 가입 승인 대기 수)', 'admin'),
  headerMenu('CMP-HEADER-MENU-pending', 'CMP-HEADER 내 메뉴 펼침 (승인 대기)', 'pending'),
  {
    // 개발계 전용 기능인데 데모에서도 모양만 보여 줘요(후보 목록은 앱의 가짜 데이터)
    file: 'CMP-PUBLISH-DIALOG', title: 'CMP-PUBLISH-DIALOG 운영계로 게시하기 창 (개발계 전용)', who: 'admin', path: '/admin',
    after: async ({ page }) => {
      await clickText(page, '.collect-actions button', '운영계로 게시하기')
      await waitDialog(page)
      await page.waitForSelector('[role=dialog] input[type=checkbox]', { timeout: 4000 })
    },
  },
  drawer('CMP-DRAWER', 'CMP-DRAWER 메뉴 서랍 (모바일)', 'member'),
  drawer('CMP-DRAWER-admin', 'CMP-DRAWER 메뉴 서랍 (관리자 · 승인 대기 수)', 'admin'),
]
