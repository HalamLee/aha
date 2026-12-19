import { makeAvatar } from './avatars'
import type { Gender, Goal, Profile, StaffType, Tone, User } from './types'

// 모두 가상 인물이에요. 이메일은 example.com만 써요.
// 수강생 21명(프로필 등록, 그중 1명은 관리자 역할을 맡은 수강생) + 매니저 1명 + 강사 2명(1명은 승인 대기) + 데모용 "프로필 미등록" 계정 1명.

interface Row {
  id: string; name: string; tone: Tone; admin?: boolean
  status: string; goal: Goal; prev: string[]; prevD: string[]; want: string[]; wantD: string[]
  region: [string, string]; gender: Gender; reg: string
}

const rows: Row[] = [
  { id: 'u01', name: '송유진', tone: 1, status: '포트폴리오 같이 봐요. 결제 UX에 관심 많아요', goal: 'both', prev: ['marketing'], prevD: ['commerce'], want: ['pm', 'po'], wantD: ['fintech'], region: ['서울특별시', '영등포구'], gender: 'f', reg: '2026-12-07T10:12' },
  { id: 'u02', name: '박도윤', tone: 2, status: '데이터로 문제 정의하는 연습 중이에요', goal: 'job', prev: ['data'], prevD: ['ai_saas'], want: ['pm'], wantD: ['fintech', 'finance'], region: ['서울특별시', '구로구'], gender: 'm', reg: '2026-12-07T10:40' },
  { id: 'u03', name: '강소율', tone: 3, status: '저녁 모임 자주 열어요. 편하게 불러 주세요', goal: 'both', prev: ['ops', 'marketing', 'bizdev', 'data'], prevD: ['finance', 'commerce', 'fintech'], want: ['pm', 'biz_strategy', 'po'], wantD: ['fintech', 'commerce', 'finance', 'ai_saas'], region: ['서울특별시', '영등포구'], gender: 'f', reg: '2026-12-07T11:05' },
  { id: 'u04', name: '윤서아', tone: 1, status: '결제 흐름 좋아하는 전직 은행원이에요. 스터디 환영!', goal: 'both', prev: ['fin_sales', 'fin_risk', 'finance'], prevD: ['finance', 'major_business', 'public'], want: ['pm', 'po', 'bizdev', 'data', 'marketing'], wantD: ['fintech', 'finance', 'proptech'], region: ['서울특별시', '영등포구'], gender: 'f', reg: '2026-12-07T11:30' },
  { id: 'u05', name: '한예린', tone: 1, status: '화면 비교 정리하는 걸 좋아해요', goal: 'job', prev: ['design'], prevD: ['major_arts'], want: ['pm'], wantD: ['fintech', 'ai_saas'], region: ['경기도', '광명시'], gender: 'f', reg: '2026-12-07T13:15' },
  { id: 'u06', name: '최지안', tone: 4, status: '포트폴리오 피드백 품앗이 해요', goal: 'job', prev: ['bizdev', 'marketing', 'ops'], prevD: ['commerce', 'foodtech', 'mobility', 'content'], want: ['bizdev', 'pm', 'biz_strategy'], wantD: ['fintech', 'commerce', 'game'], region: ['서울특별시', '마포구'], gender: 'f', reg: '2026-12-07T14:02' },
  { id: 'u07', name: '임건우', tone: 5, status: 'SQL 스터디 모집 중', goal: 'edu', prev: ['dev'], prevD: ['major_engineering'], want: ['data', 'pm'], wantD: ['finance'], region: ['서울특별시', '동작구'], gender: 'm', reg: '2026-12-08T09:20' },
  { id: 'u08', name: '이준서', tone: 5, status: '핀테크 신입 공고 매일 봐요', goal: 'job', prev: ['none'], prevD: ['major_business'], want: ['pm', 'biz_strategy'], wantD: ['finance'], region: ['인천광역시', '부평구'], gender: 'm', reg: '2026-12-08T09:45' },
  { id: 'u09', name: '문채원', tone: 4, status: '팟캐스트 들으면서 출근해요', goal: 'both', prev: ['marketing', 'design', 'data'], prevD: ['content', 'commerce', 'ai_saas'], want: ['po', 'pm', 'marketing', 'data'], wantD: ['commerce', 'content', 'healthcare', 'edutech', 'mobility'], region: ['서울특별시', '은평구'], gender: 'f', reg: '2026-12-08T10:30' },
  { id: 'u10', name: '정우현', tone: 2, status: '엑셀 정리는 맡겨 주세요', goal: 'job', prev: ['finance'], prevD: ['finance'], want: ['biz_strategy'], wantD: ['finance'], region: ['경기도', '부천시'], gender: 'm', reg: '2026-12-08T11:10' },
  { id: 'u11', name: '배수아', tone: 3, status: '개발 용어 같이 공부해요', goal: 'edu', prev: ['edu_research'], prevD: ['edutech'], want: ['pm'], wantD: ['edutech'], region: ['서울특별시', '관악구'], gender: 'f', reg: '2026-12-08T13:40' },
  { id: 'u12', name: '서지호', tone: 2, status: '보험 청구 경험을 기획에 녹이고 싶어요', goal: 'job', prev: ['fin_risk'], prevD: ['finance'], want: ['pm', 'po'], wantD: ['finance'], region: ['서울특별시', '강서구'], gender: 'm', reg: '2026-12-09T09:05' },
  { id: 'u13', name: '조은별', tone: 4, status: '카드 혜택 덕후예요', goal: 'both', prev: ['ops', 'fin_sales', 'public'], prevD: ['finance', 'fintech', 'manufacturing'], want: ['pm', 'biz_strategy', 'ops'], wantD: ['finance', 'fintech', 'proptech'], region: ['경기도', '고양시'], gender: 'f', reg: '2026-12-09T10:20' },
  { id: 'u14', name: '신태오', tone: 1, status: '가상자산 지갑 써 본 경험 나눠요', goal: 'job', prev: ['dev'], prevD: ['fintech'], want: ['po'], wantD: ['fintech'], region: ['서울특별시', '성동구'], gender: 'm', reg: '2026-12-09T15:30' },
  { id: 'u15', name: '권나연', tone: 3, status: '', goal: 'edu', prev: ['public'], prevD: ['public'], want: ['pm'], wantD: [], region: ['서울특별시', '마포구'], gender: 'f', reg: '2026-12-10T09:10' },
  { id: 'u16', name: '유하준', tone: 2, status: '커머스 MD였어요. 상품 이야기 좋아해요', goal: 'job', prev: ['bizdev'], prevD: ['commerce'], want: ['biz_strategy', 'bizdev'], wantD: ['commerce'], region: ['서울특별시', '송파구'], gender: 'm', reg: '2026-12-10T11:25' },
  { id: 'u17', name: '백서윤', tone: 4, status: '증권 앱 리뷰 모으는 중', goal: 'both', prev: ['fin_sales'], prevD: ['finance'], want: ['pm', 'data'], wantD: ['finance'], region: ['경기도', '성남시'], gender: 'f', reg: '2026-12-11T10:00' },
  { id: 'u18', name: '장민서', tone: 1, status: '헬스케어 앱 기획에 관심 있어요', goal: 'job', prev: ['none'], prevD: ['major_science'], want: ['pm'], wantD: ['healthcare'], region: ['서울특별시', '노원구'], gender: 'f', reg: '2026-12-12T14:45' },
  { id: 'u19', name: '오하늘', tone: 3, status: '주말에 카페에서 같이 공부해요', goal: 'both', prev: ['marketing'], prevD: ['ai_saas'], want: ['po', 'marketing'], wantD: ['fintech'], region: ['서울특별시', '영등포구'], gender: 'f', reg: '2026-12-14T09:30' },
  { id: 'u20', name: '남도현', tone: 5, status: '대출 심사 4년 했어요', goal: 'job', prev: ['fin_risk'], prevD: ['fintech'], want: ['pm'], wantD: ['fintech'], region: ['경기도', '안양시'], gender: 'm', reg: '2026-12-16T19:20' },
  // 관리자 역할(role=ADMIN)을 맡은 수강생 1명. 관리자 전용 계정이 아니라 평소에는 내 이름으로 글을 써요
  { id: 's01', name: '노은재', tone: 2, admin: true, status: '아하 운영을 맡고 있는 수강생이에요. 불편한 점은 언제든 알려 주세요', goal: 'edu', prev: ['ops'], prevD: ['edutech'], want: ['edu_research'], wantD: ['edutech'], region: ['서울특별시', '영등포구'], gender: 'f', reg: '2026-12-05T09:00' },
]

