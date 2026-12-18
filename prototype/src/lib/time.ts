// SPEC 3절 시간 표시(한국 시간) · JOB-02 마감 표시.

const TZ = 'Asia/Seoul'
const parts = (d: Date) => {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
      .formatToParts(d).map((x) => [x.type, x.value]),
  )
  return { y: +p.year, m: +p.month, d: +p.day, h: +p.hour, min: +p.minute, ymd: `${p.year}-${p.month}-${p.day}` }
}

export const todayYmd = () => parts(new Date()).ymd
export const nowIso = () => new Date().toISOString()

const pad = (n: number) => String(n).padStart(2, '0')
const yymmdd = (a: { y: number; m: number; d: number }) => `${pad(a.y % 100)}.${pad(a.m)}.${pad(a.d)}`

/** "방금" · "n분 전" · "오후 3:20" · "26.12.21" (오늘이 아니면 연도 두 자리까지) */
export function relTime(iso: string): string {
  const t = new Date(iso)
  const diff = Date.now() - t.getTime()
  if (diff < 60_000) return '방금'
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}분 전`
  const a = parts(t)
  const n = parts(new Date())
  if (a.ymd === n.ymd) return `${a.h < 12 ? '오전' : '오후'} ${a.h % 12 || 12}:${String(a.min).padStart(2, '0')}`
  return yymmdd(a)
}

/** 목록용 날짜: 오늘은 시각, 그 밖에는 "26.12.21" */
export const listDate = relTime

/** "26.12.18 오전 9:42" */
export function fullTime(iso: string): string {
  const a = parts(new Date(iso))
  return `${yymmdd(a)} ${a.h < 12 ? '오전' : '오후'} ${a.h % 12 || 12}:${pad(a.min)}`
}

/** "26.12.18" */
export const dateOnly = (iso: string) => yymmdd(parts(new Date(iso)))

/** 표·상태 줄용: "26.12.18 07:03" (24시간) */
export function stampTime(iso: string): string {
  const a = parts(new Date(iso))
  return `${yymmdd(a)} ${pad(a.h)}:${pad(a.min)}`
}

/** 소식 발행일: 오늘이면 "오늘", 아니면 "26.12.18" */
export function newsDate(iso: string): string {
  const a = parts(new Date(iso))
  if (a.ymd === todayYmd()) return '오늘'
  return relTime(iso)
}

const dayNum = (ymd: string) => Date.UTC(+ymd.slice(0, 4), +ymd.slice(5, 7) - 1, +ymd.slice(8, 10)) / 86_400_000

export type Deadline = { label: string; kind: 'open' | 'soon' | 'today' | 'closed' | 'always'; closed: boolean; days: number }

/** JOB-02: 모집 상태 마감 또는 지난 날짜 → "마감", 오늘 → "오늘 마감", 7일 안 → "D-n", 없음 → "상시" */
export function deadlineOf(deadline?: string, recruitClosed?: boolean): Deadline {
  if (recruitClosed) return { label: '마감', kind: 'closed', closed: true, days: -1 }
  if (!deadline) return { label: '상시', kind: 'always', closed: false, days: 9999 }
  const days = dayNum(deadline) - dayNum(todayYmd())
  if (days < 0) return { label: '마감', kind: 'closed', closed: true, days }
  if (days === 0) return { label: '오늘 마감', kind: 'today', closed: false, days }
  if (days <= 7) return { label: `D-${days}`, kind: 'soon', closed: false, days }
  return { label: `D-${days}`, kind: 'open', closed: false, days }
}

export const withinHours = (iso: string, h: number) => Date.now() - new Date(iso).getTime() < h * 3_600_000
