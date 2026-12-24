import { useEffect, useState, type ReactNode } from 'react'
import { charLen } from '../components/bits'
import { Icon } from '../components/Icon'
import { useUi } from '../components/Ui'
import { ApiError } from '../live/api'
import {
  CAREERS, DOMAINS, isAutoNews, JOB_PLATFORMS, JOB_REGIONS, JOB_ROLES, jobRegion, NEWS_CATEGORY_NAME, NEWS_PLATFORMS,
  type Job, type JobPlatform, type JobRegion, type News, type NewsCategory, type NewsPlatform,
} from '../mock'
import { navigate } from '../lib/router'
import { urlKey } from '../../server/urlKey'
import { isCareerYears, normalizeCareer } from '../lib/career'
import { cleanInsight, hasHiddenChar, HIDDEN_CHAR_ERROR, INSIGHT_MAX } from '../lib/textRules'
import { nowIso, todayYmd } from '../lib/time'
import { useStore } from '../store/AppStore'
import type { JobInput, NewsInput } from '../store/types'
import { IMAGE_MAX, isImageUrl } from '../lib/imageUrls'
import { JobArticle, NewsArticle } from './FeedDetail'

// 관리자 새 공고·새 소식 등록 화면. 사람이 붙여 넣어도 되고, Claude가 ego 브라우저로 이 폼을 채워도 돼요.
// 섹션으로 나누고, 오른쪽(데스크톱)에 수강생 상세 화면 미리보기를 보여 줘요.
// 필수값 검증은 글쓰기 화면과 같아요: 버튼은 잠그지 않고, 누르면 첫 빈 칸으로 초점을 옮기고 빨간 테두리를 보여 줘요.

const CONTENT_MAX = 20000 // SPEC ADMIN-01·02, 서버 longText와 같아요
const isUrl = (s: string) => /^https?:\/\/\S+\.\S+/.test(s.trim())
/** 필수 칸 오류 문구(SPEC 3절 "필수 칸 검증", QA-BOARD-07) */
const REQUIRED = '필수 항목이에요'
const urlError = (s: string) => (!s.trim() ? REQUIRED : !isUrl(s) && 'https:// 또는 http://로 시작하는 주소를 넣어 주세요.')

/**
 * 같은 원문 링크로 저장을 막았을 때(409 duplicate_url, SPEC ADMIN-01 "중복"): 입력은 그대로 두고 겹친 링크 칸 아래에 알려요.
 * 칸은 서버가 준 field(url 또는 links.N, 없으면 url)예요. valueOf(field)는 그 칸의 지금 값이에요.
 * [그 공고 열기]는 새 탭으로 열어서 쓰던 내용이 사라지지 않아요. 링크를 고치면 안내가 사라져요.
 */
function useDuplicate(valueOf: (field: string) => string | undefined) {
  const ui = useUi()
  const [dup, setDup] = useState<{ field: string; url: string; id?: string } | null>(null)
  /** 중복이면 겹친 칸 이름(안내를 띄웠어요). 다른 실패면 null(저장소가 이미 실패 토스트를 띄웠어요) */
  const caught = (e: unknown): string | null => {
    if (!(e instanceof ApiError) || e.code !== 'duplicate_url') return null
    const field = e.field ?? 'url'
    setDup({ field, url: valueOf(field) ?? '', id: e.id })
    ui.toast('이미 등록된 링크예요')
    return field
  }
  const shown = (field: string) => (dup && dup.field === field && dup.url === valueOf(field) ? dup : null)
  const message = (field: string, path: string, open: string): ReactNode => {
    const d = shown(field)
    return d && <>이미 등록된 링크예요.{d.id && <> <a href={`${path}/${d.id}`} target="_blank" rel="noopener noreferrer">{open}</a></>}</>
  }
  return { caught, message, active: (field: string) => !!shown(field) }
}

export const Head = ({ title, desc, action }: { title: string; desc: string; action?: ReactNode }) => (
  <div className="page-head"><div><h1>{title}</h1><p>{desc}</p></div>{action}</div>
)

function Field({ id, label, req, opt, full, children, count, error, help }: { id?: string; label: string; req?: boolean; opt?: string; full?: boolean; children: ReactNode; count?: string; error?: ReactNode; help?: string }) {
  return (
    <div className={`field${full ? ' full' : ''}`}>
      <label className="label" htmlFor={id}>{label}{req ? <span className="req">*</span> : <span className="opt">{opt ?? '선택'}</span>}</label>
      {children}
      {error && <p className="field-error"><Icon name="alert" size="sm" />{error}</p>}
      {help && <p className="help">{help}</p>}
      {count && <p className="count">{count}</p>}
    </div>
  )
}

