// Player do Spotify no formato do deck: capa, faixa e progresso no deck preto (com a
// capa desfocada no fundo), touchpad da mão à direita.
// Touchpad: em cima tocar/pausar · embaixo voltar · arrastar ← → troca de faixa ·
// pinçar e soltar no meio = tocar/pausar. Escrito pro hub-server.
import { padSlotAt, type PadButton } from '../../deck'
import { engine } from '../../engine'
import HandPad from '../../HandPad'
import { useNavCommands } from '../../hooks'
import { formatTime, progressOf, send, togglePlay, useNowPlaying, useTick } from './store'

const EMPTY: Record<string, string> = {
  loading: 'conectando ao spotify…',
  idle: 'nada tocando agora',
  unconfigured: 'faça o login com server/spotify_login.py',
  error: 'sem conexão com o spotify',
}

export default function PlayerScreen({ onBack }: { onBack: () => void }) {
  const np = useNowPlaying()
  useTick(1000)

  const hasTrack = np.state === 'playing' || np.state === 'paused'
  const buttons: PadButton[] = [
    ...(hasTrack
      ? [{ position: 'up' as const, title: np.state === 'playing' ? 'pausar' : 'tocar', onPress: togglePlay }]
      : []),
    { position: 'down', title: 'voltar', onPress: onBack },
  ]

  useNavCommands((cmd) => {
    if (cmd.type === 'back') return onBack()
    if (cmd.type === 'pad') return buttons.find((b) => b.position === cmd.slot)?.onPress()
    if (cmd.type === 'scroll') {
      if (hasTrack) send(cmd.dir > 0 ? 'next' : 'previous')
    } else if (cmd.type === 'select') {
      const slot = padSlotAt(engine.latest?.cursor)
      const button = slot && buttons.find((b) => b.position === slot)
      if (button) button.onPress()
      else if (hasTrack) togglePlay()
    }
  })

  const duration = np.duration_ms ?? 0
  const progress = progressOf(np)

  return (
    <div className="stage">
      <main className="deck player">
        {hasTrack && np.thumb && <img className="player-bg" src={np.thumb} alt="" />}
        <div className="player-shade" />
        {hasTrack ? (
          <div className="player-main">
            {np.art && <img className="player-art" src={np.art} alt="" />}
            <div className="player-info">
              <div className="player-device">{np.state === 'playing' ? 'tocando' : 'pausado'}{np.device ? ` · ${np.device}` : ''}</div>
              <h1 className="player-title">{np.title}</h1>
              <p className="player-artist">{np.artist}</p>
              <div className="player-progress">
                <div style={{ width: `${duration ? (progress / duration) * 100 : 0}%` }} />
              </div>
              <div className="player-times">
                <span>{formatTime(progress)}</span>
                <span>-{formatTime(duration - progress)}</span>
              </div>
            </div>
          </div>
        ) : (
          <p className="player-empty">{EMPTY[np.state] ?? ''}</p>
        )}
      </main>
      <HandPad hint="arrastar: trocar de faixa" buttons={buttons} />
    </div>
  )
}
