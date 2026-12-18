import type { ReactNode } from 'react'
import { DemoStoreProvider } from './DemoStore'

// 모드별 저장소. 지금은 데모 저장소만 있어요(실제 연결은 F3에서 LiveStore를 붙여요).
export { SIGNUP_KEY, useStore } from './context'
export type { Store, Actions, DemoActions } from './types'

export function AppStoreProvider({ children }: { children: ReactNode }) {
  return <DemoStoreProvider>{children}</DemoStoreProvider>
}