function Section({ n, title, desc, children }: { n: number; title: string; desc?: string; children: ReactNode }) {
  return (
    <section className="adm-sec">
      <h2><span className="num">{n}</span>{title}</h2>
      {desc && <p className="help">{desc}</p>}
      <div className="grid">{children}</div>
    </section>
  )
}

/** 칩 고르기(한 개). 첫 칩에 초점을 줄 수 있게 id 아래 button으로 찾아요 */
function Chips({ id, label, req, value, options, onPick, error }: { id: string; label: string; req?: boolean; value: string; options: [string, string][]; onPick: (v: string) => void; error?: string | false }) {
  return (
    <div className="field full" id={id}>
      <span className="label" id={`${id}-l`}>{label}{req && <span className="req">*</span>}</span>
      <div className={`radio-row${error ? ' invalid' : ''}`} role="group" aria-labelledby={`${id}-l`}>
        {options.map(([c, n]) => <button key={c} type="button" className="chip" aria-pressed={value === c} onClick={() => onPick(c)}>{n}</button>)}
      </div>
      {error && <p className="field-error"><Icon name="alert" size="sm" />{error}</p>}
    </div>
  )
}

function Publish({ hidden, onChange }: { hidden: boolean; onChange: (h: boolean) => void }) {
  return (
    <Chips id="pub" label="게시 상태" value={hidden ? 'hide' : 'show'} onPick={(c) => onChange(c === 'hide')}
      options={[['show', '바로 게시'], ['hide', '숨김으로 저장']]} />
  )
}

function ContentField({ id, value, onChange, error, kind }: { id: string; value: string; onChange: (v: string) => void; error?: string | false; kind: string }) {
  return (
    <Field id={id} label="원문 본문" req full count={`${charLen(value).toLocaleString()} / ${CONTENT_MAX.toLocaleString()}자`} error={error}
      help={`${kind}의 원문을 그대로 복사해 붙여 넣어요. 빈 줄은 문단, ‘- ’로 시작하는 줄은 목록, [소제목]은 제목으로 보여 줘요.`}>
      <textarea className="textarea content-area" id={id} maxLength={CONTENT_MAX} aria-invalid={!!error} placeholder="여기에 원문을 붙여 넣어 주세요" value={value} onChange={(e) => onChange(e.target.value)} />
    </Field>
  )
}

const focusFirst = (selectors: string[]) => document.querySelector<HTMLElement>(selectors[0])?.focus()

function EditLayout({ preview, children }: { preview: ReactNode; children: ReactNode }) {
  return (
    <div className="adm-edit">
      <div className="adm-main">{children}</div>
      <aside className="adm-preview" aria-label="수강생 화면 미리보기">
        <p className="cap"><Icon name="eye" size="sm" />미리보기 · 수강생에게 이렇게 보여요</p>
        <div className="adm-preview-box">{preview}</div>
      </aside>
    </div>
  )
}

function Actions({ back, onSave, label }: { back: string; onSave: () => void | Promise<void>; label: string }) {
  return <div className="adm-actions"><a className="btn btn-secondary btn-lg" href={`${back}`}>취소</a><button type="submit" className="btn btn-strong btn-lg" onClick={(e) => { e.preventDefault(); onSave() }}>{label}</button></div>
}

// ── 채용공고 ──

interface LinkDraft { platform: JobPlatform | ''; platformEtc: string; url: string }
interface JobDraft {
  platform: JobPlatform | ''; platformEtc: string; company: string; title: string; url: string; links: LinkDraft[]
  role: string; career: string; location: string; region: JobRegion; domain: string; always: boolean; deadline: string; postedOn: string; employment: string; content: string; images: string; hidden: boolean
}
/** 추가 원문 링크는 대표 링크 빼고 7개까지(서버와 같아요) */
const LINKS_MAX = 7
const YEARS_OPTION = 'years'
const NO_LINK: LinkDraft = { platform: '', platformEtc: '', url: '' }
const SAME_LINK = '이미 넣은 링크와 같아요'

