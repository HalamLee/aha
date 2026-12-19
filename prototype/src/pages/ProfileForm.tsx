import { useEffect, useRef, useState, type ChangeEvent } from 'react'
import { Avatar, charLen } from '../components/bits'
import { MemberCard } from '../components/MemberCard'
import { Icon } from '../components/Icon'
import { useUi } from '../components/Ui'
import { DOMAINS, JOBS, MAJORS, REGIONS, USER_TYPE_NAME, USER_TYPE_TAG, type Gender, type Goal, type Profile, type User } from '../mock'
import { prevScreen, takeHint, track } from '../lib/analytics'
import { MAX_PHOTO_BYTES, photoToDataUrl } from '../lib/photo'
import { cleanText, hasHiddenChar, HIDDEN_CHAR_ERROR, NAME_NOT_ALLOWED, nameProblem } from '../lib/textRules'
import { useLeaveGuard } from '../lib/useLeaveGuard'
import { useTrackOnce } from '../lib/useTrackOnce'
import { navigate, replace, safeNext, type Route } from '../lib/router'
import { useStore } from '../store/AppStore'
import { isConvertedToStudent } from '../store/selectors'

// SCR-PROF-01 프로필 등록 (PROF-01·02) · SCR-MY-02 프로필 수정 (MY-02)
// 유형은 본인이 고르지 않아요. 관리자가 미리 등록한 이메일이면 매니저·강사(사진·이름·상태 메시지만), 아니면 수강생이에요.

// 참여 목적은 기본 선택 없이 시작해요(고르기 전에는 null)
// 성별도 기본 선택 없이 시작해요(꼭 골라야 해요)
type Draft = Omit<Profile, 'registeredAt' | 'updatedAt' | 'goal' | 'gender' | 'prevJobs' | 'prevDomains' | 'wantJobs' | 'wantDomains'>
  & { prevJobs: string[]; prevDomains: string[]; wantJobs: string[]; wantDomains: string[]; goal: Goal | null; gender: Gender | null }
type ErrKey = 'photo' | 'name' | 'gender' | 'region' | 'status' | 'goal' | 'prevJobs' | 'prevDomains' | 'wantJobs' | 'wantDomains'
// 이전 도메인(전공) = 도메인 14개 + 전공 계열 5개 + 기타(맨 끝). 여러 개 골라도 돼요(개수 제한 없음)
const PREV_DOMAINS = [...DOMAINS.filter(([c]) => c !== 'etc'), ...MAJORS, ...DOMAINS.filter(([c]) => c === 'etc')]
// '기타' 칸은 저장할 때처럼 숨은 글자를 지우고 봐요(지우고 나면 비면 빠진 칸이에요, SECURITY-REVIEW 재검증 2)
const etcMissing = (codes: string[], etc?: string) => codes.includes('etc') && !cleanText(etc ?? '')
/** 고른 '기타' 칸에 방향 뒤집기 같은 숨은 글자가 남아 있는지 */
const etcHidden = (codes: string[], etc?: string) => codes.includes('etc') && hasHiddenChar(cleanText(etc ?? ''))
const WANT_JOBS = JOBS.filter(([c]) => c !== 'none')

// 프로필 저장 이벤트용: 바뀐 항목의 "이름"만 모아요(값은 보내지 않아요, ANALYTICS 4.2 profile_update)
const FIELD_NAME: Record<string, string> = {
  name: 'name', status: 'status_message', photo: 'photo', gender: 'gender', sido: 'region', sigungu: 'region', goal: 'purpose',
  prevJobs: 'prev_jobs', prevJobEtc: 'prev_jobs', prevDomains: 'prev_domains', prevDomainEtc: 'prev_domains',
  wantJobs: 'target_jobs', wantJobEtc: 'target_jobs', wantDomains: 'target_domains', wantDomainEtc: 'target_domains',
}
function changedFields(before: Draft, after: Draft): string {
  const keys = Object.keys(FIELD_NAME) as (keyof Draft)[]
  const names = keys.filter((k) => JSON.stringify(before[k] ?? null) !== JSON.stringify(after[k] ?? null)).map((k) => FIELD_NAME[k])
  return [...new Set(names)].join(',')
}
const GOAL_CODE: Record<Goal, string> = { edu: 'education', job: 'job', both: 'both' }

