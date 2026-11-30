export const CHAT_PROFILE_COLORS = Object.freeze({
  blue: { avatar: '#1d4ed8', light: '#1d4ed8', dark: '#93c5fd' },
  green: { avatar: '#047857', light: '#047857', dark: '#6ee7b7' },
  violet: { avatar: '#6d28d9', light: '#6d28d9', dark: '#c4b5fd' },
  rose: { avatar: '#be123c', light: '#be123c', dark: '#fda4af' },
  cyan: { avatar: '#0e7490', light: '#0e7490', dark: '#67e8f9' },
  amber: { avatar: '#b45309', light: '#b45309', dark: '#fcd34d' },
  indigo: { avatar: '#4338ca', light: '#4338ca', dark: '#a5b4fc' },
  slate: { avatar: '#334155', light: '#334155', dark: '#cbd5e1' },
  teal: { avatar: '#0f766e', light: '#0f766e', dark: '#5eead4' },
  magenta: { avatar: '#a21caf', light: '#a21caf', dark: '#f0abfc' },
  orange: { avatar: '#c2410c', light: '#c2410c', dark: '#fdba74' },
  forest: { avatar: '#166534', light: '#166534', dark: '#86efac' },
})

export function isChatProfileColorToken(value) {
  return Object.hasOwn(CHAT_PROFILE_COLORS, value)
}

export function getChatAvatar(colorToken = 'slate') {
  const color = CHAT_PROFILE_COLORS[colorToken] || CHAT_PROFILE_COLORS.slate
  return { backgroundColor: color.avatar }
}

export function getChatMentionColor(colorToken, theme) {
  const color = CHAT_PROFILE_COLORS[colorToken] || CHAT_PROFILE_COLORS.slate
  return theme === 'light' ? color.light : color.dark
}
