import type { ReactNode } from 'react'
import { LiveStoreProvider } from '../live/LiveStore'
import { DemoStoreProvider } from './DemoStore'

// 모드별 저장소(LIVE-PLAN 5.1절). VITE_APP_MODE는 빌드할 때 글자로 박혀서, 데모 빌드에서는 아래 live 쪽이
// 쓰이지 않는 코드로 빠져요(서버를 부르는 길이 데모 결과물에 생기지 않아요). 반대로 실제 빌드에서는 데모 저장소가 쓰이지 않아요.
export { SIGNUP_KEY, useStore } from './context'
export type { Store, Actions, DemoActions } from './types'

export function AppStoreProvider({ children }: { children: ReactNode }) {
  if (import.meta.env.VITE_APP_MODE === 'live') return <LiveStoreProvider>{children}</LiveStoreProvider>
  return <DemoStoreProvider>{children}</DemoStoreProvider>
}