function blank(me: User): Draft {
  return { name: me.googleName, status: '', goal: null, prevJobs: [], prevDomains: [], wantJobs: [], wantDomains: [], gender: null, photo: '' }
}
// 등록 전이면 미리 써 둔 사진·이름·상태 메시지(draft, 강사·매니저 신청 때 쓴 것)를 채워 둬요
const initialDraft = (me: User): Draft => ({ ...blank(me), ...(me.profile ?? me.draft) })

function Picker({ label, required, options, value, onChange, etc, onEtc, exclusive, etcInvalid }: {
  label: string; required?: boolean; options: [string, string][]; value: string[]; onChange: (v: string[]) => void
  etc?: string; onEtc?: (v: string) => void; exclusive?: string; etcInvalid?: boolean
}) {
  const toggle = (code: string) => {
    if (value.includes(code)) return onChange(value.filter((c) => c !== code))
    if (code === exclusive) return onChange([code])
    const next = value.filter((c) => c !== exclusive)
    onChange([...next, code])
  }
  return (
    <div className="field">
      <div className="picker-meta"><span className="label">{label}{required ? <span className="req">*</span> : <span className="opt">선택</span>}</span><span>{value.length}개 선택</span></div>
      <div className="chip-wrap">
        {options.map(([code, name]) => {
          const on = value.includes(code)
          return <button key={code} type="button" className={`chip${on ? ' picked' : ''}`} aria-pressed={on} onClick={() => toggle(code)}>{on && <Icon name="check" size="sm" />}{name}</button>
        })}
      </div>
      {value.includes('etc') && onEtc && (
        <input className="input" style={{ marginTop: 8 }} aria-label={`${label} 기타 직접 입력`} aria-invalid={etcInvalid} placeholder="직접 적어 주세요 (20자까지)" value={etc ?? ''}
          onChange={(e) => { if ([...e.target.value].length <= 20) onEtc(e.target.value) }} />
      )}
    </div>
  )
}

function Seg<T extends string>({ options, value, onChange, name, label }: { options: [T, string][]; value: T | null; onChange: (v: T) => void; name: string; label?: string }) {
  return (
    <div className="seg" role="radiogroup" aria-label={label} style={{ gridTemplateColumns: `repeat(${options.length}, 1fr)` }}>
      {options.map(([v, label]) => (
        <label key={v} className={value === v ? 'on' : ''}><input type="radio" className="sr-only" name={name} checked={value === v} onChange={() => onChange(v)} />{label}</label>
      ))}
    </div>
  )
}

