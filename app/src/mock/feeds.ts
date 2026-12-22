import { jobContent, jobRawPlatform, newsContent } from './articles'
import type { Job, JobPlatform, News, NewsPlatform, Source } from './types'

// 채용공고 14개 · 소식 15개(핀테크·PM·개발 각 5개) · 자동 수집 출처 1개(GeekNews).
// 회사·매체는 모두 가상이고 원문 링크는 example.com이에요.

const iso = (local: string) => `${local}:00+09:00`

type J = [id: string, company: string, title: string, role: string, career: string, location: string, deadline: string | null, domain: string, posted: string, extra?: Partial<Job>]

const J_ROWS: J[] = [
  ['j01', '온새미로페이', '간편결제 서비스 기획자 (신입·주니어)', 'service_planning', 'new', '서울 강남구', '2026-12-21', 'fintech', '2026-12-15'],
  // 같은 공고가 다른 플랫폼에도 올라온 예(추가 원문 링크, SPEC ADMIN-01)
  ['j02', '바름자산', '자산관리 앱 PO', 'pm_po', 'y1_3', '서울 영등포구', '2026-12-31', 'fintech', '2026-12-14',
    { links: [{ platform: 'wanted', url: 'https://example.com/jobs/j02-wanted' }, { platform: 'jumpit', url: 'https://example.com/jobs/j02-jumpit' }] }],
  ['j03', '루프머니', '그로스 서비스 기획 인턴', 'service_planning', 'intern', '서울 성동구', null, 'fintech', '2026-12-13'],
  ['j04', '한올카드', '카드 혜택 서비스 기획 (계약직)', 'service_planning', 'any', '서울 중구', '2026-12-31', 'finance', '2026-12-12'],
  ['j05', '새벽페이', '오프라인 결제 단말 서비스 기획', 'service_planning', 'y1_3', '경기 성남시', '2026-12-19', 'fintech', '2026-12-16', { region: 'gyeonggi' }],
  ['j06', '별빛증권', 'MTS 주문 화면 서비스 기획', 'service_planning', 'y3_plus', '서울 영등포구', '2027-01-15', 'finance', '2026-12-17'],
  ['j07', '누리보험', '보험 청구 앱 UX 기획 (신입)', 'service_planning', 'new', '서울 종로구', '2027-01-08', 'finance', '2026-12-18', { collectedAt: iso('2026-12-18T07:04') }],
  ['j08', '커머스온', '라이브커머스 PM', 'pm_po', 'y1_3', '서울 마포구', '2026-12-26', 'commerce', '2026-12-11'],
  ['j09', '링크에듀', '학습 서비스 PO 인턴', 'pm_po', 'intern', '원격 근무', '2027-01-31', 'edutech', '2026-12-10'],
  ['j10', '핏케어', '헬스케어 앱 PM', 'pm_po', 'check', '서울 강서구', null, 'healthcare', '2026-12-09'],
  ['j11', '다솜핀테크', '대출 비교 플랫폼 서비스 기획', 'service_planning', 'new', '서울 강남구', '2026-12-10', 'fintech', '2026-12-03'],
  ['j12', '그린레저', 'B2B 정산 솔루션 서비스 기획', 'service_planning', 'y1_3', '서울 금천구', '2026-12-24', 'ai_saas', '2026-12-05', { recruitClosed: true }],
  // 관리자가 숨긴 공고 · 관리자가 직접 등록한 공고(P1 대안)
  ['j13', '모아커머스', '커머스 서비스 기획', 'service_planning', 'any', '서울 송파구', '2026-12-27', 'commerce', '2026-12-15', { hidden: true }],
  ['j14', '세움페이', '결제 서비스 기획 인턴', 'service_planning', 'intern', '서울 영등포구', '2027-01-10', 'fintech', '2026-12-17'],
]

// 플랫폼은 더미 원문에 적힌 것을 따르되, 회사 페이지·기타(직접 입력)도 섞어 둬요.
const JOB_PLATFORM: Record<string, { platform?: JobPlatform; platformEtc?: string }> = {
  j06: { platform: 'wanted' }, j11: { platform: 'company' }, j12: { platform: 'etc', platformEtc: '링크드인' }, j14: { platform: 'company' },
}

export const seedJobs = (): Job[] =>
  J_ROWS.map(([id, company, title, role, career, location, deadline, domain, posted, extra]) => ({
    id, platform: jobRawPlatform(id) as JobPlatform, ...JOB_PLATFORM[id], company, title, role, career, location, region: 'seoul',
    ...(deadline ? { deadline } : {}), domain,
    url: `https://example.com/jobs/${id}`, links: [], postedOn: posted, content: jobContent(id), postedAt: iso(`${posted}T09:00`), collectedAt: iso(`${posted}T11:02`),
    hidden: false, ...extra,
  }))

type N = [id: string, cat: News['category'], outlet: string, date: string, title: string, summary?: string, insight?: string]

