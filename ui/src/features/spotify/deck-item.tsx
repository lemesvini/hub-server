// Item "Spotify": mostra o que está tocando (discman) e abre o player.
// No touchpad: em cima tocar/pausar, embaixo próxima. Escrito pro hub-server.
import type { DeckItem } from '../../deck'
import discman from '../../assets/discman-girando.gif'
import PlayerScreen from './PlayerScreen'
import { isPlaying, send, togglePlay, useNowPlaying } from './store'

export function useSpotifyItem(): DeckItem {
  const np = useNowPlaying()
  const hasTrack = np.state === 'playing' || np.state === 'paused'
  return {
    key: 'spotify',
    title: 'Spotify',
    image: discman,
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