export default function ProfileForm({ route, mode }: { route: Route; mode: 'create' | 'edit' }) {
  const { me, act, state } = useStore()
  const ui = useUi()
  const next = safeNext(route.query.get('next'))
  const [d, setD] = useState<Draft | null>(() => (me ? initialDraft(me) : null))
  const [tried, setTried] = useState(false)
  const [saved, setSaved] = useState(false) // 저장 직후에는 아래 되돌려 보내기를 하지 않아요
  const fileRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (saved) return
    if (!me) replace(`/login?next=${encodeURIComponent(route.href)}`)
    else if (mode === 'create' && me.profile) replace('/me/profile/edit')
    else if (mode === 'edit' && !me.profile) replace('/onboarding/profile')
  }, [me, mode, route.href, saved])
  // 입력한 것이 있는데 저장하지 않고 다른 화면으로 가면 확인을 받아요(SPEC 3절)
  const dirty = !!me && !!d && !saved && JSON.stringify(d) !== JSON.stringify(initialDraft(me))
  const allowLeave = useLeaveGuard(dirty, (go) => ui.confirm({ title: '작성 중인 내용이 사라져요. 나갈까요?', ok: '나가기', onOk: go }))
  // 등록 화면에 들어올 때 1번(수정 화면은 세지 않아요). 어디서 왔는지: 배너·안내 창 > 마이페이지 > 처음 안내(onboarding)
  useTrackOnce(mode === 'create' && me && !me.profile ? 'start' : null, () => track('profile_start', {
    entry_point: takeHint(prevScreen() === 'SCR-MY-01' ? 'my_page' : 'onboarding', ['banner', 'gate']),
  }))
  if (!me || !d || (!saved && mode === 'create' && me.profile) || (mode === 'edit' && !me.profile)) return null

  const ptype = me.type ?? 'STUDENT'
  const waiting = state === 'pending'
  const converted = isConvertedToStudent(me)
  const student = ptype === 'STUDENT'
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD({ ...d, [k]: v })
  // 위에서부터 차례로 담아 두면, 첫 오류가 곧 화면의 맨 위 오류예요
  const errs: Partial<Record<ErrKey, string>> = {}
  if (!d.photo) errs.photo = '프로필 사진을 올려 주세요'
  if (charLen(d.name) < 1) errs.name = '이름을 적어 주세요'
  else if (nameProblem(d.name.trim())) errs.name = NAME_NOT_ALLOWED
  if (student && !d.gender) errs.gender = '성별을 골라 주세요'
  if (student && (!d.sido || !d.sigungu)) errs.region = '거주 지역을 시/도와 구·시·군까지 골라 주세요'
  // 상태 메시지: 해가 없는 숨은 글자는 저장할 때 지우고, 방향 뒤집기 같은 글자는 미리 알려요(서버와 같은 규칙)
  if (hasHiddenChar(cleanText(d.status))) errs.status = HIDDEN_CHAR_ERROR
  if (student) {
    const ETC = '‘기타’를 골랐어요. 직접 입력해 주세요'
    if (!d.goal) errs.goal = '참여 목적을 하나 골라 주세요'
    if (d.prevJobs.length === 0) errs.prevJobs = '이전 직무를 하나 이상 골라 주세요'
    else if (etcMissing(d.prevJobs, d.prevJobEtc)) errs.prevJobs = ETC
    else if (etcHidden(d.prevJobs, d.prevJobEtc)) errs.prevJobs = HIDDEN_CHAR_ERROR
    if (etcMissing(d.prevDomains, d.prevDomainEtc)) errs.prevDomains = ETC
    else if (etcHidden(d.prevDomains, d.prevDomainEtc)) errs.prevDomains = HIDDEN_CHAR_ERROR
    if (d.wantJobs.length === 0) errs.wantJobs = '희망 직무를 하나 이상 골라 주세요'
    else if (etcMissing(d.wantJobs, d.wantJobEtc)) errs.wantJobs = ETC
    else if (etcHidden(d.wantJobs, d.wantJobEtc)) errs.wantJobs = HIDDEN_CHAR_ERROR
    if (etcMissing(d.wantDomains, d.wantDomainEtc)) errs.wantDomains = ETC
    else if (etcHidden(d.wantDomains, d.wantDomainEtc)) errs.wantDomains = HIDDEN_CHAR_ERROR
  }
  const firstErr = (Object.keys(errs) as ErrKey[])[0]
  const valid = !firstErr

  const submit = () => {
    setTried(true)
    if (!valid || (student && (!d.goal || !d.gender))) {
      ui.toast('빠진 항목이 있어요. 표시된 곳을 확인해 주세요')
      // 첫 오류 칸으로 스크롤하고 초점을 옮겨요(‘기타’ 입력이 비었으면 그 입력 칸으로)
      const box = document.getElementById(`ff-${firstErr}`)
      box?.scrollIntoView({ block: 'center', behavior: 'smooth' })
      const target = box?.querySelector<HTMLElement>('input[aria-invalid="true"]') ?? box?.querySelector<HTMLElement>('input:not([type=radio]), select:not(:disabled), button')
      target?.focus({ preventScroll: true })
      return
    }
    const { goal, gender } = d
    setSaved(true)
    // 매니저·강사는 사진·이름·상태 메시지만 저장해요
    const input = student
      ? {
        ...d, goal: goal!, gender: gender!, name: d.name.trim(), status: cleanText(d.status),
        // 붙여 넣을 때 섞인 해가 없는 숨은 글자는 지워서 보내요(서버도 같은 규칙으로 지워요)
        ...Object.fromEntries((['prevJobEtc', 'prevDomainEtc', 'wantJobEtc', 'wantDomainEtc'] as const).filter((k) => d[k] !== undefined).map((k) => [k, cleanText(d[k] ?? '')])),
      }
      : { photo: d.photo, name: d.name.trim(), status: cleanText(d.status) }
    // 성공 토스트는 저장이 끝난 뒤에 띄워요(실패하면 저장소가 실패 토스트 하나만 띄우고, 이 화면에 그대로 있어요)
    const before = initialDraft(me)
    void act.saveProfile(input).then(() => {
      // 서버가 저장을 마친 뒤에만 보내요. 수강생 항목은 수강생에게만(매니저·강사는 user_type뿐)
      if (mode === 'create') {
        track('profile_complete', student
          ? {
            user_type: 'student', purpose: GOAL_CODE[goal!], prev_job_count: d.prevJobs.length, target_job_count: d.wantJobs.length,
            optional_filled_count: (d.status.trim() ? 1 : 0) + (d.prevDomains.length ? 1 : 0) + (d.wantDomains.length ? 1 : 0),
          }
          : { user_type: ptype.toLowerCase() })
      } else track('profile_update', { changed_fields: changedFields(before, d) })
      allowLeave()
      if (mode === 'create') {
        navigate(next)
        ui.toast(waiting ? '프로필을 미리 등록했어요. 승인되면 글쓰기와 수강생 보기가 열려요' : '프로필을 등록했어요. 이제 글쓰기와 수강생 보기가 열려요')
      } else { navigate('/me'); ui.toast('저장했어요') }
    }, () => setSaved(false))
  }
  const preview: User = { ...me, type: ptype, profile: { ...d, goal: d.goal ?? undefined, gender: d.gender ?? undefined, name: d.name.trim() || me.googleName, registeredAt: '', updatedAt: '' } }
  const onPhoto = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = '' // 같은 파일을 다시 골라도 반응하게
    if (!file) return
    const r = await photoToDataUrl(file)
    // 파일 이름·크기·주소는 보내지 않고 결과 종류만 보내요(ANALYTICS 4.2)
    track('profile_photo_upload', {
      result: r.ok ? 'success' : !file.type.startsWith('image/') ? 'invalid_type' : file.size > MAX_PHOTO_BYTES ? 'too_large' : 'upload_error',
      context: mode === 'create' ? 'onboarding' : 'profile_edit',
    })
    if (r.ok) set('photo', r.dataUrl)
    else ui.toast(r.reason)
  }
  const err = (k: ErrKey) => tried && errs[k] && <p className="field-error" role="alert"><Icon name="alert" size="sm" />{errs[k]}</p>
  const etcBad = (k: ErrKey, codes: string[], etc?: string) => tried && !!errs[k] && (etcMissing(codes, etc) || etcHidden(codes, etc))

  return (
    <div className="container page">
      {mode === 'create' ? (
        <div className="onb-head">
          <span className="pill"><Icon name="idcard" size="sm" />1분이면 끝나요</span>
          <h1>{converted ? '수강생으로 가입됐어요' : '나를 소개하는 카드를 만들어요'}</h1>
          <p className="help" style={{ marginTop: 8, fontSize: 'var(--text-body)' }}>
            {converted ? '관리자가 수강생으로 승인했어요. 미리 쓴 사진·이름·상태 메시지는 채워 뒀어요. ' : waiting ? '관리자 승인을 기다리는 동안 미리 등록해 둘 수 있어요. ' : ''}
            필수 항목(<span style={{ color: 'var(--color-danger)' }}>*</span>)만 채우면 {waiting ? '승인 뒤에 ' : ''}글쓰기와 수강생 보기가 열려요.
          </p>
        </div>
      ) : (
        <>
          <a className="back" href="#/me"><Icon name="chevron-left" size="sm" />마이페이지</a>
          <div className="page-head"><div><h1>프로필 수정</h1><p>바꾼 내용은 저장하면 바로 카드에 반영돼요.</p></div></div>
        </>
      )}
      <div className="form-layout"><div>
        <div className="form-card">
          <section className="fsec"><h2>기본 정보</h2><p className="fdesc">카드 맨 위에 보이는 정보예요.</p>
            <div className="field photo-field" id="ff-photo">
              <span className="label">프로필 사진<span className="req">*</span></span>
              <div className="photo-row">
                <span className="photo-box">{d.photo ? <Avatar user={preview} size="xl" /> : <span className="photo-empty"><Icon name="user" size="lg" /></span>}</span>
                <div>
                  <input ref={fileRef} type="file" accept="image/*" className="sr-only" aria-label="프로필 사진 파일 고르기" tabIndex={-1} onChange={onPhoto} />
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => fileRef.current?.click()}><Icon name="plus" size="sm" />{d.photo ? '사진 바꾸기' : '사진 올리기'}</button>
                  <p className="help">이미지 파일(5MB 이하)만 올릴 수 있어요. 가운데를 정사각형으로 잘라 보여요.</p>
                </div>
              </div>
            </div>
            <div className="field" id="ff-name">
              <label className="label" htmlFor="nm">이름<span className="req">*</span></label>
              <input className="input" id="nm" value={d.name} aria-invalid={tried && !!errs.name} onChange={(e) => { if ([...e.target.value].length <= 20) set('name', e.target.value) }} />
              {err('name')}
              <p className={`count${[...d.name].length >= 20 ? ' over' : ''}`}>{charLen(d.name)} / 20</p>
              <p className="help">구글 계정 이름을 미리 넣었어요. 바꿔도 돼요.</p>
            </div>
            {!student && (
              <div className="field">
                <span className="label">회원 구분</span>
                <div className="type-row">
                  <span className={`tag ${USER_TYPE_TAG[ptype]}`}>{USER_TYPE_NAME[ptype]}</span>
                  <span className="help">{waiting ? '가입할 때 고른 구분이에요. 관리자 승인을 기다리고 있어요.' : '회원 구분은 관리자만 바꿀 수 있어요.'}</span>
                </div>
              </div>
            )}
            {student && <>
            <div className="field" id="ff-gender">
              <span className="label" id="gd-l">성별<span className="req">*</span></span>
              <Seg<Gender> name="gender" label="성별" value={d.gender} onChange={(v) => set('gender', v)} options={[['f', '여성'], ['m', '남성']]} />
              {err('gender')}
              <p className="help">수강생 카드에 보여요.</p>
            </div>
            <div className="field" id="ff-region">
              <span className="label">거주 지역<span className="req">*</span></span>
              <div className="two">
                <select className="select" aria-label="시/도" aria-invalid={tried && !d.sido} value={d.sido ?? ''} onChange={(e) => setD({ ...d, sido: e.target.value || undefined, sigungu: undefined })}>
                  <option value="">시/도 선택</option>
                  {Object.keys(REGIONS).map((s) => <option key={s}>{s}</option>)}
                </select>
                <select className="select" aria-label="구·시·군" aria-invalid={tried && !!d.sido && !d.sigungu} disabled={!d.sido} value={d.sigungu ?? ''} onChange={(e) => set('sigungu', e.target.value || undefined)}>
                  <option value="">구·시·군 선택</option>
                  {(d.sido ? REGIONS[d.sido] : []).map((s) => <option key={s}>{s}</option>)}
                </select>
              </div>
              {err('region')}
              <p className="help">수강생 카드에 보여요.</p>
            </div>
            </>}
            <div className="field" id="ff-status">
              <label className="label" htmlFor="st">상태 메시지<span className="opt">선택</span></label>
              <input className="input" id="st" value={d.status} placeholder="예: 포트폴리오 같이 봐요" aria-invalid={tried && !!errs.status} onChange={(e) => { if ([...e.target.value].length <= 50) set('status', e.target.value) }} />
              {err('status')}
              <p className={`count${[...d.status].length >= 50 ? ' over' : ''}`}>{charLen(d.status)} / 50</p>
            </div>
          </section>
          {student && <>
          <section className="fsec" id="ff-goal"><h2>참여 목적<span className="req" style={{ color: 'var(--color-danger)' }}>*</span></h2><p className="fdesc">이 과정에서 기대하는 것을 하나 골라 주세요.</p>
            <Seg<Goal> name="goal" value={d.goal} onChange={(v) => set('goal', v)} options={[['edu', '교육'], ['job', '취업'], ['both', '둘 다']]} />
            {err('goal')}
          </section>
          <section className="fsec"><h2>이전 경험</h2><p className="fdesc">어떤 일을 해 왔는지 알면 말 걸기가 쉬워져요.</p>
            <div id="ff-prevJobs">
              <Picker label="이전 직무" required options={JOBS} value={d.prevJobs} onChange={(v) => set('prevJobs', v)} etc={d.prevJobEtc} onEtc={(v) => set('prevJobEtc', v)} exclusive="none" etcInvalid={etcBad('prevJobs', d.prevJobs, d.prevJobEtc)} />
              {err('prevJobs')}
            </div>
            <div id="ff-prevDomains">
              <Picker label="이전 도메인(전공)" options={PREV_DOMAINS} value={d.prevDomains} onChange={(v) => set('prevDomains', v)} etc={d.prevDomainEtc} onEtc={(v) => set('prevDomainEtc', v)} etcInvalid={etcBad('prevDomains', d.prevDomains, d.prevDomainEtc)} />
              {err('prevDomains')}
            </div>
          </section>
          <section className="fsec"><h2>희망 분야</h2><p className="fdesc">카드에 연두 태그로 보여요. 여러 개 골라도 돼요.</p>
            <div id="ff-wantJobs">
              <Picker label="희망 직무" required options={WANT_JOBS} value={d.wantJobs} onChange={(v) => set('wantJobs', v)} etc={d.wantJobEtc} onEtc={(v) => set('wantJobEtc', v)} etcInvalid={etcBad('wantJobs', d.wantJobs, d.wantJobEtc)} />
              {err('wantJobs')}
            </div>
            <div id="ff-wantDomains">
              <Picker label="희망 도메인" options={DOMAINS} value={d.wantDomains} onChange={(v) => set('wantDomains', v)} etc={d.wantDomainEtc} onEtc={(v) => set('wantDomainEtc', v)} etcInvalid={etcBad('wantDomains', d.wantDomains, d.wantDomainEtc)} />
              {err('wantDomains')}
            </div>
          </section>
          </>}
        </div>
        <div className="form-actions">
          {mode === 'create' ? <a className="btn btn-ghost" href={`#${next}`} onClick={() => { track('profile_skip'); allowLeave() }}>나중에 하기</a> : <span />}
          <div className="right">
            {mode === 'create'
              ? <button className="btn btn-primary btn-lg" onClick={submit} disabled={!d.photo}>{!d.photo && <Icon name="lock" size="sm" />}등록하기</button>
              : <><a className="btn btn-secondary btn-lg" href="#/me">취소</a><button className="btn btn-strong btn-lg" onClick={submit} disabled={!d.photo}>저장</button></>}
          </div>
        </div>
        {!d.photo && <p className="help photo-need" role="status">프로필 사진을 올리면 {mode === 'create' ? '등록' : '저장'}할 수 있어요.</p>}
        {mode === 'edit' && <p className="leave">탈퇴를 원하시면 관리자에게 알려 주세요. <a href="#/board/new?category=ask">관리자 문의</a></p>}
      </div>
      <aside className="preview">
        <p className="cap"><Icon name="eye" size="sm" />다른 회원에게 이렇게 보여요</p>
        <MemberCard user={preview} />
        <p className="note">{student ? '수강생 목록에 이 카드 그대로 보여요.' : '내 이름을 누르면 이 카드가 창으로 보여요.'}</p>
      </aside>
      </div>
    </div>
  )
}
