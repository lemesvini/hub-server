// Itens do deck, na ordem (como o src/components/items.tsx do hub). Cada feature
// exporta o seu item; é um hook porque alguns mudam com o estado (ex.: lâmpada acesa).
import type { DeckItem } from './deck'
import { gestureItem } from './features/gesture/deck-item'
import { useLampItem } from './features/lamp/deck-item'
import { screensaverItem } from './features/screensaver/deck-item'

export function useDeckItems(): DeckItem[] {
  const lampItem = useLampItem()

  // Configurações (gesture control) fica sempre por último.
  return [screensaverItem, lampItem, gestureItem]
}
