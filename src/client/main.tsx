import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource/barlow-semi-condensed/500.css'
import '@fontsource/barlow-semi-condensed/600.css'
import '@fontsource/barlow-semi-condensed/700.css'
import { App } from './App'
import './index.css'
import { device } from './lib/push'
import { StoreProvider } from './lib/store'

// 端末 ID は初回起動で作る（以降すべてのリクエストに付く）
device.id()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <StoreProvider>
      <App />
    </StoreProvider>
  </StrictMode>,
)
