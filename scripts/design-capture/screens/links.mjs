// 앱 주소 → 시안 파일. 시안 안의 링크를 시안끼리 잇는 데 써요. 같은 종류의 화면은 대표 시안 하나로 이어요.
// 위에서부터 처음 맞는 규칙을 써요. 맞는 규칙이 없으면 '#'이 돼요. 새 화면 주소가 생기면 여기에도 더해요.
export const LINKS = [
  [/^\/$/, 'SCR-HOME-01-home'], [/^\/login$/, 'SCR-AUTH-01-login'], [/^\/signup$/, 'SCR-AUTH-02-signup'],
  [/^\/onboarding\/profile$/, 'SCR-PROF-01-onboarding'], [/^\/board$/, 'SCR-BOARD-01-board'], [/^\/board\/new$/, 'SCR-BOARD-03-write'],
  [/^\/board\/[^/]+\/edit$/, 'SCR-BOARD-04-edit'], [/^\/board\/[^/]+$/, 'SCR-BOARD-02-post'], [/^\/members$/, 'SCR-MEM-01-members'],
  [/^\/jobs$/, 'SCR-JOB-01-jobs'], [/^\/jobs\/[^/]+$/, 'SCR-JOB-02-job-detail'], [/^\/news$/, 'SCR-NEWS-01-news'],
  [/^\/news\/[^/]+$/, 'SCR-NEWS-02-news-detail'], [/^\/me\/profile\/edit$/, 'SCR-MY-02-profile-edit'], [/^\/me\/withdraw$/, 'SCR-MY-03-withdraw'],
  [/^\/me\/scraps(\/jobs|\/news)?$/, 'SCR-MY-01-mypage-scraps'], [/^\/me\/activity$/, 'SCR-MY-01-mypage-activity'], [/^\/me(\/profile)?$/, 'SCR-MY-01-mypage'],
  [/^\/privacy$/, 'SCR-ETC-01-privacy'], [/^\/privacy\/2026-12-21$/, 'SCR-ETC-01-privacy-archive'], [/^\/terms$/, 'SCR-ETC-02-terms'],
  [/^\/admin$/, 'SCR-ADMIN-06-collect'], [/^\/admin\/jobs$/, 'SCR-ADMIN-01-jobs'], [/^\/admin\/jobs\/[^/]+$/, 'SCR-ADMIN-02-job-form'],
  [/^\/admin\/news$/, 'SCR-ADMIN-03-news'], [/^\/admin\/news\/[^/]+$/, 'SCR-ADMIN-04-news-form'], [/^\/admin\/users$/, 'SCR-ADMIN-05-users'],
  [/^\/admin\/posts$/, 'SCR-ADMIN-09-posts'], [/^\/admin\/notices$/, 'SCR-ADMIN-07-notices'], [/^\/admin\/approvals$/, 'SCR-ADMIN-08-approvals'],
]
