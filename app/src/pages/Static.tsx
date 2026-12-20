import type { ReactNode } from 'react'
import { Icon } from '../components/Icon'
import { track } from '../lib/analytics'
import { useTrackOnce } from '../lib/useTrackOnce'

// SCR-ETC-01 개인정보 처리방침 · SCR-ETC-02 이용약관 · SCR-ETC-03 404 (ETC-01)
// 문구는 시안 그대로의 예시예요. 실제 문구는 확정 전이에요.

function Legal({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="container container-narrow page">
      <div className="page-head"><div>
        <span className="draft"><Icon name="alert" size="sm" />시안용 예시 문구 · 실제 문구는 확정 전</span>
        <h1 style={{ marginTop: 10 }}>{title}</h1><p>시행일 2026년 12월 21일</p>
      </div></div>
      <article className="prose">{children}</article>
    </div>
  )
}

export const Privacy = () => (
  <Legal title="개인정보 처리방침">
    <h2>1. 모으는 정보</h2>
    <div className="table-wrap"><table>
      <thead><tr><th>구분</th><th>항목</th><th>언제</th></tr></thead>
      <tbody>
        <tr><td>필수</td><td>구글 계정 이름, 이메일</td><td>처음 로그인할 때</td></tr>
        <tr><td>필수</td><td>실명</td><td>가입에 동의할 때</td></tr>
        <tr><td>필수</td><td>프로필 이름, 참여 목적, 이전·희망 직무</td><td>프로필을 등록할 때</td></tr>
        <tr><td>선택</td><td>상태 메시지, 도메인, 거주 지역(시/도·구), 성별, 구글 프로필 사진</td><td>직접 입력한 경우에만</td></tr>
      </tbody>
    </table></div>
    <h2>2. 쓰는 곳</h2>
    <ul><li>로그인과 본인 확인</li><li>수강생 프로필 카드와 게시판 운영</li><li>서비스 개선을 위한 이용 통계(GA4·Amplitude, 이름·이메일은 보내지 않아요)</li></ul>
    <h2>3. 보관과 파기</h2>
    <p>탈퇴하면 프로필, 이메일, 구글 연결 정보, 스크랩, 좋아요를 바로 지워요. 쓴 글과 댓글은 ‘탈퇴한 수강생’으로 남아요.</p>
    <h2>4. 누가 볼 수 있나요</h2>
    <p>프로필은 프로필을 등록한 수강생과 관리자만 봐요. 검색 엔진에는 노출하지 않아요.</p>
    <h2>5. 문의</h2>
    <p>개인정보 관련 문의는 관리자 문의 창구로 보내 주세요.</p>
  </Legal>
)

export const Terms = () => (
  <Legal title="이용약관">
    <h2>제1조 목적</h2>
    <p>이 약관은 아하(이하 ‘서비스’)를 SeSAC 핀테크 기획자 과정 수강생이 이용하는 데 필요한 약속을 정해요.</p>
    <h2>제2조 이용 대상</h2>
    <p>구글 계정으로 로그인한 과정 수강생과 관리자가 이용할 수 있어요.</p>
    <h2>제3조 지켜 주세요</h2>
    <ul><li>다른 사람의 연락처·개인정보를 올리지 않아요.</li><li>비방, 광고, 저작권을 침해하는 글을 올리지 않아요.</li><li>채용·소식의 원문은 링크로만 나눠요.</li></ul>
    <h2>제4조 글의 관리</h2>
    <p>운영 정책에 맞지 않는 글과 댓글은 관리자가 숨길 수 있어요. 숨긴 댓글 자리에는 ‘운영 정책에 따라 숨겨진 댓글이에요’가 표시돼요.</p>
    <h2>제5조 이용 제한</h2>
    <p>약속을 반복해서 어기면 이용을 정지할 수 있어요. 정지해도 쓴 글은 남아요.</p>
  </Legal>
)

export const NotFound = () => {
  useTrackOnce('not-found', () => track('error_view', { error_type: 'not_found' }))
  return (
  <div className="container page" style={{ minHeight: '60vh', display: 'grid', placeItems: 'center' }}>
    <div style={{ textAlign: 'center', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12, maxWidth: 420 }}>
      <svg viewBox="0 0 120 100" width="140" height="117" aria-hidden="true">
        <path d="M60 6C30 6 6 26 6 51c0 14 7.6 26.6 19.6 35.2L20.4 95c-.8 2.6 2 4.6 4.3 3.2l20.8-13.3c4.6 1 9.4 1.5 14.5 1.5 30 0 54-20 54-44.4S90 6 60 6Z" style={{ fill: 'var(--lime-50)' }} />
        <text x="60" y="62" textAnchor="middle" fontFamily="Pretendard Variable, sans-serif" fontSize="34" fontWeight="800" style={{ fill: 'var(--lime-700)' }}>404</text>
      </svg>
      <h1>페이지를 찾을 수 없어요</h1>
      <p style={{ color: 'var(--color-text-sub)' }}>주소가 바뀌었거나 지워진 페이지예요. 홈에서 다시 찾아볼까요?</p>
      <a className="btn btn-primary btn-lg" href="#/" style={{ marginTop: 8 }}><Icon name="home" />홈으로</a>
    </div>
  </div>
  )
}