/** 추가 원문 링크 한 줄: 플랫폼 · (기타면 이름) · 주소 · [삭제] */
function LinkRow({ i, link, onChange, onRemove, error, dupMessage }: {
  i: number; link: LinkDraft; onChange: (l: LinkDraft) => void; onRemove: () => void; error: { platform?: string | false; etc?: string | false; url?: ReactNode }; dupMessage: ReactNode
}) {
  const id = `jf-link-${i}`
  const urlError = error.url || dupMessage
  return (
    <div className="link-row" id={id} role="group" aria-label={`추가 링크 ${i + 1}`}>
      <div className="link-row-fields">
        <select className="select" id={`${id}-platform`} aria-label="플랫폼" aria-invalid={!!error.platform} value={link.platform} onChange={(ev) => onChange({ ...link, platform: ev.target.value as JobPlatform })}>
          <option value="">플랫폼</option>{JOB_PLATFORMS.map(([c, n]) => <option key={c} value={c}>{n}</option>)}
        </select>
        {link.platform === 'etc' && <input className="input" id={`${id}-etc`} aria-label="플랫폼 이름" maxLength={20} placeholder="플랫폼 이름" aria-invalid={!!error.etc} value={link.platformEtc} onChange={(ev) => onChange({ ...link, platformEtc: ev.target.value })} />}
        <input className="input" id={`${id}-url`} aria-label="원문 링크" placeholder="https://" aria-invalid={!!urlError} value={link.url} onChange={(ev) => onChange({ ...link, url: ev.target.value })} />
        <button type="button" className="btn btn-secondary" aria-label={`삭제 · 추가 링크 ${i + 1}`} onClick={onRemove}><Icon name="x" size="sm" /></button>
      </div>
      {[error.platform, error.etc, urlError].filter(Boolean).slice(0, 1).map((m, k) => <p key={k} className="field-error"><Icon name="alert" size="sm" />{m}</p>)}
    </div>
  )
}

/** 이미지 주소 칸: 한 줄에 하나. 빈 줄은 버려요 */
const imageLines = (text: string) => text.split('\n').map((l) => l.trim()).filter(Boolean)
const imagesError = (lines: string[]) => {
  if (lines.length > IMAGE_MAX) return `이미지 주소는 ${IMAGE_MAX}개까지예요`
  const bad = lines.findIndex((l) => !isImageUrl(l))
  return bad >= 0 && `${bad + 1}번째 주소는 넣을 수 없어요. 사람인·잡코리아처럼 허용한 곳의 https 이미지 주소만 돼요`
}

export function JobForm({ id }: { id?: string }) {
  const { db, act, mode } = useStore()
  const found = !!id && db.jobs.some((j) => j.id === id && !j.deletedAt)
  // 실제 모드의 목록에는 원문 본문이 없어요. 상세를 받은 뒤에만 수정 폼을 채워요(이미지 공고는 빈 본문으로도 저장돼서 덮어쓸 수 있어요)
  const [ready, setReady] = useState<boolean | null>(!id || mode === 'demo' ? true : null)
  useEffect(() => {
    if (found && ready === null) void act.loadJob(id!).then(setReady)
  }, [act, found, id, ready])
  if (id && !found) return <Head title="채용공고 수정" desc="찾을 수 없는 공고예요. 목록에서 다시 골라 주세요." />
  if (!ready) return <Head title="채용공고 수정" desc={ready === null ? '공고를 불러오고 있어요.' : '공고를 불러오지 못했어요. 새로고침해 주세요.'} />
  return <JobEditor id={id} />
}

