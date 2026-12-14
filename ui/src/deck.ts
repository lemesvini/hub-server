// Tipos do deck, no formato do DeckItem do hub (src/components/action-deck.tsx).
// Escrito pro hub-server.
import type { ComponentType, ReactNode } from 'react'

/** O que um item pode pedir pro App ao ser selecionado. */
export interface DeckActions {
  startScreensaver: () => void
}

/** Borda do touchpad onde fica um botão. */
export type PadSlot = 'up' | 'down'

/** Botão no touchpad: pinçar e soltar com o cursor em cima dele aperta. */
export interface PadButton {
  position: PadSlot
  title: string
  onPress: () => void
}

/** Altura (fração do touchpad) da faixa de cada botão, em cima e embaixo. */
export const PAD_ZONE = 0.24

export function padSlotAt(cursor: [number, number] | null | undefined): PadSlot | null {
  if (!cursor) return null
  if (cursor[1] < PAD_ZONE) return 'up'
  if (cursor[1] > 1 - PAD_ZONE) return 'down'
  return null
}

/** Item do deck: título em cima à esquerda, imagem no meio. */
export interface DeckItem {
  key: string
  title?: string
  /** Fundo do quadrado do ícone. */
  color?: string
  icon?: ReactNode
  /** Imagem (png/gif de ui/src/assets) no lugar do quadrado com ícone. */
  image?: string
  /** Classe extra da imagem (ex.: apagada quando a lâmpada está desligada). */
  imageClass?: string
  /** Conteúdo próprio no lugar da imagem (ex.: DVD batendo no deck). */
  content?: ReactNode
  /** Tela que abre ao selecionar (recebe `onBack` pra voltar ao deck). */
  screen?: ComponentType<{ onBack: () => void }>
  /** Ação ao selecionar, sem sair do deck (ou chamando o App pelas `actions`). */
  onPress?: (actions: DeckActions) => void
  /** Botões no touchpad (um por borda). Fora deles, a seleção chama `screen`/`onPress`. */
  buttons?: PadButton[]
  /** Com a tela deste item aberta, o screensaver não entra enquanto isso der true (ex.: música tocando). */
  keepAwake?: () => boolean
  /** Ao selecionar, o conteúdo sobe até sumir antes de abrir (como o liftOnPress do hub). */
  liftOnPress?: boolean
}
