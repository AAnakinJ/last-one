import { authReturnUrl, openAuth } from '../platform'

const API = (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/$/, '') ?? ''
/** Sans serveur configuré à la compilation, l'appli fonctionne sans compte. */
export const ACCOUNTS = API !== ''

const CODES = ['badEmail', 'weakPassword', 'badLogin', 'badCode', 'tooMany', 'signedOut', 'quota', 'gone', 'offline', 'server'] as const
export type ApiCode = (typeof CODES)[number]
export class ApiError extends Error {
  constructor(readonly code: ApiCode) { super(code) }
}

export interface Session {
  token: string
  user: { id: string; email: string }
}

export async function api<T>(method: 'GET' | 'POST' | 'DELETE', path: string, body?: unknown, token?: string): Promise<T> {
  let res: Response
  try {
    res = await fetch(API + path, {
      method,
      headers: { ...(body !== undefined && { 'Content-Type': 'application/json' }), ...(token && { Authorization: `Bearer ${token}` }) },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout?.(20_000),
    })
  } catch {
    throw new ApiError('offline')
  }
  const data = await res.json().catch(() => null)
  if (res.ok && data) return data as T
  throw new ApiError(CODES.find(c => c === data?.error) ?? 'server')
}

const VERIFIER = 'last-one-verifier'
const b64 = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')

export async function startGoogle() {
  const verifier = b64(crypto.getRandomValues(new Uint8Array(32)))
  localStorage.setItem(VERIFIER, verifier)
  const challenge = b64(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))))
  await openAuth(`${API}/api/google/start?${new URLSearchParams({ return: authReturnUrl(), challenge })}`)
}
export async function finishGoogle(ticket: string): Promise<Session> {
  const verifier = localStorage.getItem(VERIFIER)
  if (!verifier) throw new ApiError('badCode')
  const session = await api<Session>('POST', '/api/google/exchange', { ticket, verifier })
  localStorage.removeItem(VERIFIER)
  return session
}
