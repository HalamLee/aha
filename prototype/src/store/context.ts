import { createContext, useContext } from 'react'
import type { Store } from './types'

/** 가입 동의 화면으로 오는 중인 사람이 있다는 표시(탭을 닫으면 사라져요) */
export const SIGNUP_KEY = 'aha:signup'

export const StoreCtx = createContext<Store | null>(null)

export function useStore(): Store {
  const v = useContext(StoreCtx)
  if (!v) throw new Error('AppStoreProvider 안에서만 쓸 수 있어요')
  return v
}
