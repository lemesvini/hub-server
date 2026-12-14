// Item "Configurações": abre o Gesture Control (mãos na câmera e ajuste da pinça).
import type { DeckItem } from '../../deck'
import { colors } from '../../theme'
import GestureControl from './GestureControl'

function HandIcon() {
  return (
    <svg viewBox="0 0 64 64" aria-hidden="true">
      <path
        d="M22 34V14a4 4 0 0 1 8 0v16M30 28V10a4 4 0 0 1 8 0v18M38 28V14a4 4 0 0 1 8 0v20c0 12-7 20-17 20-7 0-11-4-15-11l-5-9a4 4 0 0 1 7-4l4 6"
        fill="none"
        stroke="currentColor"
        strokeWidth="3.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

export const gestureItem: DeckItem = {
  key: 'gesture',
  title: 'Configurações',
  description: 'gesture control: veja suas mãos e ajuste a pinça',
  color: colors.lavanda,
  icon: <HandIcon />,
  screen: GestureControl,
  liftOnPress: true,
}