const iso = (local: string) => `${local}:00+09:00`

function toProfile(r: Row, i: number): Profile {
  return {
    name: r.name, status: r.status, goal: r.goal,
    prevJobs: r.prev, prevDomains: r.prevD, wantJobs: r.want, wantDomains: r.wantD,
    sido: r.region[0], sigungu: r.region[1], gender: r.gender, photo: makeAvatar(i, r.gender),
    registeredAt: iso(r.reg), updatedAt: iso(r.reg),
  }
}

// 매니저·강사: 사진 · 이름 · 상태 메시지만 있어요(수강생 항목 없음). 가입 때 구분을 골랐고 관리자가 승인했어요.
// i02는 아직 관리자 승인을 기다리는 강사예요(데모 "승인 대기" 상태, 관리자 화면 "가입 승인" 목록).
interface StaffRow { id: string; name: string; tone: Tone; type: StaffType; status: string; gender: Gender; reg: string; email: string; pending?: boolean }
const staffRows: StaffRow[] = [
  { id: 'm01', name: '윤가람', tone: 3, type: 'MANAGER', status: '출석, 과제 제출, 수업 운영 문의는 저에게 편하게 물어보세요', gender: 'f', reg: '2026-12-05T09:30', email: 'manager01@example.com' },
  { id: 'i01', name: '차도연', tone: 4, type: 'INSTRUCTOR', status: '서비스 기획 실무를 같이 이야기해요. 질문은 언제든 환영이에요', gender: 'm', reg: '2026-12-05T09:40', email: 'instructor01@example.com' },
  { id: 'i02', name: '여해솔', tone: 2, type: 'INSTRUCTOR', status: '데이터 분석 특강을 맡았어요. 잘 부탁드려요', gender: 'f', reg: '2026-12-18T21:10', email: 'instructor02@example.com', pending: true },
]