const N_ROWS: N[] = [
  ['n01', 'fintech', '핀테크 한입', '2026-12-18T06:30', '마이데이터 2.0, 기획자가 알아 둘 세 가지 변화', '전송 요구 범위가 넓어지고, 동의 화면 기준이 바뀌고, 데이터 정확도 책임이 커져요.',
    '연결할 수 있는 기관이 늘면 사용자가 직접 판단해야 하는 항목도 많아져요.\n- 동의 화면에서 각 정보가 어디에 쓰이는지 한 문장으로 설명해 보세요.\n- 연동이 끝난 뒤에도 마지막 갱신 시각과 오류 신고 경로를 찾을 수 있나요?'],
  ['n02', 'fintech', '페이먼츠 브리프', '2026-12-17T07:00', '오프라인 간편결제, 다음 격전지는 어디일까', '단말 보급보다 가맹점 정산 속도와 혜택 설계가 승부처가 되고 있어요.'],
  ['n03', 'fintech', '핀테크 한입', '2026-12-16T06:30', '스테이블코인 규제안, 서비스 기획에 미칠 영향', '발행·유통 요건이 정해지면 지갑 서비스의 본인 확인 흐름부터 달라져요.'],
  ['n04', 'fintech', '머니 레터', '2026-12-15T08:00', 'BNPL 연체율 지표, 이렇게 읽어요', '연체율 하나만 보면 놓치는 것들. 코호트별로 나눠 보는 법을 정리했어요.'],
  ['n05', 'fintech', '페이먼츠 브리프', '2026-12-12T07:00', '해외 송금 수수료 경쟁, 화면에서 무엇이 달라졌나', '수수료를 숨기던 화면이 사라지고, 받는 금액을 먼저 보여 주는 흐름이 늘었어요.'],
  ['n06', 'pm', 'PM 노트 주간', '2026-12-18T08:00', 'PRD를 한 장으로 줄이는 법', '문제·목표·범위·성공 지표 네 칸만 남기고 나머지는 링크로 빼는 연습.'],
  ['n07', 'pm', '프로덕트 레터', '2026-12-16T09:00', '실험 설계에서 가장 흔한 실수 다섯 가지', '표본 크기보다 먼저 확인할 것은 "무엇을 배우려는가"예요.'],
  ['n08', 'pm', 'PM 노트 주간', '2026-12-14T08:00', '이해관계자 인터뷰 질문 목록', '첫 미팅에서 꼭 물어볼 질문 열두 개와 피해야 할 질문 세 개.'],
  ['n09', 'pm', '프로덕트 레터', '2026-12-11T09:00', '지표 트리로 북극성 지표 쪼개기', '팀마다 움직일 수 있는 지표까지 내려가는 과정을 예시로 보여 줘요.'],
  ['n10', 'pm', 'PM 노트 주간', '2026-12-09T08:00', '신입 PM의 첫 90일 회고', '듣기 30일, 작은 개선 30일, 첫 프로젝트 30일로 나눠 본 기록이에요.'],
  ['n11', 'dev', 'GeekNews', '2026-12-18T07:40', '기획자를 위한 API 문서 읽는 법'],
  ['n12', 'dev', 'GeekNews', '2026-12-17T21:10', '웹훅과 폴링, 무엇이 다를까'],
  ['n13', 'dev', 'GeekNews', '2026-12-15T19:30', '작은 팀의 모노레포 도입기'],
  ['n14', 'dev', 'GeekNews', '2026-12-13T10:20', 'SQL 윈도 함수 한 번에 이해하기'],
  ['n15', 'dev', 'GeekNews', '2026-12-10T22:05', 'PostgreSQL 행 수준 보안 입문'],
]

// 핀테크·PM 소식은 대부분 이메일 뉴스레터, 일부는 웹 글·기타(직접 입력). 개발 소식은 GeekNews 자동 수집.
const NEWS_PLATFORM: Record<string, { platform?: NewsPlatform; platformEtc?: string }> = {
  n05: { platform: 'web' }, n09: { platform: 'web' }, n10: { platform: 'etc', platformEtc: '커뮤니티 게시글' },
}

export const seedNews = (): News[] =>
  N_ROWS.map(([id, category, outlet, date, title, summary, insight]) => ({
    id, platform: category === 'dev' ? 'geeknews' : 'email', ...NEWS_PLATFORM[id], category, outlet, title, ...(summary ? { summary } : {}), ...(insight ? { insight } : {}),
    url: `https://example.com/news/${id}`, content: newsContent(id), publishedAt: iso(date), collectedAt: iso(`${date.slice(0, 10)}T07:03`), hidden: false,
  }))

// 자동으로 들어오는 출처는 GeekNews 공식 피드 하나예요. 채용·뉴스레터는 관리자가 직접 등록해요.
export const seedSources = (): Source[] => [
  { key: 'geeknews', name: 'GeekNews 피드', status: 'ok', lastSuccessAt: iso('2026-12-18T07:03'), lastTriedAt: iso('2026-12-18T07:03'), count: 5 },
]
