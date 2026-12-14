// Item "Screensaver": selecionar inicia o screensaver na hora.
import type { DeckItem } from '../../deck'
import { colors } from '../../theme'

function PlayIcon() {
  return (
    <svg viewBox="0 0 64 64" aria-hidden="true">
      <rect x="8" y="14" width="48" height="32" rx="5" fill="none" stroke="currentColor" strokeWidth="3.2" />
      <path d="M28 23v14l11-7z" fill="currentColor" />
      <path d="M22 54h20" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" />
    </svg>
  )
}

export const screensaverItem: DeckItem = {
  key: 'screensaver',
  title: 'Screensaver',
  description: 'tire a mão da câmera e mostre de novo pra voltar',
  color: colors.ceu,
  icon: <PlayIcon />,
  liftOnPress: true,
  onPress: (actions) => actions.startScreensaver(),
}
