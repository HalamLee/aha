// 마이페이지(SCR-MY), 관리자(SCR-ADMIN), 약관·처리방침·404(SCR-ETC)
import { click, loginAs } from '../lib/capture.mjs'

const openDropdownPanel = (page) => page.waitForSelector('.dd-panel', { timeout: 4000 })

export default [
  // ── 마이페이지 ──
  { file: 'SCR-MY-01-mypage', title: 'SCR-MY-01 마이페이지', who: 'member', path: '/me' },
  { file: 'SCR-MY-01-mypage-empty', title: 'SCR-MY-01 마이페이지 (스크랩 없음)', who: 'member', path: '/me/scraps', before: ({ page }) => loginAs(page, 'u02') },
  { file: 'SCR-MY-01-mypage-pending', title: 'SCR-MY-01 내 프로필 (승인 대기)', who: 'pending', path: '/me' },
  { file: 'SCR-MY-01-mypage-scraps', title: 'SCR-MY-01 마이페이지 (스크랩)', who: 'member', path: '/me/scraps' },
  { file: 'SCR-MY-01-mypage-activity', title: 'SCR-MY-01 마이페이지 (내 활동)', who: 'member', path: '/me/activity' },
  { file: 'SCR-MY-02-profile-edit', title: 'SCR-MY-02 프로필 수정', who: 'member', path: '/me/profile/edit' },
  { file: 'SCR-MY-03-withdraw', title: 'SCR-MY-03 회원 탈퇴', who: 'member', path: '/me/withdraw' },
  // ── 관리자 ──
  { file: 'SCR-ADMIN-06-collect', title: 'SCR-ADMIN-06 수집 현황', who: 'admin', path: '/admin' },
  { file: 'SCR-ADMIN-01-jobs', title: 'SCR-ADMIN-01 채용공고 관리', who: 'admin', path: '/admin/jobs' },
  {
    file: 'SCR-ADMIN-01-jobs-pagesize', title: 'SCR-ADMIN-01 채용공고 관리 (표 개수 드롭다운 열림)', who: 'admin', path: '/admin/jobs',
    after: async ({ page }) => {
      await page.evaluate(() => [...document.querySelectorAll('.dd-btn')].find((b) => /개씩|개/.test(b.textContent))?.click())
      await openDropdownPanel(page)
    },
  },
  { file: 'SCR-ADMIN-02-job-form', title: 'SCR-ADMIN-02 채용공고 등록·수정', who: 'admin', path: '/admin/jobs/j01/edit' },
  { file: 'SCR-ADMIN-03-news', title: 'SCR-ADMIN-03 소식 관리', who: 'admin', path: '/admin/news' },
  { file: 'SCR-ADMIN-04-news-form', title: 'SCR-ADMIN-04 소식 등록·수정', who: 'admin', path: '/admin/news/n01/edit' },
  { file: 'SCR-ADMIN-05-users', title: 'SCR-ADMIN-05 회원 관리', who: 'admin', path: '/admin/users' },
  {
    file: 'SCR-ADMIN-05-users-dropdown', title: 'SCR-ADMIN-05 회원 관리 (회원 구분 드롭다운 열림)', who: 'admin', path: '/admin/users',
    after: async ({ page }) => { await click(page, '.dd-btn'); await openDropdownPanel(page) },
  },
  { file: 'SCR-ADMIN-07-notices', title: 'SCR-ADMIN-07 공지 등록·관리', who: 'admin', path: '/admin/notices' },
  { file: 'SCR-ADMIN-08-approvals', title: 'SCR-ADMIN-08 가입 승인', who: 'admin', path: '/admin/approvals' },
  { file: 'SCR-ADMIN-09-posts', title: 'SCR-ADMIN-09 게시글 관리', who: 'admin', path: '/admin/posts' },
  // ── 기타 ──
  { file: 'SCR-ETC-01-privacy', title: 'SCR-ETC-01 개인정보 처리방침', who: 'guest', path: '/privacy' },
  { file: 'SCR-ETC-01-privacy-archive', title: 'SCR-ETC-01 개인정보 처리방침 (이전 버전)', who: 'guest', path: '/privacy/2026-12-21' },
  { file: 'SCR-ETC-02-terms', title: 'SCR-ETC-02 이용약관', who: 'guest', path: '/terms' },
  { file: 'SCR-ETC-03-404', title: 'SCR-ETC-03 찾을 수 없음', who: 'member', path: '/없는주소' },
]
