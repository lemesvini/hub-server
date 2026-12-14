import { useEffect, useRef, useState } from 'react'
import { play } from './playback'

// O relógio do servidor fica em UTC; o horário mostrado é o de Brasília (ou ?tz=...).
const TIME_ZONE = new URLSearchParams(window.location.search).get('tz') || 'America/Sao_Paulo'

function useClock() {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 10_000)
    return () => window.clearInterval(id)
  }, [])
  try {
    return now.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: TIME_ZONE })
  } catch {
    return now.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
  }
}

export default function Screensaver() {
  const stage = useRef<HTMLDivElement>(null)
  const [message, setMessage] = useState('Procurando fotos e vídeos…')
  const clock = useClock()

  useEffect(() => play(stage.current!, setMessage), [])

  return (
    <div className="saver">
      <div ref={stage} />
      {message && (
        <div className="saver saver-empty">
          <div className="saver-card">
            <div className="saver-clock">{clock}</div>
            <p>{message}</p>
          </div>
        </div>
      )}
    </div>
  )
}
