// SPEC 4.4(직무·도메인)과 8.3(채용 값) 코드표예요. 저장은 코드, 화면은 이름.

import type { JobRegion } from './types.js'

export const JOBS: [string, string][] = [
  ['pm', '서비스 기획·PM'], ['po', 'PO'], ['biz_strategy', '사업 기획·전략'], ['bizdev', '사업개발·제휴'],
  ['marketing', '마케팅·그로스'], ['data', '데이터 분석'], ['design', 'UX·UI 디자인'], ['dev', '개발'],
  ['fin_sales', '금융 영업·창구'], ['fin_risk', '금융 심사·리스크'], ['finance', '회계·재무'], ['ops', '운영·CS'],
  ['edu_research', '교육·연구'], ['public', '공공·행정'], ['etc', '기타'], ['none', '경력 없음'],
]

// 도메인은 산업 단위 14개 코드 하나로 써요. 수강생 '이전·희망 도메인'과 채용공고 도메인이 같은 표를 써요.
export const DOMAINS: [string, string][] = [
  ['fintech', '핀테크'], ['finance', '금융(은행·증권·보험·카드)'], ['commerce', '커머스'], ['edutech', '에듀테크'],
  ['healthcare', '헬스케어'], ['proptech', '프롭테크'], ['mobility', '모빌리티'], ['foodtech', '푸드테크'],
  ['content', '콘텐츠·미디어'], ['ai_saas', 'AI·SaaS'], ['game', '게임'], ['public', '공공·행정'],
  ['manufacturing', '제조'], ['etc', '기타(직접 입력)'],
]

// '무관'은 희망 도메인에서만 고를 수 있어요(채용공고 도메인·필터에는 없어요)
export const WANT_DOMAINS: [string, string][] = [...DOMAINS.slice(0, -1), ['any', '무관'], ...DOMAINS.slice(-1)]

export const MAJORS: [string, string][] = [
  ['major_business', '경영·경제 전공'], ['major_engineering', '공학 전공'], ['major_humanities', '인문·사회 전공'],
  ['major_science', '자연과학 전공'], ['major_arts', '예체능·디자인 전공'],
]

const toMap = (list: [string, string][]) => Object.fromEntries(list)
const JOB_NAME = toMap(JOBS)
const DOMAIN_NAME = { ...toMap(WANT_DOMAINS), ...toMap(MAJORS) }

export const jobName = (code: string, etc?: string) => (code === 'etc' && etc ? etc : JOB_NAME[code] ?? code)
export const domainName = (code: string, etc?: string) => (code === 'etc' && etc ? etc : DOMAIN_NAME[code] ?? code)

/** 채용 필터·카드의 도메인 이름. 긴 이름만 줄여요 */
export const jobDomainName = (code: string) => (code === 'finance' ? '금융' : code === 'etc' ? '기타' : domainName(code))

export const GOAL_NAME = { edu: '교육', job: '취업', both: '교육 + 취업 둘 다' } as const
export const GENDER_NAME = { f: '여성', m: '남성' } as const

export const USER_TYPE_NAME = { MANAGER: '매니저', INSTRUCTOR: '강사', STUDENT: '수강생' } as const
export const USER_TYPE_TAG = { MANAGER: 'tag-meet', INSTRUCTOR: 'tag-info', STUDENT: 'tag-free' } as const

export const CATEGORY_NAME = { free: '자유', meetup: '모임', info: '정보', promo: '홍보', anon: '익명', ask: '문의/건의', notice: '공지' } as const
export const CATEGORY_TAG = { free: 'tag-free', meetup: 'tag-meet', info: 'tag-info', promo: 'tag-promo', anon: 'tag-anon', ask: 'tag-ask', notice: 'tag-notice' } as const
export const ANON_NOTICE = '작성자는 익명으로 표시돼요. 비방이나 개인정보가 담긴 글은 삭제될 수 있어요.'
export const CATEGORY_HELP = {
  free: '편하게 나누는 이야기, 포트폴리오 피드백 요청',
  meetup: '같이 밥, 스터디, 오프라인 만남 제안',
  info: '질문, 유용한 자료·도구·취업 정보',
  promo: '내가 만든 프로젝트, 스터디·행사 알리기',
  anon: '이름 없이 편하게 나누는 이야기',
  ask: '관리자에게 묻고 싶은 것, 불편한 점, 바라는 기능',
  notice: '관리자가 알리는 공지',
} as const

