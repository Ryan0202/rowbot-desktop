import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'

const isBubbleWindow = new URLSearchParams(window.location.search).get('view') === 'bubble'

document.body.dataset.appView = isBubbleWindow ? 'bubble' : 'main'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App mode={isBubbleWindow ? 'bubble' : 'main'} />
  </StrictMode>,
)
