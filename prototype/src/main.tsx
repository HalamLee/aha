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

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AppStoreProvider>
      <UiProvider>
        <App />
      </UiProvider>
    </AppStoreProvider>
  </StrictMode>,
)
