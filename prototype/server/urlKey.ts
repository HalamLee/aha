/**
 * 채용·소식 원문 링크의 표준 모양(CONTENT-SOURCES 2.4, LIVE-PLAN 4.5절). 같은 공고·소식인지 비교하는 중복 키로 쓴다.
 * - 호스트는 소문자, 주소 뒤의 #조각과 포트 기본값은 떼고, http는 https로 맞춘다.
 * - utm_*·fbclid·gclid·search_uuid·source·curationLocation 같은 꼬리표는 떼고, 남은 값은 이름순으로 정렬한다.
 * - 끝의 /는 정리한다(주소 맨 뒤의 / 여러 개).
 * - 채용 플랫폼 여섯 곳은 공고 번호만 남긴 표준 주소로 바꾼다.
 */

/** 이름이 이것이거나 접두사가 이것이면 꼬리표로 본다 */
const TRACKING_NAMES = new Set([
  'fbclid', 'gclid', 'gbraid', 'wbraid', 'msclkid', 'dclid', 'yclid', 'igshid',
  'mc_cid', 'mc_eid', '_hsenc', '_hsmi', 'mkt_tok',
  'search_uuid', 'source', 'curationlocation', 'referer', 'referrer', 'ref',
]);
const TRACKING_PREFIXES = ['utm_'];

const isTracking = (name: string): boolean => {
  const lower = name.toLowerCase();
  return TRACKING_NAMES.has(lower) || TRACKING_PREFIXES.some((prefix) => lower.startsWith(prefix));
};

/** 호스트별 표준 주소(2.4절 표). 맞는 모양이 아니면 null이고 일반 규칙으로 간다. */
const PLATFORM_RULES: { host: RegExp; canonical: (url: URL) => string | null }[] = [
  { host: /^(www\.)?wanted\.co\.kr$/, canonical: (u) => idOf(u.pathname, /^\/wd\/(\d+)/, (id) => `https://www.wanted.co.kr/wd/${id}`) },
  {
    host: /^(www\.)?saramin\.co\.kr$/,
    canonical: (u) => {
      const id = u.searchParams.get('rec_idx');
      return id && /^\d+$/.test(id) ? `https://www.saramin.co.kr/zf_user/jobs/relay/view?rec_idx=${id}` : null;
    },
  },
  { host: /^(www\.)?jobkorea\.co\.kr$/, canonical: (u) => idOf(u.pathname, /^\/recruit\/gi_read\/(\d+)/i, (id) => `https://www.jobkorea.co.kr/Recruit/GI_Read/${id}`) },
  { host: /^career\.rememberapp\.co\.kr$/, canonical: (u) => idOf(u.pathname, /^\/job\/posting\/(\d+)/, (id) => `https://career.rememberapp.co.kr/job/posting/${id}`) },
  { host: /^(www\.)?rocketpunch\.com$/, canonical: (u) => idOf(u.pathname, /^\/jobs\/(\d+)/, (id) => `https://www.rocketpunch.com/jobs/${id}`) },
  { host: /^jumpit\.saramin\.co\.kr$/, canonical: (u) => idOf(u.pathname, /^\/position\/(\d+)/, (id) => `https://jumpit.saramin.co.kr/position/${id}`) },
];

const idOf = (pathname: string, pattern: RegExp, build: (id: string) => string): string | null => {
  const id = pathname.match(pattern)?.[1];
  return id ? build(id) : null;
};

/** http(s) 주소가 아니거나 읽을 수 없으면 null */
export function urlKey(raw: string): string | null {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return null;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
  const host = url.hostname.toLowerCase();
  if (!host) return null;

  for (const rule of PLATFORM_RULES) {
    if (rule.host.test(host)) {
      const platform = rule.canonical(url);
      if (platform) return platform;
    }
  }

  const kept = [...url.searchParams.entries()]
    .filter(([name]) => !isTracking(name))
    .sort(([a, av], [b, bv]) => (a < b ? -1 : a > b ? 1 : av < bv ? -1 : av > bv ? 1 : 0));
  const query = kept.length ? `?${new URLSearchParams(kept).toString()}` : '';
  // URL 클래스가 이미 기본 포트(80·443)를 비워 준다. 경로 끝의 /만 정리하고, 루트(/)는 비운다.
  const path = url.pathname.replace(/\/+$/, '');
  const port = url.port ? `:${url.port}` : '';
  return `https://${host}${port}${path}${query}`;
}
