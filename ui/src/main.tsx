import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
// Unbounded, a fonte do hub, servida junto com a interface (funciona sem internet)
import '@fontsource/unbounded/latin-300.css'
import '@fontsource/unbounded/latin-400.css'
import '@fontsource/unbounded/latin-500.css'
import '@fontsource/unbounded/latin-600.css'
import '@fontsource/unbounded/latin-700.css'
import './index.css'
import App from './App.tsx'
import { engine } from './engine'

engine.connect()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
