import { Icon } from './Icon'
import { Tooltip } from './Tooltip'

/**
 * 데모에서 "개발계에서만 보이는 기능"에 붙이는 표시예요. 알약 "개발계 전용" + 설명 (i) 버튼.
 * 운영·개발계(실제 모드)에서는 그리지 않아요. 호출하는 쪽에서 데모일 때만 쓰세요.
 */
export function DevOnlyInfo({ what }: { what: string }) {
  const text = `${what} 개발계(테스트 서버)의 관리자에게만 보이는 기능이고, 운영에는 없어요. 데모에서는 모양만 보여 주고 실제로는 동작하지 않아요.`
  return (
    <span className="dev-only">
      <span className="dev-only-flag">개발계 전용</span>
      <Tooltip text={text} tap><button type="button" className="tip-btn dev-only-info" aria-label="개발계 전용 기능 설명"><Icon name="info" size="sm" /></button></Tooltip>
    </span>
  )
}
