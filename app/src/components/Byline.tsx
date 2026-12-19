import { Icon } from './Icon'

// 관리자 모드로 쓴 글·댓글(asAdmin)의 작성자 표시: 이름·사진 대신 "관리자"와 관리자 아바타만 보여요. 카드 창도 없어요.

export function AdminAvatar({ size = 'md' }: { size?: 'xs' | 'sm' | 'md' }) {
  return <span className={`avatar avatar-admin${size !== 'md' ? ` avatar-${size}` : ''}`} aria-hidden="true"><Icon name="settings" size="sm" /></span>
}
