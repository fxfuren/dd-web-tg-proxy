import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'

const themeMedia = window.matchMedia('(prefers-color-scheme: dark)')

const syncPreferredTheme = (matches: boolean) => {
  document.documentElement.classList.toggle('dark', matches)
  document.documentElement.style.colorScheme = matches ? 'dark' : 'light'
}

syncPreferredTheme(themeMedia.matches)
themeMedia.addEventListener('change', (event) => {
  syncPreferredTheme(event.matches)
})

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
