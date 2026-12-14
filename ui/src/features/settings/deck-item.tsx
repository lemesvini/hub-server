// Item "Configurações": brilho, screensaver e Gesture Control. Sempre o último do deck.
import type { DeckItem } from '../../deck'
import { colors } from '../../theme'
import SettingsScreen from './SettingsScreen'

function GearIcon() {
  return (
    <svg viewBox="0 0 64 64" aria-hidden="true">
      <circle cx="32" cy="32" r="8" fill="none" stroke="currentColor" strokeWidth="3.2" />
      <path
        d="M32 8v7M32 49v7M8 32h7M49 32h7M15 15l5 5M44 44l5 5M15 49l5-5M44 20l5-5"
        stroke="currentColor"
        strokeWidth="3.2"
        strokeLinecap="round"
      />
      <circle cx="32" cy="32" r="17" fill="none" stroke="currentColor" strokeWidth="3.2" />
    </svg>
  )
}

export const settingsItem: DeckItem = {
  key: 'settings',
  title: 'Configurações',
  description: 'brilho, screensaver e gesture control',
  color: colors.lavanda,
  icon: <GearIcon />,
  screen: SettingsScreen,
  liftOnPress: true,
}
