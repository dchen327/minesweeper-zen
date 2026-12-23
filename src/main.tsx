import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import './themes/classic.css'
import { watchForUpdate } from './update'

watchForUpdate()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
