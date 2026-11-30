import test from 'node:test'
import assert from 'node:assert/strict'
import { CHAT_PROFILE_COLORS, getChatAvatar, getChatMentionColor } from '../src/lib/chatAvatar.js'

function contrastRatio(first, second) {
  const luminance = (hex) => {
    const channels = hex.slice(1).match(/.{2}/g).map((value) => parseInt(value, 16) / 255)
    const linear = channels.map((value) => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4)
    return linear[0] * 0.2126 + linear[1] * 0.7152 + linear[2] * 0.0722
  }
  const values = [luminance(first), luminance(second)].sort((a, b) => b - a)
  return (values[0] + 0.05) / (values[1] + 0.05)
}

test('profile avatars use stable palette colors without initials', () => {
  for (const [token, colors] of Object.entries(CHAT_PROFILE_COLORS)) {
    assert.deepEqual(getChatAvatar(token), { backgroundColor: colors.avatar })
    assert.ok(contrastRatio(colors.avatar, '#ffffff') >= 3, `${token} does not contrast with the silhouette`)
    assert.ok(contrastRatio(colors.light, '#ffffff') >= 4.5, `${token} light-theme mention is too faint`)
    assert.ok(contrastRatio(getChatMentionColor(token, 'dark'), '#1f1f23') >= 4.5, `${token} dark-theme mention is too faint`)
    assert.ok(contrastRatio(getChatMentionColor(token, 'artwork'), '#1f1f23') >= 4.5, `${token} artwork mention is too faint`)
  }
})

test('unknown profile color tokens fall back to a visible neutral avatar', () => {
  assert.deepEqual(getChatAvatar('unknown'), getChatAvatar('slate'))
})
