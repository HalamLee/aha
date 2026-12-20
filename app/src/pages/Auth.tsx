import { useEffect, useRef, useState } from 'react'
import { GoogleG, Icon, LogoMark } from '../components/Icon'
import { NameField } from '../components/NameField'
import { nameError } from '../lib/textRules'
import { track } from '../lib/analytics'
import { useTrackOnce } from '../lib/useTrackOnce'
import { ME_ID, type UserType } from '../mock'
import { navigate, replace, safeNext, type Route } from '../lib/router'
import { takeNext } from '../live/next'
import { SIGNUP_KEY, useStore } from '../store/AppStore'

// SCR-AUTH-01 로그인 · SCR-AUTH-02 가입 동의 (AUTH-01·02·04)
// 데모: 진짜 구글 로그인 대신 바로 로그인돼요. 실제 모드: 구글로 다녀온 뒤(/#/login) 기억해 둔 주소로 보내요.

/** 실제 모드 로그인 실패 코드(서버가 '/?error=코드'로 보내요, LIVE-PLAN 2.3절)별 안내. 그 밖은 기본 문구 */
const SIGN_IN_ERRORS: Record<string, string> = {
  access_denied: '로그인을 취소했어요. 다시 하려면 아래 버튼을 눌러 주세요.',
  suspended: '이용이 정지된 계정이에요. 관리자에게 문의해 주세요.',
  email_not_verified: '구글에서 확인되지 않은 이메일이라 들어갈 수 없어요. 다른 구글 계정으로 해 주세요.',
}

export function Login({ route }: { route: Route }) {
  const { me, demo, act } = useStore()
  const next = safeNext(route.query.get('next'))
  const error = route.query.get('error')
  const failed = demo ? error === '1' : error !== null
  const [entered, setEntered] = useState(false)
  const [busy, setBusy] = useState(false)
  const back = useRef<string | null>(null) // 기억해 둔 주소는 한 번만 꺼내요(효과가 다시 돌아도 같은 곳으로)

  useEffect(() => {
    if (!me || entered) return
    if (demo) return replace('/') // 이미 로그인했으면 홈으로
    // 실제 모드: 구글에서 돌아왔어요 → 기억해 둔 주소로(프로필 등록 전이면 프로필 등록 먼저)
    const to = (back.current ??= takeNext(next))
    replace(me.profile ? to : `/onboarding/profile?next=${encodeURIComponent(to)}`)
  }, [me, entered]) // eslint-disable-line react-hooks/exhaustive-deps

  // 로그인에 실패해서 돌아왔을 때 오류 안내가 뜨면 error_view 1번
  useTrackOnce(failed ? `fail:${error}` : null, () => track('error_view', { error_type: 'login_failed' }))

  const google = () => {
    track('login_click', { entry_point: 'login_page' })
    if (!demo) { setBusy(true); act.signIn(next).catch(() => setBusy(false)); return }
    setEntered(true); demo.loginAsNewcomer(); navigate(`/signup?next=${encodeURIComponent(next)}`)
  }
  const asMember = () => { setEntered(true); demo?.loginAs(ME_ID); navigate(next) }

  return (
    <div className="auth-wrap"><div className="auth-card">
      <div className="auth-intro">
        <LogoMark />
        <h1>아하에 오신 걸 환영해요</h1>
        <p>SeSAC 핀테크 기획자 과정 수강생끼리<br />서로를 알고, 묻고, 나누는 곳이에요.</p>
        <ul>
          <li><Icon name="check" />수강생 프로필 카드로 서로 알기</li>
          <li><Icon name="check" />질문·모임·정보를 한 게시판에서</li>
          <li><Icon name="check" />매일 모아 오는 채용 공고와 소식</li>
        </ul>
      </div>
      <div className="auth-action">
        <h2>구글 계정으로 시작해요</h2>
        {failed && <div className="notice notice-danger" role="alert"><Icon name="alert" size="sm" /><span>{(!demo && error && SIGN_IN_ERRORS[error]) || '로그인하지 못했어요. 잠시 후 다시 시도해 주세요. 계속 안 되면 관리자에게 알려 주세요.'}</span></div>}
        <button className="google-button" onClick={google} disabled={busy} aria-busy={busy}><GoogleG />Google로 계속하기</button>
        <p className="fine">계속하면 <a href="#/terms">이용약관</a>과 <a href="#/privacy">개인정보 처리방침</a>을 확인한 것으로 봐요.</p>
        {demo && <div className="proto-note">
          <b>데모 안내</b>
          <span>위 버튼은 처음 온 사람으로 들어가 가입 동의 → 프로필 등록까지 이어져요.</span>
          <button className="btn btn-secondary btn-sm" onClick={asMember}>이미 가입한 수강생으로 들어가기</button>
          {!failed && <a href={`#/login?error=1&next=${encodeURIComponent(next)}`}>로그인 실패 화면 보기</a>}
        </div>}
      </div>
    </div></div>
  )
}