// 채용 직무·경력 선택지
export const JOB_ROLES: [string, string][] = [
  ['service_planning', '서비스 기획'], ['pm_po', 'PM·PO'], ['biz_planning', '사업 기획'],
  ['ops_planning', '운영 기획'], ['data', '데이터 분석'], ['etc', '기타'],
]
export const CAREERS: [string, string][] = [
  ['new', '신입'], ['intern', '인턴'], ['any', '경력무관'], ['check', '상세확인'],
]
// 채용 지역(SPEC JOB-04). 수집하는 지역만 있어요
export const JOB_REGIONS: [JobRegion, string][] = [['seoul', '서울'], ['gyeonggi', '경기(판교)']]
/** 지역 값이 없는 예전 데모 공고는 서울이에요 */
export const jobRegion = (job: { region?: JobRegion }): JobRegion => job.region ?? 'seoul'
export const jobRegionName = (job: { region?: JobRegion }) => toMap(JOB_REGIONS)[jobRegion(job)]
export const jobRoleName = (c: string) => toMap(JOB_ROLES)[c] ?? c
/** 카드에 붙일 고용형태 태그. 정규직이거나 모르면 없어요(SPEC JOB-01) */
export const employmentTag = (e = '') => (e.includes('기간제') ? '계약직' : ['인턴', '계약직', '파견', '프리랜서'].find((k) => e.includes(k)))
/** 코드가 아니면 원문 연차(6년↑)를 그대로 보여 줘요. 예전 구간 코드(y1_3·y3_plus)는 실제 연차를 몰라 상세확인이에요 */
export const careerName = (c: string) => (c === 'y1_3' || c === 'y3_plus' ? '상세확인' : toMap(CAREERS)[c] ?? c)

export const NEWS_CATEGORY_NAME = { fintech: '핀테크', pm: 'PM', ai: 'AI', dev: '개발' } as const
// 인프런 스타일: 핀테크 초록 · PM 청록 · 개발 파랑
export const NEWS_CATEGORY_TAG = { fintech: 'tag-job', pm: 'tag-meet', ai: 'tag-news', dev: 'tag-info' } as const

// 어느 플랫폼에서 왔는지(저장은 코드, 화면은 이름). 'etc'는 이름을 직접 적어요.
export const JOB_PLATFORMS: [string, string][] = [
  ['wanted', '원티드'], ['saramin', '사람인'], ['jobkorea', '잡코리아'],
  ['rocketpunch', '로켓펀치'], ['jumpit', '점핏'], ['company', '회사 채용 페이지'], ['etc', '기타(직접 입력)'],
]
export const NEWS_PLATFORMS: [string, string][] = [
  ['email', '이메일 뉴스레터'], ['web', '웹 뉴스레터·블로그'], ['geeknews', 'GeekNews 자동 수집'], ['yozm', '요즘IT 자동 수집'], ['etc', '기타(직접 입력)'],
]
const platformName = (list: [string, string][]) => (code: string, etc?: string) => (code === 'etc' && etc ? etc : toMap(list)[code] ?? code)
export const jobPlatformName = platformName(JOB_PLATFORMS)
export const newsPlatformName = platformName(NEWS_PLATFORMS)
/** 공식 피드로 자동 수집하는 소식 출처. 숨기기·인사이트만 되고 직접 고르거나 수정·삭제는 못 해요 */
export const isAutoNews = (platform: string): boolean => platform === 'geeknews' || platform === 'yozm'
/** 자동 수집 글인데 인사이트가 비어 있나요? 관리자 화면에서만 표시해요. */
export const lacksInsight = (n: { platform: string; insight?: string; noInsight?: boolean }): boolean =>
  isAutoNews(n.platform) && (n.noInsight ?? !n.insight?.trim())

// 거주 지역: 시/도 → 구·시·군 (프로토타입용 고정 목록, 일부 시/도는 대표 지역만)
export const REGIONS: Record<string, string[]> = {
  서울특별시: ['강남구', '강동구', '강북구', '강서구', '관악구', '광진구', '구로구', '금천구', '노원구', '도봉구', '동대문구', '동작구', '마포구', '서대문구', '서초구', '성동구', '성북구', '송파구', '양천구', '영등포구', '용산구', '은평구', '종로구', '중구', '중랑구'],
  경기도: ['고양시', '과천시', '광명시', '구리시', '군포시', '김포시', '부천시', '성남시', '수원시', '시흥시', '안산시', '안양시', '용인시', '의왕시', '하남시', '화성시'],
  인천광역시: ['계양구', '남동구', '미추홀구', '부평구', '서구', '연수구', '중구'],
  부산광역시: ['해운대구', '수영구', '부산진구', '남구', '동래구'],
  대전광역시: ['유성구', '서구', '중구'],
  대구광역시: ['수성구', '중구', '달서구'],
  광주광역시: ['북구', '서구', '광산구'],
  울산광역시: ['남구', '중구'],
  세종특별자치시: ['세종시'],
  강원특별자치도: ['춘천시', '원주시', '강릉시'],
  충청북도: ['청주시', '충주시'],
  충청남도: ['천안시', '아산시'],
  전북특별자치도: ['전주시', '군산시'],
  전라남도: ['목포시', '여수시', '순천시'],
  경상북도: ['포항시', '구미시', '경주시'],
  경상남도: ['창원시', '김해시', '진주시'],
  제주특별자치도: ['제주시', '서귀포시'],
}
