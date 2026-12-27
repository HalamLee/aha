// 홈(SCR-HOME), 로그인·가입(SCR-AUTH)
import { clickText, go, has, loginAs, settle } from '../lib/capture.mjs'

// 비로그인 로그인 화면에서 [Google] 버튼을 눌러 처음 가입하는 사람 화면으로 가요
const newcomer = async (page) => {
  await clickText(page, 'button, a', 'Google')
  await page.waitForURL('**/signup*', { timeout: 6000 })
  await settle(page)
}

export default [
  { file: 'SCR-HOME-01-home-guest', title: 'SCR-HOME-01 홈 (비로그인)', who: 'guest', path: '/' },
  { file: 'SCR-HOME-01-home-noprofile', title: 'SCR-HOME-01 홈 (프로필 미등록)', who: 'noprofile', path: '/' },
  { file: 'SCR-HOME-01-home-pending', title: 'SCR-HOME-01 홈 (승인 대기)', who: 'pending', path: '/' },
  { file: 'SCR-HOME-01-home', title: 'SCR-HOME-01 홈 (프로필 등록 완료)', who: 'member', path: '/' },
  { file: 'SCR-AUTH-01-login', title: 'SCR-AUTH-01 로그인', who: 'guest', path: '/login' },
  { file: 'SCR-AUTH-01-login-error', title: 'SCR-AUTH-01 로그인 (실패 안내)', who: 'guest', path: '/login?error=1' },
  { file: 'SCR-AUTH-02-signup', title: 'SCR-AUTH-02 가입 동의 + 회원 구분 (선택 전)', who: 'guest', path: '/login', after: ({ page }) => newcomer(page) },
  {
    file: 'SCR-AUTH-02-signup-staff', title: 'SCR-AUTH-02 가입 동의 + 회원 구분 (강사 고름)', who: 'guest', path: '/login',
    after: async ({ page }) => { await newcomer(page); await clickText(page, 'label, button', '강사'); await page.waitForTimeout(300) },
  },
  {
    // 관리자가 가입을 거절한 뒤 그 사람(i02)으로 들어오면 다시 고르는 화면이 떠요
    file: 'SCR-AUTH-02-signup-rejected', title: 'SCR-AUTH-02 가입 동의 + 회원 구분 (거절 뒤 다시 고르기)', who: 'admin', path: '/admin/approvals',
    after: async ({ page, app }) => {
      await clickText(page, 'button', '거절')
      await page.waitForTimeout(400)
      if (await has(page, '[role=dialog], [role=alertdialog]')) {
        await clickText(page, '[role=dialog] button, [role=alertdialog] button', '거절')
        await page.waitForTimeout(500)
      }
      await loginAs(page, 'i02')
      await go(page, app, '/')
      await page.waitForURL('**/signup*', { timeout: 6000 })
      await settle(page)
    },
  },
]
