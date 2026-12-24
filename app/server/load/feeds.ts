/**
 * bootstrap의 jobs·news·sources와 채용·소식 한 건의 응답(LIVE-PLAN 4.3·4.4절). 담당: W3.
 * 규칙: 채용공고 목록·상세는 공개, 목록에는 content 없음, 숨김은 ADMIN에게만, 지운 것은 누구에게도 없음.
 * 소식은 발행일 기준 90일(긱뉴스는 7일)이 지나면 ADMIN이 아닌 사람에게 내려간다(SPEC NEWS-01·03 "보관").
 */
import type { JobLink, LiveJob, LiveNews, LiveSource, SavedJob, SavedNews } from '../../src/live/contract.js';
import type { Queryable, Seer } from './types.js';

export interface Feeds {
  jobs: LiveJob[];
  news: LiveNews[];
  sources: LiveSource[];
}

/** 이 조건이면 일반 회원에게 보이는 소식(p는 테이블 별칭). 숨김·지운 것·보관 기간이 지난 것을 뺀다. */
const NEWS_VISIBLE = (a: string): string =>
  `${a}.deleted_at is null and not ${a}.hidden
   and ${a}.published_at > now() - (case when ${a}.platform = 'geeknews' then interval '7 days' else interval '90 days' end)`;

/** 마감 뒤 30일이 지난 공고는 목록에서 빠진다(SPEC JOB-01). 일반 회원에게만 */
const JOB_VISIBLE = (a: string): string =>
  `${a}.deleted_at is null and not ${a}.hidden
   and (${a}.deadline is null or ${a}.deadline >= ((now() at time zone 'Asia/Seoul')::date - 30))`;

const JOB_COLUMNS = (a: string, withContent: boolean): string => `
  ${a}.id, ${a}.platform, ${a}.platform_etc, ${a}.company, ${a}.title, ${a}.role, ${a}.career, ${a}.location, ${a}.region,
  to_char(${a}.deadline, 'YYYY-MM-DD') as deadline, ${a}.recruit_closed, ${a}.domain, ${a}.url,
  to_char(${a}.posted_on, 'YYYY-MM-DD') as posted_on, ${a}.image_urls, ${a}.employment,
  coalesce((select json_agg(json_build_object('platform', l.platform, 'platformEtc', l.platform_etc, 'url', l.url) order by l.position)
            from job_link l where l.job_id = ${a}.id), '[]'::json) as links,
  ${withContent ? `${a}.content` : 'null::text'} as content,
  ${a}.posted_at, ${a}.collected_at, ${a}.hidden`;

const NEWS_COLUMNS = (a: string, withContent: boolean, admin = false): string => `
  ${a}.id, ${a}.platform, ${a}.platform_etc, ${a}.category, ${a}.outlet, ${a}.title, ${a}.summary, ${a}.url,
  ${withContent ? `${a}.content` : 'null::text'} as content,
  ${withContent ? `${a}.insight` : 'null::text'} as insight,
  ${admin ? `(${a}.platform in ('geeknews', 'yozm') and coalesce(btrim(${a}.insight), '') = '')` : 'null::boolean'} as no_insight,
  ${a}.published_at, ${a}.collected_at, ${a}.hidden`;

interface JobRow {
  id: string;
  platform: LiveJob['platform'];
  platform_etc: string | null;
  company: string;
  title: string;
  role: string;
  career: string;
  location: string;
  region: LiveJob['region'];
  deadline: string | null;
  recruit_closed: boolean;
  domain: string;
  url: string;
  posted_on: string | null;
  image_urls: string[];
  employment: string;
  links: { platform: JobLink['platform']; platformEtc: string | null; url: string }[];
  content: string | null;
  posted_at: Date;
  collected_at: Date;
  hidden: boolean;
}

interface NewsRow {
  id: string;
  platform: LiveNews['platform'];
  platform_etc: string | null;
  category: LiveNews['category'];
  outlet: string;
  title: string;
  summary: string | null;
  insight: string | null;
  no_insight: boolean | null;
  url: string;
  content: string | null;
  published_at: Date;
  collected_at: Date;
  hidden: boolean;
}