/** 가입 동의 화면의 회원 구분(2.6절 변경 상자 9번). 기본 선택 없이 꼭 하나를 골라요 */
const TYPE_OPTIONS: [UserType, string][] = [['STUDENT', '수강생'], ['INSTRUCTOR', '강사'], ['MANAGER', '매니저']]

function TypeChoice({ value, onChange, error }: { value: UserType | null; onChange: (t: UserType) => void; error: boolean }) {
  return (
    <fieldset className="type-choice" aria-describedby="type-help">
      <legend className="type-q">어떤 분으로 함께하시나요?</legend>
      <p className="label" id="type-label">회원 구분<span className="req">*</span></p>
      <div className="seg" role="radiogroup" aria-labelledby="type-label" aria-invalid={error}>
        {TYPE_OPTIONS.map(([v, name]) => (
          <label key={v} className={value === v ? 'on' : ''}><input type="radio" className="sr-only" name="member-type" checked={value === v} onChange={() => onChange(v)} />{name}</label>
        ))}
      </div>
      <p className="help" id="type-help">강사·매니저는 관리자 승인 뒤에 글쓰기·댓글·수강생·채용이 열려요.</p>
      {error && <p className="field-error" role="alert"><Icon name="alert" size="sm" />회원 구분을 하나 골라 주세요</p>}
    </fieldset>
  )
}

/** 빠진 첫 칸으로 스크롤하고 초점을 옮겨요 */
function focusFirstMissing(form: HTMLFormElement, field: string) {
  const el = form.querySelector<HTMLInputElement>(`input[name="${field}"]`)
  el?.scrollIntoView({ block: 'center', behavior: 'smooth' })
  el?.focus({ preventScroll: true })
}

