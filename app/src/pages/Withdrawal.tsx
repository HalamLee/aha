import { Icon } from '../components/Icon'
import { useUi } from '../components/Ui'
import { replace } from '../lib/router'
import { useStore } from '../store/AppStore'
import { Head } from './AdminForms'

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
  return <main className="container page">
    <a className="my-back" href="#/me"><Icon name="chevron-left" size="sm" />마이페이지</a>
    <Head title="회원 탈퇴" desc="탈퇴 전에 삭제되는 정보와 남는 글을 확인해 주세요." />
    <section className="card" style={{ maxWidth: 640, padding: 24 }}>
      <h2>탈퇴하면 이렇게 처리돼요</h2>
      <ul>
        <li>프로필과 이메일, 구글 연결 정보가 삭제돼요.</li>
        <li>스크랩과 좋아요가 삭제돼요.</li>
        <li>쓴 글과 댓글은 ‘탈퇴한 수강생’으로 남아요.</li>
      </ul>
      <p className="help">탈퇴한 계정은 복구할 수 없어요.</p>
      <button className="btn btn-danger" onClick={withdraw}>회원 탈퇴</button>
    </section>
  </main>
}
