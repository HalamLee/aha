// 채용공고(SCR-JOB), 소식(SCR-NEWS)
import { click, clickText } from '../lib/capture.mjs'

const openFilter = async (page, label) => {
  await clickText(page, '.dfilter-btn', label)
  await page.waitForSelector('.dfilter-panel')
}
const openDropdown = async (page) => {
  await click(page, '#main .dd-btn')
  await page.waitForSelector('.dd-panel', { timeout: 4000 })
}
const tableView = async (page) => {
  await click(page, '[aria-label="표 보기"]')
  await page.waitForSelector('table, .list-table, [role=table], .tbl', { timeout: 4000 })
  await page.waitForTimeout(300)
}
const emptyResult = (page) => page.waitForFunction(() => /없어요/.test(document.querySelector('#main')?.innerText ?? ''), undefined, { timeout: 4000 })

export default [
  // ── 채용공고 ──
  { file: 'SCR-JOB-01-jobs', title: 'SCR-JOB-01 채용공고', who: 'member', path: '/jobs' },
  { file: 'SCR-JOB-01-jobs-guest', title: 'SCR-JOB-01 채용공고 (비로그인 · 목록 열람)', who: 'guest', path: '/jobs' },
  { file: 'SCR-JOB-01-jobs-pending', title: 'SCR-JOB-01 채용공고 (승인 대기 · 목록 열람)', who: 'pending', path: '/jobs' },
  { file: 'SCR-JOB-01-jobs-domain', title: 'SCR-JOB-01 채용공고 (도메인 드롭다운 열림)', who: 'member', path: '/jobs', after: ({ page }) => openFilter(page, '도메인') },
  { file: 'SCR-JOB-01-jobs-domain-picked', title: 'SCR-JOB-01 채용공고 (도메인 두 개 고름)', who: 'member', path: '/jobs?domain=fintech,finance', after: ({ page }) => openFilter(page, '도메인') },
  { file: 'SCR-JOB-01-jobs-filtered', title: 'SCR-JOB-01 채용공고 (도메인 필터 적용 · 칩 + 모두 지우기)', who: 'member', path: '/jobs?domain=fintech,finance' },
  { file: 'SCR-JOB-01-jobs-empty', title: 'SCR-JOB-01 채용공고 (필터 결과 없음)', who: 'member', path: '/jobs?tab=always&domain=finance', after: ({ page }) => emptyResult(page) },
  { file: 'SCR-JOB-01-jobs-table', title: 'SCR-JOB-01 채용공고 (표 보기)', who: 'member', path: '/jobs', after: ({ page }) => tableView(page) },
  { file: 'SCR-JOB-01-jobs-sort', title: 'SCR-JOB-01 채용공고 (정렬 드롭다운 열림)', who: 'member', path: '/jobs', after: ({ page }) => openDropdown(page) },
  { file: 'SCR-JOB-01-jobs-region', title: 'SCR-JOB-01 채용공고 (지역 필터 열림)', who: 'member', path: '/jobs?region=gyeonggi', after: ({ page }) => openFilter(page, '지역') },
  {
    file: 'SCR-JOB-01-jobs-tooltip', title: 'SCR-JOB-01 채용공고 (지역 안내 툴팁)', who: 'member', path: '/jobs',
    after: async ({ page }) => {
      await page.evaluate(() => document.querySelector('.tip-btn')?.focus())
      await page.hover('.tip-btn')
      await page.waitForSelector('[role=tooltip], .tip', { timeout: 4000 })
    },
  },
  { file: 'SCR-JOB-01-jobs-always', title: 'SCR-JOB-01 채용공고 (상시 채용 탭)', who: 'member', path: '/jobs?tab=always' },
  { file: 'SCR-JOB-01-jobs-closed', title: 'SCR-JOB-01 채용공고 (마감된 공고 탭)', who: 'member', path: '/jobs?tab=closed' },
  { file: 'SCR-JOB-02-job-detail', title: 'SCR-JOB-02 채용공고 상세', who: 'member', path: '/jobs/j01' },
  { file: 'SCR-JOB-02-job-detail-closed', title: 'SCR-JOB-02 채용공고 상세 (마감)', who: 'member', path: '/jobs/j11' },
  { file: 'SCR-JOB-02-job-detail-guest', title: 'SCR-JOB-02 채용공고 상세 (비로그인)', who: 'guest', path: '/jobs/j01' },
  // ── 소식 ──
  { file: 'SCR-NEWS-01-news', title: 'SCR-NEWS-01 소식', who: 'member', path: '/news' },
  { file: 'SCR-NEWS-01-news-guest', title: 'SCR-NEWS-01 소식 (비로그인)', who: 'guest', path: '/news' },
  { file: 'SCR-NEWS-01-news-empty', title: 'SCR-NEWS-01 소식 (빈 상태)', who: 'member', path: '/news?q=없는검색어xyz', after: ({ page }) => emptyResult(page) },
  { file: 'SCR-NEWS-01-news-table', title: 'SCR-NEWS-01 소식 (표 보기)', who: 'member', path: '/news', after: ({ page }) => tableView(page) },
  { file: 'SCR-NEWS-01-news-search', title: 'SCR-NEWS-01 소식 (검색 + 뉴스레터·매체 필터 열림)', who: 'member', path: '/news?q=PM', after: ({ page }) => openDropdown(page) },
  { file: 'SCR-NEWS-02-news-detail', title: 'SCR-NEWS-02 소식 상세', who: 'member', path: '/news/n01' },
  { file: 'SCR-NEWS-02-news-detail-guest', title: 'SCR-NEWS-02 소식 상세 (비로그인)', who: 'guest', path: '/news/n01' },
  { file: 'SCR-NEWS-02-news-detail-dev', title: 'SCR-NEWS-02 소식 상세 (개발 소식 · 원문 링크만)', who: 'member', path: '/news/n11' },
]