export function Signup({ route }: { route: Route }) {
  const { me, act, demo } = useStore()
  const next = safeNext(route.query.get('next'))
  const [name, setName] = useState('')
  const invalidName = nameError(name)
  const [terms, setTerms] = useState(false)
  const [privacy, setPrivacy] = useState(false)
  const [type, setType] = useState<UserType | null>(null)
  const [tried, setTried] = useState(false)
  // 동의 전에는 로그인되지 않은 상태예요. 구글 계정을 고른 직후(SIGNUP_KEY)에만 이 화면이 열려요.
  const pending = !me && sessionStorage.getItem(SIGNUP_KEY) === '1'
  // 강사·매니저 신청이 거절된 사람은 이 화면에서 구분만 다시 골라요
  const rejected = me?.approval === 'rejected'

  useEffect(() => {
    if (!me) { if (!pending) replace('/login') }
    else if (me.consentedAt && !rejected) replace(me.profile ? next : `/onboarding/profile?next=${encodeURIComponent(next)}`)
  }, [me, pending, next, rejected])
  if ((me?.consentedAt && !rejected) || (!me && !pending)) return null

  // 수강생은 바로 프로필 등록, 강사·매니저는 승인을 기다리는 동안 프로필을 미리 등록할 수 있어요
  const after = () => navigate(`/onboarding/profile?next=${encodeURIComponent(next)}`)
  const agree = async (t: UserType) => {
    try { await act.consent(t, name.trim()) } catch { return } // 실패하면 저장소가 토스트로 알려요. 이 화면에 그대로 있어요
    sessionStorage.removeItem(SIGNUP_KEY)
    after()
  }
  const retype = async (t: UserType) => {
    try { await act.chooseType(t) } catch { return }
    after()
  }

  if (rejected) {
    return (
      <div className="auth-wrap"><form className="consent" noValidate onSubmit={(e) => { e.preventDefault(); setTried(true); if (type) void retype(type); else focusFirstMissing(e.currentTarget, 'member-type') }}>
        <h1>회원 구분을 다시 골라 주세요</h1>
        <div className="notice notice-danger" role="status" style={{ margin: '12px 0 20px' }}><Icon name="alert" size="sm" /><span>강사·매니저 신청이 승인되지 않았어요. 구분을 다시 골라 주세요.</span></div>
        <TypeChoice value={type} onChange={setType} error={tried && !type} />
        <button className="btn btn-primary btn-lg btn-block" style={{ marginTop: 24 }}>{type && type !== 'STUDENT' ? '다시 신청하기' : '가입하기'}</button>
      </form></div>
    )
  }

  return (
    <div className="auth-wrap"><form className="consent" noValidate onSubmit={(e) => {
      e.preventDefault()
      setTried(true)
      if (!invalidName && type && terms && privacy) void agree(type)
      else focusFirstMissing(e.currentTarget, invalidName ? 'name' : !type ? 'member-type' : !terms ? 'terms' : 'privacy')
    }}>
      <h1>시작하기 전에 동의가 필요해요</h1>
      <p className="lead">이름을 적고 회원 구분을 골라 주세요.</p>
      <NameField value={name} onChange={setName} error={tried ? invalidName : undefined} />
      <TypeChoice value={type} onChange={setType} error={tried && !type} />
      <label className="check all"><input type="checkbox" checked={terms && privacy} onChange={(e) => { setTerms(e.target.checked); setPrivacy(e.target.checked) }} /><span>전체 동의</span></label>
      <div className="items">
        <div className="item"><div className="row">
          <label className="check"><input type="checkbox" name="terms" aria-invalid={tried && !terms} checked={terms} onChange={(e) => setTerms(e.target.checked)} /><span><span className="req">필수</span>이용약관 동의</span></label>
          <a className="more" href="#/terms" target="_blank" rel="noopener">보기</a>
        </div>
          {tried && !terms && <p className="field-error" role="alert"><Icon name="alert" size="sm" />이용약관에 동의해 주세요</p>}
        </div>
        <div className="item"><div className="row">
          <label className="check"><input type="checkbox" name="privacy" aria-invalid={tried && !privacy} checked={privacy} onChange={(e) => setPrivacy(e.target.checked)} /><span><span className="req">필수</span>개인정보 수집·이용 동의</span></label>
          <a className="more" href="#/privacy" target="_blank" rel="noopener">자세히</a>
        </div>
          {tried && !privacy && <p className="field-error" role="alert"><Icon name="alert" size="sm" />개인정보 수집·이용에 동의해 주세요</p>}
          <dl className="summary"><dt>모으는 것</dt><dd>구글 계정 이름·이메일, 가입 실명, 프로필에 직접 적은 정보</dd><dt>쓰는 곳</dt><dd>로그인, 수강생 프로필과 게시판 운영</dd><dt>보관 기간</dt><dd>탈퇴할 때까지 (탈퇴하면 바로 지워요)</dd></dl>
        </div>
      </div>
      <p className="analytics"><Icon name="alert" size="sm" /><span>서비스 개선을 위해 GA4·Amplitude로 이용 기록을 모아요. 이름·이메일은 보내지 않아요.{demo && ' (데모에는 분석 도구가 없어요)'}</span></p>
      {/* 버튼은 잠그지 않아요(2.6절 변경 상자 10번 ②): 누르면 빠진 첫 칸으로 초점이 가고 빨간 안내가 떠요 */}
      <button className="btn btn-primary btn-lg btn-block">동의하고 시작하기</button>
    </form></div>
  )
}
