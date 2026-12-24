// 공고의 경력 값(SPEC 8.3). 코드(new·intern·any·check)이거나 원문의 연차를 줄여 적은 말(6년↑, 3~10년)이에요.
// 구간으로 묶거나 최소 연차만 남기지 않고, 원문에서 연차를 확인하지 못하면 check(상세확인)예요. 서버와 화면이 같이 써요.

const CODES = ['new', 'intern', 'any', 'check']
/** 연차를 적은 말: 6년↑ · 3년↓ · 3~10년 · 신입~3년 · 3년 */
const YEARS = /^(\d{1,2}년[↑↓]?|(\d{1,2}|신입)~\d{1,2}년)$/

export const isCareerYears = (career: string) => YEARS.test(career)

/** 원문 표기("경력 6년 이상", "3-10년", "신입·경력")를 저장하는 값으로 바꿔요. 알아볼 수 없으면 check */
export function normalizeCareer(raw: string | undefined): string {
  const text = (raw ?? '').replace(/\s/g, '')
  if (CODES.includes(text) || /^신입~\d{1,2}년$/.test(text)) return text
  if (text === '신입') return 'new'
  if (text === '인턴') return 'intern'
  if (['경력무관', '무관', '신입·경력', '신입/경력'].includes(text)) return 'any'
  const t = text.replace(/^경력/, '')
  let m = /^(\d{1,2})년?[~\-](\d{1,3})년$/.exec(t)
  if (m) {
    const [from, to] = [Number(m[1]), Number(m[2])]
    if (to >= 50) return from ? `${from}년↑` : 'any' // 원티드는 상한 없음을 100으로 줘요
    if (from === to) return `${from}년`
    return `${from || '신입'}~${to}년`
  }
  m = /^(\d{1,2})년(이상|↑|이하|↓)?$/.exec(t)
  if (m) return `${Number(m[1])}년${!m[2] ? '' : m[2] === '이상' || m[2] === '↑' ? '↑' : '↓'}`
  return 'check'
}
