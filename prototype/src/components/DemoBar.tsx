import { useState } from 'react'
import { navigate } from '../lib/router'
import { useStore } from '../store/AppStore'
import type { DemoState } from '../store/selectors'
import { Icon } from './Icon'
import { useUi } from './Ui'

// 프로토타입 전용: 맨 위 안내 띠 + 구석의 데모 상태 전환기. 실제 서비스에서는 지워요.

export const ProtoBand = () => (
  <div className="proto-band" role="note">프로토타입 · 모든 데이터는 가짜예요 <span>변경 내용은 이 브라우저에만 저장돼요</span></div>
)

const STATES: [DemoState, string][] = [['guest', '비로그인'], ['pending', '승인 대기'], ['noprofile', '프로필 미등록'], ['member', '수강생'], ['admin', '관리자']]

export function DemoSwitcher() {
  const { state, demo } = useStore()
  const ui = useUi()
  const [open, setOpen] = useState(false) // 화면을 가리지 않게 접힌 채로 시작해요
  const label = STATES.find(([s]) => s === state)?.[1]

  if (!demo) return null // 실제 모드에는 데모 전환기가 없어요
  if (!open) {
    return (
      <button className="demo-switch demo-pill" onClick={() => setOpen(true)} aria-label={`데모 보기 열기, 지금: ${label}`}>
        데모: {label}<Icon name="chevron-down" size="sm" />
      </button>
    )
  }
  return (
    <div className="demo-switch" role="group" aria-label="데모 보기">
      <div className="demo-head">
        <b>데모 보기</b>
        <button className="demo-x" onClick={() => setOpen(false)} aria-label="접기"><Icon name="x" size="sm" /></button>
      </div>
      <div className="demo-seg">
        {STATES.map(([s, name]) => (
          <button key={s} aria-pressed={state === s} onClick={() => { demo!.setDemo(s); setOpen(false); ui.toast(`${name} 상태로 바꿨어요`) }}>{name}</button>
        ))}
      </div>
      <button className="demo-reset" onClick={() => ui.confirm({
        title: '데모를 처음 상태로 되돌릴까요?', desc: '쓴 글, 댓글, 좋아요, 스크랩, 프로필 변경이 모두 처음 더미 데이터로 돌아가요.', ok: '초기화',
        onOk: () => { demo!.resetAll(); navigate('/'); ui.toast('데모를 초기화했어요') },
      })}><Icon name="refresh" size="sm" />데모 초기화</button>
    </div>
  )
}