export const toJob = (r: JobRow): LiveJob => ({
  id: r.id,
  platform: r.platform,
  ...(r.platform_etc ? { platformEtc: r.platform_etc } : {}),
  company: r.company,
  title: r.title,
  role: r.role,
  career: r.career,
  location: r.location,
  region: r.region,
  ...(r.deadline ? { deadline: r.deadline } : {}),
  recruitClosed: r.recruit_closed,
  domain: r.domain,
  url: r.url,
  links: r.links.map((l) => ({ platform: l.platform, ...(l.platformEtc ? { platformEtc: l.platformEtc } : {}), url: l.url })),
  ...(r.posted_on ? { postedOn: r.posted_on } : {}),
  imageUrls: r.image_urls,
  ...(r.employment ? { employment: r.employment } : {}),
  ...(r.content === null ? {} : { content: r.content }),
  postedAt: r.posted_at.toISOString(),
  collectedAt: r.collected_at.toISOString(),
  hidden: r.hidden,
});

export const toNews = (r: NewsRow): LiveNews => ({
  id: r.id,
  platform: r.platform,
  ...(r.platform_etc ? { platformEtc: r.platform_etc } : {}),
  category: r.category,
  outlet: r.outlet,
  title: r.title,
  ...(r.summary ? { summary: r.summary } : {}),
  ...(r.insight ? { insight: r.insight } : {}),
  ...(r.no_insight === null ? {} : { noInsight: r.no_insight }),
  url: r.url,
  ...(r.content === null ? {} : { content: r.content }),
  publishedAt: r.published_at.toISOString(),
  collectedAt: r.collected_at.toISOString(),
  hidden: r.hidden,
});

const isAdmin = (seer: Seer): boolean => seer?.role === 'ADMIN';

export async function loadFeeds(db: Queryable, seer: Seer): Promise<Feeds> {
  const admin = isAdmin(seer);
  const jobs = (
    await db.query<JobRow>(
      `select ${JOB_COLUMNS('j', false)} from job j
       where ${admin ? 'j.deleted_at is null' : JOB_VISIBLE('j')}
       order by j.posted_at desc, j.id`,
    )
  ).rows.map(toJob);
  const news = (
    await db.query<NewsRow>(
      `select ${NEWS_COLUMNS('n', false, admin)} from news n
       where ${admin ? 'n.deleted_at is null' : NEWS_VISIBLE('n')}
       order by n.published_at desc, n.id`,
    )
  ).rows.map(toNews);
  return { jobs, news, sources: [] };
}

/** 채용 한 건(상세, content 포함). 지웠거나 없으면 null. 숨김은 ADMIN만 받는다. */
export async function loadJob(db: Queryable, seer: Seer, id: string): Promise<LiveJob | null> {
  const { rows } = await db.query<JobRow>(
    `select ${JOB_COLUMNS('j', true)} from job j where j.id = $1 and j.deleted_at is null and ($2 or not j.hidden)`,
    [id, isAdmin(seer)],
  );
  return rows[0] ? toJob(rows[0]) : null;
}

/** 소식 한 건(상세, content 포함). 지웠거나 없으면 null. 숨김·보관 기간이 지난 것은 ADMIN만 받는다. */
export async function loadNews(db: Queryable, seer: Seer, id: string): Promise<LiveNews | null> {
  const { rows } = await db.query<NewsRow>(
    `select ${NEWS_COLUMNS('n', true)} from news n
     where n.id = $1 and n.deleted_at is null and ($2 or (${NEWS_VISIBLE('n')}))`,
    [id, isAdmin(seer)],
  );
  return rows[0] ? toNews(rows[0]) : null;
}

/**
 * 스크랩할 때 함께 저장하는 정보(scrap.saved, 3.2절). 원문이 내려가도 마이페이지에 남는다.
 * 지웠거나 없는 것은 null. 숨김은 돌려준다(스크랩한 뒤에 숨겨도 저장해 둔 것이 있으므로, 숨김 여부는 부르는 쪽이 정한다).
 */
export async function savedSnapshot(
  db: Queryable,
  type: 'job' | 'news',
  id: string,
): Promise<{ saved: SavedJob | SavedNews; hidden: boolean } | null> {
  if (type === 'job') {
    const { rows } = await db.query<JobRow>(`select ${JOB_COLUMNS('j', false)} from job j where j.id = $1 and j.deleted_at is null`, [id]);
    const j = rows[0];
    if (!j) return null;
    const saved: SavedJob = { company: j.company, title: j.title, ...(j.deadline ? { deadline: j.deadline } : {}), url: j.url };
    return { saved, hidden: j.hidden };
  }
  const { rows } = await db.query<NewsRow>(`select ${NEWS_COLUMNS('n', false)} from news n where n.id = $1 and n.deleted_at is null`, [id]);
  const n = rows[0];
  if (!n) return null;
  const saved: SavedNews = { outlet: n.outlet, title: n.title, category: n.category, publishedAt: n.published_at.toISOString(), url: n.url };
  return { saved, hidden: n.hidden };
}
