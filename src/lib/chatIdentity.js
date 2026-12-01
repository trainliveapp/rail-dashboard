import { isChatProfileColorToken } from './chatAvatar.js'

let visitorId
const identityRequests = new WeakMap()
const sessionRequests = new WeakMap()

export const CHAT_TURNSTILE_SITE_KEY = import.meta.env?.VITE_TURNSTILE_SITE_KEY || ''

export function isValidChatNickname(value) {
  return typeof value === 'string' && /^[A-Za-z][A-Za-z0-9]{1,15}$/.test(value)
}

export async function ensureSupabaseSession(client, captchaToken = '') {
  let requests = sessionRequests.get(client)
  const pendingRequest = requests?.get(captchaToken)
  if (pendingRequest) return pendingRequest

  const request = (async () => {
    const { data: sessionData, error: sessionError } = await client.auth.getSession()
    if (sessionError) throw sessionError

    let session = sessionData?.session
    if (!session) {
      if (CHAT_TURNSTILE_SITE_KEY && !captchaToken) {
        throw Object.assign(new Error('Complete the CAPTCHA to create your guest session.'), {
          code: 'CAPTCHA_REQUIRED',
        })
      }
      const { data, error } = await client.auth.signInAnonymously(
        captchaToken ? { options: { captchaToken } } : undefined
      )
      if (error) {
        if (error.message?.toLowerCase().includes('no captcha_token found')) {
          const captchaError = new Error(
            'Supabase CAPTCHA is enabled, but this app has no public Turnstile site key. Set VITE_TURNSTILE_SITE_KEY to the Site Key for the widget configured in Supabase (not its Secret Key), then restart Vite.'
          )
          captchaError.code = CHAT_TURNSTILE_SITE_KEY ? 'CAPTCHA_REQUIRED' : 'CAPTCHA_SITE_KEY_MISSING'
          throw captchaError
        }
        throw error
      }
      session = data?.session
    }
    if (!session?.user) throw new Error('Could not establish a Supabase session.')
    return { session, user: session.user }
  })()

  if (!requests) {
    requests = new Map()
    sessionRequests.set(client, requests)
  }
  requests.set(captchaToken, request)
  try {
    return await request
  } finally {
    if (requests.get(captchaToken) === request) requests.delete(captchaToken)
    if (requests.size === 0) sessionRequests.delete(client)
  }
}

export async function ensureChatIdentity(client, captchaToken = '') {
  let requests = identityRequests.get(client)
  const pendingRequest = requests?.get(captchaToken)
  if (pendingRequest) return pendingRequest

  const request = (async () => {
    const { user } = await ensureSupabaseSession(client, captchaToken)

    const { data, error } = await client.rpc('get_my_chat_profile')
    if (error) throw error
    const profile = Array.isArray(data) ? data[0] : data
    if (
      !profile?.handle ||
      profile.display_name !== profile.handle ||
      !isValidChatNickname(profile.handle) ||
      !isChatProfileColorToken(profile.color_token)
    ) {
      throw new Error('Your Chatter profile could not be loaded.')
    }
    return { user, profile }
  })()

  if (!requests) {
    requests = new Map()
    identityRequests.set(client, requests)
  }
  requests.set(captchaToken, request)
  try {
    return await request
  } finally {
    if (requests.get(captchaToken) === request) requests.delete(captchaToken)
    if (requests.size === 0) identityRequests.delete(client)
  }
}

// Keep guest reactions associated with this browser without creating an account.
export function getChatVisitorId() {
  if (visitorId) return visitorId
  try {
    visitorId = window.localStorage.getItem('rail-dashboard-chat-visitor-id')
    if (!visitorId) {
      visitorId = crypto.randomUUID()
      window.localStorage.setItem('rail-dashboard-chat-visitor-id', visitorId)
    }
  } catch {
    visitorId = crypto.randomUUID()
  }
  return visitorId
}
