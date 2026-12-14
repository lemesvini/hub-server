// Item "Spotify": mostra o que está tocando (capa no quadrado) e abre o player.
// No touchpad: em cima tocar/pausar, embaixo próxima. Escrito pro hub-server.
import type { DeckItem } from '../../deck'
import { colors } from '../../theme'
import PlayerScreen from './PlayerScreen'
import { isPlaying, send, togglePlay, useNowPlaying, type NowPlaying } from './store'

function NoteIcon() {
  return (
    <svg viewBox="0 0 64 64" aria-hidden="true">
      <path d="M26 46V14l24-5v31" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinejoin="round" />
      <circle cx="20" cy="46" r="6" fill="currentColor" />
      <circle cx="44" cy="40" r="6" fill="currentColor" />
    </svg>
  )
}

function describe(np: NowPlaying): string {
  switch (np.state) {
    case 'playing':
      return `${np.title} · ${np.artist}`
    case 'paused':
      return `pausado · ${np.title}`
    case 'idle':
      return 'nada tocando agora'
    case 'unconfigured':
      return 'faça o login com server/spotify_login.py'
    case 'error':
      return 'sem conexão com o spotify'
    default:
      return 'conectando ao spotify…'
  }
}

export function useSpotifyItem(): DeckItem {
  const np = useNowPlaying()
  const hasTrack = np.state === 'playing' || np.state === 'paused'
  return {
    key: 'spotify',
    title: 'Spotify',
    description: describe(np),
    color: colors.verde,
    icon: hasTrack && np.art ? <img className="tile-art" src={np.art} alt="" /> : <NoteIcon />,
    screen: PlayerScreen,
    liftOnPress: true,
    keepAwake: isPlaying,
    buttons: hasTrack
      ? [
          { position: 'up', title: np.state === 'playing' ? 'pausar' : 'tocar', onPress: togglePlay },
          { position: 'down', title: 'próxima', onPress: () => send('next') },
        ]
      : undefined,
  }
}
