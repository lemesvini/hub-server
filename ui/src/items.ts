// Itens do deck, na ordem (como o src/components/items.tsx do hub). Cada feature
// exporta o seu item; é um hook porque alguns mudam com o estado (ex.: lâmpada acesa).
import type { DeckItem } from './deck'
import { useLampItem } from './features/lamp/deck-item'
import { screensaverItem } from './features/screensaver/deck-item'
import { settingsItem } from './features/settings/deck-item'
import { useSpotifyItem } from './features/spotify/deck-item'

export function useDeckItems(): DeckItem[] {
  const lampItem = useLampItem()
  const spotifyItem = useSpotifyItem()

  // Configurações (brilho, screensaver, gesture control) fica sempre por último.
  return [screensaverItem, lampItem, spotifyItem, settingsItem]
}
