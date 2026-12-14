import { useEffect, useRef, useState } from 'react'
import { engine } from './engine'
import GestureControl from './screens/GestureControl'
import Home, { type DeckItemId } from './screens/Home'
import Screensaver from './screens/Screensaver'

type Screen = 'home' | DeckItemId

// Parâmetros pela URL do quiosque, ex.: http://127.0.0.1:8080/?idle=300
//   idle  = segundos sem mão até o screensaver (padrão 120)
//   saver = 0 desliga o screensaver
const params = new URLSearchParams(window.location.search)
const IDLE_MS = (Number(params.get('idle')) || 120) * 1000
const SAVER_ON = params.get('saver') !== '0'
const WAKE_MS = 500 // mão visível por esse tempo acorda a tela

export default function App() {
  const [screen, setScreen] = useState<Screen>('home')
  const [saver, setSaver] = useState(false)
  const saverRef = useRef(false)

  useEffect(() => {
    let lastHand = performance.now()
    let handSince: number | null = null

    const offState = engine.onState((s) => {
      const now = performance.now()
      if (s.hand) {
        lastHand = now
        if (handSince === null) handSince = now
      } else {
        handSince = null
      }
    })

    const wake = () => {
      lastHand = performance.now()
      if (saverRef.current) {
        saverRef.current = false
        setSaver(false)
        setScreen('home')
      }
    }

    const tick = window.setInterval(() => {
      const now = performance.now()
      if (saverRef.current) {
        if (handSince !== null && now - handSince >= WAKE_MS) wake()
      } else if (SAVER_ON && now - lastHand >= IDLE_MS) {
        saverRef.current = true
        setSaver(true)
      }
    }, 250)

    // teclado (pra desenvolver): qualquer tecla acorda e conta como atividade
    const onKey = () => wake()
    window.addEventListener('keydown', onKey, true)

    return () => {
      offState()
      window.clearInterval(tick)
      window.removeEventListener('keydown', onKey, true)
    }
  }, [])

  if (saver) return <Screensaver />

  return (
    <div className="app">
      {screen === 'home' && <Home onOpen={(id) => setScreen(id)} />}
      {screen === 'gesture' && <GestureControl onBack={() => setScreen('home')} />}
    </div>
  )
}
