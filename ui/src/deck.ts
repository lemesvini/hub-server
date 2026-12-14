// Tipos do deck, no formato do DeckItem do hub (src/components/action-deck.tsx).
// Escrito pro hub-server.
import type { ComponentType, ReactNode } from 'react'

/** O que um item pode pedir pro App ao ser selecionado. */
export interface DeckActions {
  startScreensaver: () => void
}

/** Item do deck: título em cima, ícone no meio, descrição embaixo. */
export interface DeckItem {
  key: string
  title: string
  description: ReactNode
  /** Fundo do quadrado do ícone. */
  color: string
  icon: ReactNode
  /** Tela que abre ao selecionar (recebe `onBack` pra voltar ao deck). */
  screen?: ComponentType<{ onBack: () => void }>
  /** Ação ao selecionar, sem sair do deck (ou chamando o App pelas `actions`). */
  onPress?: (actions: DeckActions) => void
  /** Ao selecionar, o conteúdo sobe até sumir antes de abrir (como o liftOnPress do hub). */
  liftOnPress?: boolean
}