export const ME_ID = 'u01' // 데모 "수강생" 상태
export const ADMIN_ID = 's01' // 데모 "관리자" 상태
export const NEWBIE_ID = 'n01' // 데모 "프로필 미등록" 상태
export const PENDING_ID = 'i02' // 데모 "승인 대기" 상태

// 관리자 첫 화면 "최근 7일 새 가입자"에 언제 열어도 몇 명이 보이게, 이 더미들의 가입 시각은 며칠 전(오늘 기준)이에요
const RECENT_DAYS: Record<string, number> = { i02: 1, u20: 2, u19: 4 }
const joined = (r: { id: string; reg: string }) => {
  const days = RECENT_DAYS[r.id]
  return days ? new Date(Date.now() - days * 86_400_000).toISOString() : iso(r.reg)
}

export const seedUsers = (): User[] => [
  ...rows.map((r, i) => ({
    id: r.id, googleName: r.name, email: `member${String(i + 1).padStart(2, '0')}@example.com`,
    role: r.admin ? 'ADMIN' as const : 'MEMBER' as const, type: 'STUDENT' as const, approval: 'approved' as const, requestedType: 'STUDENT' as const, isAdmin: !!r.admin, status: 'active' as const, consentedAt: joined(r),
    joinedAt: joined(r), tone: r.tone, profile: toProfile(r, i),
  })),
  ...staffRows.map((r, k) => ({
    id: r.id, googleName: r.name, email: r.email, role: 'MEMBER' as const, type: r.type, isAdmin: false, status: 'active' as const,
    approval: r.pending ? 'pending' as const : 'approved' as const, requestedType: r.type, ...(r.pending ? { requestedAt: joined(r) } : {}),
    consentedAt: joined(r), joinedAt: joined(r), tone: r.tone,
    profile: { name: r.name, status: r.status, photo: makeAvatar(rows.length + k, r.gender), registeredAt: iso(r.reg), updatedAt: iso(r.reg) } satisfies Profile,
  })),
  { id: NEWBIE_ID, googleName: '김하윤', email: 'newbie@example.com', role: 'MEMBER' as const, isAdmin: false, status: 'active' as const, joinedAt: iso('2026-12-18T08:30'), tone: 5 },
]