function JobEditor({ id }: { id?: string }) {
  const { db, act } = useStore()
  const ui = useUi()
  const job = id ? db.jobs.find((j) => j.id === id && !j.deletedAt) : undefined
  const [v, setV] = useState<JobDraft>(() => job
    ? { employment: job.employment ?? '', platform: job.platform, platformEtc: job.platformEtc ?? '', company: job.company, title: job.title, url: job.url, links: (job.links ?? []).map((l) => ({ platform: l.platform, platformEtc: l.platformEtc ?? '', url: l.url })), role: job.role, career: normalizeCareer(job.career), location: job.location, region: jobRegion(job), domain: job.domain, always: !job.deadline, deadline: job.deadline ?? '', postedOn: job.postedOn ?? '', content: job.content, images: (job.imageUrls ?? []).join('\n'), hidden: job.hidden }
    : { employment: '', platform: '', platformEtc: '', company: '', title: '', url: '', links: [], role: 'service_planning', career: 'check', location: '', region: 'seoul', domain: '', always: false, deadline: '', postedOn: '', content: '', images: '', hidden: false })
  const [tried, setTried] = useState(false)
  const [busy, setBusy] = useState(false)
  const dup = useDuplicate((f) => (f === 'url' ? v.url : f.startsWith('links.') ? v.links[Number(f.slice(6))]?.url : undefined))
  if (id && !job) return <Head title="채용공고 수정" desc="찾을 수 없는 공고예요. 목록에서 다시 골라 주세요." />
  const set = <K extends keyof JobDraft>(k: K, val: JobDraft[K]) => setV((p) => ({ ...p, [k]: val }))
  const on = (k: keyof JobDraft) => (e: { target: { value: string } }) => set(k, e.target.value as never)
  const setLink = (i: number, l: LinkDraft) => setV((p) => ({ ...p, links: p.links.map((x, k) => (k === i ? l : x)) }))
  const removeLink = (i: number) => setV((p) => ({ ...p, links: p.links.filter((_, k) => k !== i) }))

  // 추가 링크 줄마다의 오류. 대표 링크나 앞 줄과 표준 모양이 같으면 막아요(서버도 400)
  const keyOf = (u: string) => (isUrl(u) ? urlKey(u.trim()) : null)
  const linkErrs = v.links.map((l, i) => ({
    platform: !l.platform && REQUIRED,
    etc: l.platform === 'etc' && !l.platformEtc.trim() && REQUIRED,
    url: urlError(l.url) || ([v.url, ...v.links.slice(0, i).map((x) => x.url)].some((u) => keyOf(u) !== null && keyOf(u) === keyOf(l.url)) && SAME_LINK),
  }))

  const images = imageLines(v.images)
  // 코드가 아닌 경력 값은 '연차 직접 입력' 칸에 적는 중인 말이에요
  const yearsInput = !CAREERS.some(([c]) => c === v.career)

  // 화면에 보이는 순서대로 적어야 첫 빈 칸을 찾아요
  const errs: [string, string | false][] = [
    ['#jf-platform button', !v.platform && REQUIRED],
    ['#jf-pe', v.platform === 'etc' && !v.platformEtc.trim() && REQUIRED],
    ['#jf-company', !v.company.trim() && REQUIRED],
    ['#jf-title', !v.title.trim() && REQUIRED],
    ['#jf-url', urlError(v.url)],
    ...linkErrs.flatMap((le, i): [string, string | false][] => [
      [`#jf-link-${i}-platform`, le.platform], [`#jf-link-${i}-etc`, le.etc], [`#jf-link-${i}-url`, le.url],
    ]),
    ['#jf-career-years', yearsInput && !isCareerYears(normalizeCareer(v.career)) && '원문처럼 적어 주세요. 예: 6년↑, 3~10년. 확인할 수 없으면 ‘상세확인’을 골라요'],
    ['#jf-domain', !v.domain && REQUIRED],
    ['#jf-deadline', !v.always && !v.deadline && '마감일을 고르거나 ‘상시 채용’을 체크해 주세요'],
    ['#jf-content', !v.content.trim() && !images.length && REQUIRED],
    ['#jf-images', imagesError(images)],
  ]
  const e = Object.fromEntries(errs.map(([sel, msg]) => [sel.slice(1).replace(/ button$/, ''), tried && msg]))
  const failed = errs.filter(([, m]) => m).map(([s]) => s)

  const save = async () => {
    if (busy) return
    setTried(true)
    if (failed.length) return focusFirst(failed)
    const input: JobInput = {
      platform: v.platform as JobPlatform, platformEtc: v.platform === 'etc' ? v.platformEtc.trim() : undefined,
      company: v.company.trim(), title: v.title.trim(), url: v.url.trim(), role: v.role, career: normalizeCareer(v.career), location: v.location.trim(), region: v.region,
      domain: v.domain, deadline: v.always ? undefined : v.deadline, postedOn: v.postedOn, employment: v.employment.trim(), content: v.content.trim(), imageUrls: images, hidden: v.hidden,
      links: v.links.map((l) => ({ platform: l.platform as JobPlatform, ...(l.platform === 'etc' ? { platformEtc: l.platformEtc.trim() } : {}), url: l.url.trim() })),
    }
    // 서버가 저장을 마친 뒤에만 이동·토스트해요. 실패하면 입력을 그대로 두고 저장소가 실패 토스트를 띄워요(QA-ADMIN-03·04)
    setBusy(true)
    try { await act.saveJob(input, id) } catch (err) {
      const field = dup.caught(err)
      if (field) focusFirst([field === 'url' ? '#jf-url' : `#jf-link-${field.slice(6)}-url`])
      return
    } finally { setBusy(false) }
    navigate('/admin/jobs')
    ui.toast(`${v.hidden ? '숨김으로 ' : ''}${id ? '저장' : '등록'}했어요`)
  }

  const preview: Job = {
    id: 'preview', platform: v.platform || 'etc', platformEtc: v.platform ? v.platformEtc : '플랫폼', company: v.company, title: v.title,
    role: v.role, career: yearsInput ? v.career.trim() : v.career, location: v.location, region: v.region, deadline: v.always ? undefined : v.deadline || undefined, domain: v.domain, url: v.url,
    links: v.links.filter((l) => l.platform).map((l) => ({ platform: l.platform as JobPlatform, platformEtc: l.platformEtc, url: l.url })),
    postedOn: v.postedOn || undefined, employment: v.employment.trim() || undefined, content: v.content, imageUrls: images, postedAt: job?.postedAt ?? nowIso(), collectedAt: job?.collectedAt ?? nowIso(), hidden: v.hidden,
  }

  return (
    <>
      <Head title={id ? '채용공고 수정' : '새 채용공고'} desc="채용 플랫폼의 공고를 그대로 붙여 넣어 등록해요. Claude가 이 폼을 채워 줘도 돼요." />
      <EditLayout preview={<JobArticle job={preview} preview />}>
        <form noValidate onSubmit={(ev) => { ev.preventDefault(); save() }}>
          <Section n={1} title="기본 정보" desc="어느 플랫폼에서 가져온 공고인지 고르고, 공고 제목과 원문 주소를 적어요.">
            <Chips id="jf-platform" label="플랫폼" req value={v.platform} options={JOB_PLATFORMS} onPick={(c) => set('platform', c as JobPlatform)} error={e['jf-platform']} />
            {v.platform === 'etc' && <Field id="jf-pe" label="플랫폼 이름" req full count={`${charLen(v.platformEtc)} / 20`} error={e['jf-pe']}><input className="input" id="jf-pe" maxLength={20} placeholder="예: 링크드인" aria-invalid={!!e['jf-pe']} value={v.platformEtc} onChange={on('platformEtc')} /></Field>}
            <Field id="jf-company" label="회사" req full count={`${charLen(v.company)} / 40`} error={e['jf-company']}><input className="input" id="jf-company" maxLength={40} aria-invalid={!!e['jf-company']} value={v.company} onChange={on('company')} /></Field>
            <Field id="jf-title" label="공고 제목" req full error={e['jf-title']}><input className="input" id="jf-title" maxLength={100} aria-invalid={!!e['jf-title']} value={v.title} onChange={on('title')} /></Field>
            <Field id="jf-url" label="원문 링크" req full error={e['jf-url'] || dup.message('url', '/jobs', '그 공고 열기')}><input className="input" id="jf-url" placeholder="https://" aria-invalid={!!e['jf-url'] || dup.active('url')} value={v.url} onChange={on('url')} /></Field>
            <div className="field full" id="jf-links">
              <span className="label" id="jf-links-l">추가 원문 링크<span className="opt">선택</span></span>
              <p className="help">같은 공고가 다른 플랫폼에도 올라와 있으면 새 공고를 만들지 말고 여기에 링크만 더해요. 위 원문 링크가 대표 링크예요.</p>
              {v.links.map((l, i) => (
                <LinkRow key={i} i={i} link={l} onChange={(x) => setLink(i, x)} onRemove={() => removeLink(i)}
                  error={tried ? linkErrs[i]! : {}} dupMessage={dup.message(`links.${i}`, '/jobs', '그 공고 열기')} />
              ))}
              {v.links.length < LINKS_MAX && <div><button type="button" className="btn btn-secondary" onClick={() => set('links', [...v.links, NO_LINK])}><Icon name="plus" size="sm" />링크 추가</button></div>}
            </div>
          </Section>
          <Section n={2} title="조건" desc="목록의 필터와 정렬에 쓰여요.">
            <Field id="jf-role" label="직무"><select className="select" id="jf-role" value={v.role} onChange={on('role')}>{JOB_ROLES.map(([c, n]) => <option key={c} value={c}>{n}</option>)}</select></Field>
            <Field id="jf-career" label="경력"><select className="select" id="jf-career" value={yearsInput ? YEARS_OPTION : v.career} onChange={(ev) => set('career', ev.target.value === YEARS_OPTION ? '' : ev.target.value)}>{CAREERS.map(([c, n]) => <option key={c} value={c}>{n}</option>)}<option value={YEARS_OPTION}>연차 직접 입력</option></select></Field>
            {yearsInput && <Field id="jf-career-years" label="경력 연차" req help="원문에 적힌 연차를 그대로 적어요. 예: 6년↑, 3~10년" error={e['jf-career-years']}><input className="input" id="jf-career-years" maxLength={20} aria-invalid={!!e['jf-career-years']} value={v.career} onChange={on('career')} /></Field>}
            <Field id="jf-domain" label="도메인" req error={e['jf-domain']}>
              <select className="select" id="jf-domain" aria-invalid={!!e['jf-domain']} value={v.domain} onChange={on('domain')}><option value="">골라 주세요</option>{DOMAINS.map(([c, n]) => <option key={c} value={c}>{n}</option>)}</select>
            </Field>
            <Field id="jf-region" label="지역" req><select className="select" id="jf-region" value={v.region} onChange={on('region')}>{JOB_REGIONS.map(([c, n]) => <option key={c} value={c}>{n}</option>)}</select></Field>
            <Field id="jf-location" label="근무지" count={`${charLen(v.location)} / 30`}><input className="input" id="jf-location" maxLength={30} placeholder="예: 서울 강남구" value={v.location} onChange={on('location')} /></Field>
            <Field id="jf-employment" label="고용형태" help="원문에 적힌 대로 짧게 적어요. 예: 정규직, 계약직 1년. 모르면 비워 두세요."><input className="input" id="jf-employment" maxLength={30} value={v.employment} onChange={on('employment')} /></Field>
            <Field id="jf-posted" label="게시일" help="원문에 적힌 공고 게시일(등록일)이에요. 모르면 비워 두세요."><input className="input" id="jf-posted" type="date" value={v.postedOn} onChange={on('postedOn')} /></Field>
            <Field id="jf-deadline" label="마감일" req full error={e['jf-deadline']}>
              <div className="deadline-row">
                <input className="input" id="jf-deadline" type="date" disabled={v.always} aria-invalid={!!e['jf-deadline']} value={v.deadline} onChange={on('deadline')} />
                <label className="check"><input type="checkbox" checked={v.always} onChange={(ev) => set('always', ev.target.checked)} />상시 채용</label>
              </div>
            </Field>
          </Section>
          <Section n={3} title="원문 본문" desc="수강생이 상세 화면에서 읽는 내용이에요. 회사 소개·주요 업무·자격 요건·우대 사항 등을 한꺼번에 붙여 넣어요.">
            <ContentField id="jf-content" kind="채용 플랫폼" value={v.content} onChange={(c) => set('content', c)} error={e['jf-content']} />
            <Field id="jf-images" label="이미지 주소" full error={e['jf-images']} help={`본문이 그림인 공고만 써요. 그림의 원본 주소(https)를 한 줄에 하나씩 ${IMAGE_MAX}개까지 붙여 넣어요. 파일은 저장하지 않고, 넣으면 위 원문 본문은 비워도 돼요.`}>
              <textarea className="textarea" id="jf-images" rows={3} aria-invalid={!!e['jf-images']} placeholder="https://" value={v.images} onChange={on('images')} />
            </Field>
          </Section>
          <Section n={4} title="게시 상태"><Publish hidden={v.hidden} onChange={(h) => set('hidden', h)} /></Section>
          <Actions back="/admin/jobs" onSave={save} label={id ? '저장' : '등록'} />
        </form>
      </EditLayout>
    </>
  )
}

