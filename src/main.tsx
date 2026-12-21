import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import './themes/classic.css'

// A new version purges the old one's cached files, including the worker this page
// would load next, so the page reloads onto the new version as soon as it takes over.
if ('serviceWorker' in navigator && navigator.serviceWorker.controller) {
  navigator.serviceWorker.addEventListener('controllerchange', () => window.location.reload())
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
