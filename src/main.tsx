import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import './themes/classic.css'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
