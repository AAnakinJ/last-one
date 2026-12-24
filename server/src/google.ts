export interface GoogleUser { sub: string; email: string }
export type GoogleExchange = (code: string, redirectUri: string) => Promise<GoogleUser>

export const googleAuthUrl = (clientId: string, redirectUri: string, state: string) =>
  'https://accounts.google.com/o/oauth2/v2/auth?' +
  new URLSearchParams({ client_id: clientId, redirect_uri: redirectUri, response_type: 'code', scope: 'openid email', state, prompt: 'select_account' })

export function googleExchange(id: string, secret: string): GoogleExchange {
  return async (code, redirectUri) => {
    const res = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      body: new URLSearchParams({ code, client_id: id, client_secret: secret, redirect_uri: redirectUri, grant_type: 'authorization_code' }),
      signal: AbortSignal.timeout(10_000),
    })
    if (!res.ok) throw new Error(`google token ${res.status}`)
    const { id_token } = (await res.json()) as { id_token: string }
    // Jeton reçu directement de Google en TLS : sa signature n'a pas à être revérifiée (OIDC Core 3.1.3.7).
    const c = JSON.parse(Buffer.from(id_token.split('.')[1]!, 'base64url').toString())
    if (c.aud !== id || !['https://accounts.google.com', 'accounts.google.com'].includes(c.iss) || c.exp * 1000 < Date.now()) throw new Error('google claims')
    if (typeof c.sub !== 'string' || typeof c.email !== 'string' || c.email_verified !== true) throw new Error('google email')
    return { sub: c.sub, email: c.email }
  }
}