// ── 소식 ──

interface NewsDraft {
  platform: NewsPlatform | ''; platformEtc: string; outlet: string; title: string; url: string
  category: NewsCategory | ''; publishedAt: string; summary: string; insight: string; content: string; hidden: boolean
}
// GeekNews·요즘IT는 공식 피드로 자동으로 들어와서 직접 고르지 않아요
const NEWS_PICK = NEWS_PLATFORMS.filter(([c]) => !isAutoNews(c))

export function NewsForm({ id }: { id?: string }) {
  const { db, act, mode } = useStore()
  const item = id ? db.news.find((n) => n.id === id && !isAutoNews(n.platform) && !n.deletedAt) : undefined
  // 실제 모드의 목록에는 원문과 콜아웃이 없어요. 상세를 받은 뒤에만 수정 폼을 채워요.
  const [ready, setReady] = useState<boolean | null>(!id || mode === 'demo' ? true : null)
  const editId = item?.id
  useEffect(() => {
    if (editId && ready === null) void act.loadNews(editId).then(setReady)
  }, [act, editId, ready])
  if (id && !item) return <Head title="소식 수정" desc="찾을 수 없거나, 자동으로 들어온 소식이라 고칠 수 없어요." />
  if (!ready) return <Head title="소식 수정" desc={ready === null ? '소식을 불러오고 있어요.' : '소식을 불러오지 못했어요. 새로고침해 주세요.'} />
  return <NewsEditor item={item} />
}

