// Player em tela cheia, no jeito dos players de música de TV: fundo com a capa
// desfocada, capa grande à esquerda, faixa, progresso e controles à direita.
// Arrastar escolhe o controle; pinçar e soltar aperta. Escrito pro hub-server.
import { useState } from 'react'
import { useNavCommands } from '../../hooks'
import { formatTime, progressOf, send, togglePlay, useNowPlaying, useTick } from './store'

type ControlId = 'back' | 'previous' | 'play' | 'next'
const CONTROLS: ControlId[] = ['back', 'previous', 'play', 'next']

const stroke = { fill: 'none', stroke: 'currentColor', strokeWidth: 3.6, strokeLinecap: 'round', strokeLinejoin: 'round' } as const

function ControlIcon({ id, playing }: { id: ControlId; playing: boolean }) {
  switch (id) {
    case 'back':
      return (
        <svg viewBox="0 0 48 48" aria-hidden="true">
          <path d="M28 12L16 24l12 12" {...stroke} />
        </svg>
      )
    case 'previous':
      return (
        <svg viewBox="0 0 48 48" aria-hidden="true">
          <path d="M14 12v24" {...stroke} />
          <path d="M36 12L19 24l17 12z" fill="currentColor" />
        </svg>
      )
    case 'next':
      return (
        <svg viewBox="0 0 48 48" aria-hidden="true">
          <path d="M34 12v24" {...stroke} />
          <path d="M12 12l17 12-17 12z" fill="currentColor" />
        </svg>
      )
    case 'play':
      return playing ? (
        <svg viewBox="0 0 48 48" aria-hidden="true">
          <rect x="13" y="11" width="8" height="26" rx="2" fill="currentColor" />
          <rect x="27" y="11" width="8" height="26" rx="2" fill="currentColor" />
        </svg>
      ) : (
        <svg viewBox="0 0 48 48" aria-hidden="true">
          <path d="M15 10l24 14-24 14z" fill="currentColor" />
        </svg>
      )
  }
}

const EMPTY: Record<string, string> = {
  loading: 'conectando ao spotify…',
  idle: 'nada tocando agora',
  unconfigured: 'faça o login com server/spotify_login.py',
  error: 'sem conexão com o spotify',
}

export default function PlayerScreen({ onBack }: { onBack: () => void }) {
  const np = useNowPlaying()
  const [focus, setFocus] = useState(CONTROLS.indexOf('play'))
  useTick(1000)

  useNavCommands((cmd) => {
    if (cmd.type === 'back') return onBack()
    if (cmd.type === 'scroll') {
      setFocus((f) => Math.min(CONTROLS.length - 1, Math.max(0, f + cmd.dir)))
    } else if (cmd.type === 'select') {
      const id = CONTROLS[focus]
      if (id === 'back') onBack()
      else if (id === 'play') togglePlay()
      else send(id)
    }
  })

  const hasTrack = np.state === 'playing' || np.state === 'paused'
  const playing = np.state === 'playing'
  const duration = np.duration_ms ?? 0
  const progress = progressOf(np)

  return (
    <div className="player">
      {hasTrack && np.thumb && (
        <div className="player-bg">
          <img src={np.thumb} alt="" />
        </div>
      )}
      <div className="player-shade" />

      <div className="player-main">
        <div className="player-art">
          {hasTrack && np.art ? <img src={np.art} alt="" /> : <div className="player-art-empty" />}
        </div>

        <div className="player-info">
          {hasTrack ? (
            <>
              {np.device && <div className="player-device">tocando em {np.device}</div>}
              <h1 className="player-title">{np.title}</h1>
              <p className="player-artist">{np.artist}</p>
              {np.album && <p className="player-album">{np.album}</p>}
              <div className="player-progress">
                <div style={{ width: `${duration ? (progress / duration) * 100 : 0}%` }} />
              </div>
              <div className="player-times">
                <span>{formatTime(progress)}</span>
                <span>-{formatTime(duration - progress)}</span>
              </div>
            </>
          ) : (
            <h1 className="player-title dim-text">{EMPTY[np.state] ?? ''}</h1>
          )}

          <div className="player-controls">
            {CONTROLS.map((id, i) => (
              <div key={id} className={`player-button ${id} ${i === focus ? 'focused' : ''}`}>
                <ControlIcon id={id} playing={playing} />
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}
