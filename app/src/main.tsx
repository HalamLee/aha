import './lib/router' // 예전 #/ 주소를 다른 모듈이 읽기 전에 바꿔요
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { UiProvider } from './components/Ui'
import { startSentry } from './lib/sentry'
import { AppStoreProvider } from './store/AppStore'
import './styles/tokens.css'
import './styles/components.css'
import './styles/pages.css'
import './styles/theme-inflearn.css'
import './styles/proto.css'
import './styles/notifications.css'

// 이전 운영 개발계 링크도 별도 개발계 환경으로 보내 운영 DB 편집을 막아요.
const devUrl = import.meta.env.VITE_DEV_URL as string | undefined
if (devUrl && new URLSearchParams(window.location.search).get('analytics') === 'off') {
  const target = new URL(devUrl)
  target.pathname = window.location.pathname
  target.search = window.location.search
  window.location.replace(target.href)
} else createRoot(document.getElementById('root')!, startSentry()).render(
  <StrictMode>
    <AppStoreProvider>
      <UiProvider>
        <App />
      </UiProvider>
    </AppStoreProvider>
  </StrictMode>,
)
