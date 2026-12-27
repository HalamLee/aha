// 프로필 등록(SCR-PROF), 수강생 목록(SCR-MEM)
import { fileURLToPath } from 'node:url'

const PHOTO = fileURLToPath(new URL('../assets/photo.png', import.meta.url))

export default [
  { file: 'SCR-PROF-01-onboarding', title: 'SCR-PROF-01 프로필 등록 (수강생)', who: 'noprofile', path: '/onboarding/profile' },
  { file: 'SCR-PROF-01-onboarding-staff', title: 'SCR-PROF-01 프로필 등록 (강사·매니저 · 승인 대기 중 미리 등록)', who: 'pending', path: '/onboarding/profile' },
  {
    file: 'SCR-PROF-01-onboarding-photo-crop', title: 'SCR-PROF-01 프로필 등록 (사진 크기 조절·자르기)', who: 'noprofile', path: '/onboarding/profile',
    after: async ({ page }) => {
      await page.setInputFiles('input[type=file]', [PHOTO])
      await page.waitForSelector('[role=dialog], .cropper, .crop', { timeout: 6000 })
      await page.waitForTimeout(500)
    },
  },
  { file: 'SCR-MEM-01-members', title: 'SCR-MEM-01 수강생 목록', who: 'member', path: '/members' },
  { file: 'SCR-MEM-01-members-noprofile', title: 'SCR-MEM-01 수강생 목록 (프로필 미등록)', who: 'noprofile', path: '/members' },
  { file: 'SCR-MEM-01-members-pending', title: 'SCR-MEM-01 수강생 목록 (승인 대기 · 잠금)', who: 'pending', path: '/members' },
  {
    file: 'SCR-MEM-01-members-empty', title: 'SCR-MEM-01 수강생 목록 (빈 상태)', who: 'member', path: '/members',
    after: async ({ page }) => {
      await page.waitForSelector('.member-grid', { timeout: 8000 })
      // 데모에는 수강생이 항상 있어서, 화면의 Empty 컴포넌트(bits.tsx)와 같은 마크업을 목록 자리에 넣어요
      await page.evaluate(() => {
        const grid = document.querySelector('.member-grid')
        const users = '<svg class="icon icon-lg" viewBox="0 0 24 24" aria-hidden="true"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/></svg>'
        grid.outerHTML = `<div class="empty"><span class="empty-mark">${users}</span><h3>아직 등록된 수강생이 없어요</h3><p>프로필을 등록한 수강생이 여기에 보여요.</p></div>`
        const n = [...document.querySelectorAll('#main h1 ~ *, #main .count, #main span')].find((e) => /\d+명/.test(e.textContent) && e.children.length === 0)
        if (n) n.textContent = n.textContent.replace(/\d+명/, '0명')
      })
    },
  },
]
