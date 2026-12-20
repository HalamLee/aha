import { Icon } from '../components/Icon'
import { useUi } from '../components/Ui'
import { replace } from '../lib/router'
import { useStore } from '../store/AppStore'

export default function Withdrawal() {
  const { me, state, act } = useStore()
  const ui = useUi()
  if (!me || state === 'guest') return null
  const withdraw = () => ui.confirm({
    title: '회원 탈퇴를 진행할까요?',
    desc: '탈퇴하면 프로필, 이메일, 구글 연결 정보, 스크랩, 좋아요를 바로 지워요. 쓴 글과 댓글은 ‘탈퇴한 수강생’으로 남아요. 탈퇴 후에는 계정을 되돌릴 수 없어요.',
    ok: '탈퇴하기',
    onOk: async () => {
      try { await act.withdraw(); replace('/') }
      catch { ui.toast('탈퇴 처리에 실패했어요. 잠시 뒤 다시 시도해 주세요.') }
    },
  })
  return (
    <div className="container container-narrow page">
      <a className="back" href="#/me"><Icon name="chevron-left" size="sm" />마이페이지</a>
      <div className="page-head"><div>
        <h1>회원 탈퇴</h1>
        <p>탈퇴 전에 삭제되는 정보와 남는 글을 확인해 주세요.</p>
      </div></div>
      <section className="form-card">
        <div className="fsec"><h2>탈퇴하면 이렇게 처리돼요</h2></div>
        <ul className="withdraw-list">
          <li><Icon name="user" /><span>프로필과 이메일, 구글 연결 정보가 삭제돼요.</span></li>
          <li><Icon name="heart" /><span>스크랩과 좋아요가 삭제돼요.</span></li>
          <li><Icon name="message" /><span>쓴 글과 댓글은 ‘탈퇴한 수강생’으로 남아요.</span></li>
        </ul>
        <p className="withdraw-warn"><Icon name="alert" size="sm" />탈퇴한 계정은 복구할 수 없어요.</p>
      </section>
      <div className="form-actions">
        <a className="btn btn-secondary btn-lg" href="#/me">취소</a>
        <button className="btn btn-danger-fill btn-lg" onClick={withdraw}>회원 탈퇴</button>
      </div>
    </div>
  )
}