function NewsEditor({ item }: { item?: News }) {
  const { act } = useStore()
  const ui = useUi()
  const id = item?.id
  const [v, setV] = useState<NewsDraft>(() => item
    ? { platform: item.platform, platformEtc: item.platformEtc ?? '', outlet: item.outlet, title: item.title, url: item.url, category: item.category, publishedAt: item.publishedAt.slice(0, 10), summary: item.summary ?? '', insight: item.insight ?? '', content: item.content, hidden: item.hidden }
    : { platform: '', platformEtc: '', outlet: '', title: '', url: '', category: '', publishedAt: todayYmd(), summary: '', insight: '', content: '', hidden: false })
  const [tried, setTried] = useState(false)
  const [busy, setBusy] = useState(false)
  const dup = useDuplicate((f) => (f === 'url' ? v.url : undefined))
  const insight = cleanInsight(v.insight)
  const set = <K extends keyof NewsDraft>(k: K, val: NewsDraft[K]) => setV((p) => ({ ...p, [k]: val }))
  const on = (k: keyof NewsDraft) => (ev: { target: { value: string } }) => set(k, ev.target.value as never)

  const errs: [string, string | false][] = [
    ['#nf-platform button', !v.platform && REQUIRED],
    ['#nf-pe', v.platform === 'etc' && !v.platformEtc.trim() && REQUIRED],
    ['#nf-category button', !v.category && REQUIRED],
    ['#nf-outlet', !v.outlet.trim() && REQUIRED],
    ['#nf-date', !v.publishedAt && REQUIRED],
    ['#nf-title', !v.title.trim() && REQUIRED],
    ['#nf-url', urlError(v.url)],
    ['#nf-insight', charLen(insight) > INSIGHT_MAX ? '1,500자까지 적을 수 있어요' : hasHiddenChar(insight) && HIDDEN_CHAR_ERROR],
    ['#nf-content', !v.content.trim() && REQUIRED],
  ]
  const e = Object.fromEntries(errs.map(([sel, msg]) => [sel.slice(1).replace(/ button$/, ''), tried && msg]))
  const failed = errs.filter(([, m]) => m).map(([s]) => s)

  const save = async () => {
    if (busy) return
    setTried(true)
    if (failed.length) return focusFirst(failed)
    const input: NewsInput = {
      platform: v.platform as NewsPlatform, platformEtc: v.platform === 'etc' ? v.platformEtc.trim() : undefined,
      outlet: v.outlet.trim(), title: v.title.trim(), url: v.url.trim(), category: v.category as NewsCategory, summary: v.summary.trim() || undefined, insight: insight || undefined,
      content: v.content.trim(), hidden: v.hidden, publishedAt: `${v.publishedAt.slice(0, 10)}T09:00:00+09:00`,
    }
    // 서버가 저장을 마친 뒤에만 이동·토스트해요. 실패하면 입력을 그대로 두고 저장소가 실패 토스트를 띄워요(QA-ADMIN-03·04)
    setBusy(true)
    try { await act.saveNews(input, id) } catch (err) { if (dup.caught(err)) focusFirst(['#nf-url']); return } finally { setBusy(false) }
    navigate('/admin/news')
    ui.toast(`${v.hidden ? '숨김으로 ' : ''}${id ? '저장' : '등록'}했어요`)
  }

  const preview: News = {
    id: 'preview', platform: v.platform || 'etc', platformEtc: v.platform ? v.platformEtc : '플랫폼', category: v.category as NewsCategory, outlet: v.outlet, title: v.title,
    summary: v.summary.trim() || undefined, insight: insight || undefined, url: v.url, content: v.content, publishedAt: v.publishedAt ? `${v.publishedAt}T09:00:00+09:00` : '',
    collectedAt: item?.collectedAt ?? nowIso(), hidden: v.hidden,
  }

  return (
    <>
      <Head title={id ? '소식 수정' : '새 소식'} desc="뉴스레터·블로그 글을 그대로 붙여 넣어 등록해요. GeekNews·요즘IT는 자동으로 들어와요." />
      <EditLayout preview={<NewsArticle n={preview} preview />}>
        <form noValidate onSubmit={(ev) => { ev.preventDefault(); save() }}>
          <Section n={1} title="기본 정보" desc="어디서 받은 소식인지 고르고, 뉴스레터 이름과 원문 주소를 적어요.">
            <Chips id="nf-platform" label="플랫폼" req value={v.platform} options={NEWS_PICK} onPick={(c) => set('platform', c as NewsPlatform)} error={e['nf-platform']} />
            {v.platform === 'etc' && <Field id="nf-pe" label="플랫폼 이름" req full count={`${charLen(v.platformEtc)} / 20`} error={e['nf-pe']}><input className="input" id="nf-pe" maxLength={20} placeholder="예: 커뮤니티 게시글" aria-invalid={!!e['nf-pe']} value={v.platformEtc} onChange={on('platformEtc')} /></Field>}
            <Chips id="nf-category" label="분류" req value={v.category} options={Object.entries(NEWS_CATEGORY_NAME)} onPick={(c) => set('category', c as NewsCategory)} error={e['nf-category']} />
            <Field id="nf-outlet" label="뉴스레터 이름" req count={`${charLen(v.outlet)} / 30`} error={e['nf-outlet']}><input className="input" id="nf-outlet" maxLength={30} placeholder="예: 핀테크 한입" aria-invalid={!!e['nf-outlet']} value={v.outlet} onChange={on('outlet')} /></Field>
            <Field id="nf-date" label="발행일" req error={e['nf-date']}><input className="input" id="nf-date" type="date" aria-invalid={!!e['nf-date']} value={v.publishedAt} onChange={on('publishedAt')} /></Field>
            <Field id="nf-title" label="제목" req full error={e['nf-title']}><input className="input" id="nf-title" maxLength={150} placeholder="원문 제목을 그대로 적어 주세요" aria-invalid={!!e['nf-title']} value={v.title} onChange={on('title')} /></Field>
            <Field id="nf-url" label="원문 링크" req full error={e['nf-url'] || dup.message('url', '/news', '그 소식 열기')}><input className="input" id="nf-url" placeholder="https://" aria-invalid={!!e['nf-url'] || dup.active('url')} value={v.url} onChange={on('url')} /></Field>
          </Section>
          <Section n={2} title="한 줄 요약" desc="목록 카드에 보여요. 원문 문장을 복사하지 말고 직접 써 주세요.">
            <Field id="nf-summary" label="한 줄 요약" full count={`${charLen(v.summary)} / 120`}>
              <textarea className="textarea" id="nf-summary" style={{ minHeight: 88 }} maxLength={120} placeholder="수강생이 왜 읽으면 좋은지 한 줄로 써 주세요" value={v.summary} onChange={on('summary')} />
            </Field>
          </Section>
          <Section n={3} title="인사이트 콜아웃" desc="본문 위에 상자로 보여요. 요약과 기획 관점을 적어 주세요.">
            <Field id="nf-insight" label="인사이트 콜아웃" full count={`${charLen(insight).toLocaleString('ko-KR')} / 1,500`} error={e['nf-insight']}>
              <textarea className="textarea" id="nf-insight" rows={6} placeholder="‘- ’로 시작하는 줄은 목록으로 보여요." aria-invalid={!!e['nf-insight']} value={v.insight} onChange={on('insight')} />
            </Field>
          </Section>
          <Section n={4} title="원문 본문" desc="수강생이 상세 화면에서 읽는 내용이에요. 뉴스레터·글 본문을 그대로 붙여 넣어요.">
            <ContentField id="nf-content" kind="뉴스레터·글" value={v.content} onChange={(c) => set('content', c)} error={e['nf-content']} />
          </Section>
          <Section n={5} title="게시 상태"><Publish hidden={v.hidden} onChange={(h) => set('hidden', h)} /></Section>
          <Actions back="/admin/news" onSave={save} label={id ? '저장' : '등록'} />
        </form>
      </EditLayout>
    </>
  )
}
