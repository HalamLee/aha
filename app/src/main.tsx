import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { UiProvider } from './components/Ui'
import { AppStoreProvider } from './store/AppStore'
import './styles/tokens.css'
import './styles/components.css'
import './styles/pages.css'
import './styles/theme-inflearn.css'
import './styles/proto.css'
import './styles/notifications.css'

// 이전 운영 검수 링크도 별도 검수 환경으로 보내 운영 DB 편집을 막아요.
const qaUrl = import.meta.env.VITE_QA_URL as string | undefined
if (qaUrl && new URLSearchParams(window.location.search).get('analytics') === 'off') {
  const target = new URL(qaUrl)
  target.search = window.location.search
  target.hash = window.location.hash
  window.location.replace(target.href)
} else createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AppStoreProvider>
      <UiProvider>
        <App />
      </UiProvider>
    </AppStoreProvider>
  </StrictMode>,
)
