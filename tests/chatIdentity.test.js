import test from 'node:test'
import assert from 'node:assert/strict'
import { ensureChatIdentity, isValidChatNickname } from '../src/lib/chatIdentity.js'

function fakeClient({ session = null, profile = { handle: 'RailFox42', display_name: 'RailFox42', color_token: 'blue' } } = {}) {
  const calls = []
  let currentSession = session
  const client = {
    calls,
    auth: {
      async getSession() {
        calls.push('getSession')
        return { data: { session: currentSession }, error: null }
      },
      async signInAnonymously() {
        calls.push('signInAnonymously')
        currentSession = { user: { id: 'guest-user' } }
        return { data: { session: currentSession }, error: null }
      },
    },
    async rpc(name, args) {
      calls.push({ name, args })
      return { data: [profile], error: null }
    },
  }
  return client
}

test('anonymous identity restores a persisted session rather than signing in again', async () => {
  const client = fakeClient({ session: { user: { id: 'persisted-user' } } })
  const identity = await ensureChatIdentity(client)

  assert.equal(identity.user.id, 'persisted-user')
  assert.equal(identity.profile.handle, 'RailFox42')
  assert.deepEqual(client.calls, ['getSession', { name: 'get_my_chat_profile', args: undefined }])
})

test('a guest session is reused on subsequent opens', async () => {
  const client = fakeClient()
  const first = await ensureChatIdentity(client)
  const reopened = await ensureChatIdentity(client)

  assert.equal(first.user.id, reopened.user.id)
  assert.equal(client.calls.filter((call) => call === 'signInAnonymously').length, 1)
})

test('concurrent identity requests create only one anonymous session', async () => {
  const client = fakeClient()
  const [first, second] = await Promise.all([
    ensureChatIdentity(client),
    ensureChatIdentity(client),
  ])

  assert.equal(first.user.id, second.user.id)
  assert.equal(client.calls.filter((call) => call === 'signInAnonymously').length, 1)
})

test('missing Supabase CAPTCHA token explains the required public site-key configuration', async () => {
  const client = fakeClient()
  client.auth.signInAnonymously = async () => ({
    data: { session: null },
    error: new Error('captcha protection: request disallowed (no captcha_token found)'),
  })

  await assert.rejects(
    ensureChatIdentity(client),
    /VITE_TURNSTILE_SITE_KEY.*Site Key.*not its Secret Key/
  )
})

test('nicknames are short ASCII identifiers and match the profile display name', async () => {
  for (const value of ['RailFox42', 'Platform7', 'A1', 'X'.repeat(16)]) {
    assert.equal(isValidChatNickname(value), true)
  }
  for (const value of ['', 'A', 'X'.repeat(17), 'Rail Fox', 'RäilFox', 'Rail-Fox', null]) {
    assert.equal(isValidChatNickname(value), false)
  }
  await assert.rejects(
    ensureChatIdentity(fakeClient({ profile: { handle: 'RailFox42', display_name: 'OtherName', color_token: 'blue' } })),
    /Chatter profile could not be loaded/
  )
  await assert.rejects(
    ensureChatIdentity(fakeClient({ profile: { handle: 'RailFox42', display_name: 'RailFox42', color_token: 'unapproved' } })),
    /Chatter profile could not be loaded/
  )
})
