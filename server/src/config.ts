export interface Config {
  port: number
  dbPath: string
  /** URL publique du serveur, sans / final. */
  publicUrl: string
  /** Adresses où l'appli a le droit de renvoyer après une connexion Google. */
  returnUrls: string[]
  /** Origines autorisées par CORS. */
  origins: string[]
  trustProxy: boolean
  google: { id: string; secret: string } | null
  smtp: { url: string; from: string } | null
}

export function readConfig(env: NodeJS.ProcessEnv): Config {
  const need = (k: string) => {
    const v = env[k]?.trim()
    if (!v) throw new Error(`Variable manquante : ${k}`)
    return v
  }
  const list = (k: string) => need(k).split(',').map(s => s.trim()).filter(Boolean)
  const google = env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET ? { id: env.GOOGLE_CLIENT_ID, secret: env.GOOGLE_CLIENT_SECRET } : null
  const smtp = env.SMTP_URL && env.MAIL_FROM ? { url: env.SMTP_URL, from: env.MAIL_FROM } : null
  if (!google && !smtp) throw new Error('Configurer au moins SMTP_URL + MAIL_FROM ou GOOGLE_CLIENT_ID + GOOGLE_CLIENT_SECRET')
  return {
    port: Number(env.PORT ?? 8787),
    dbPath: env.DB_PATH ?? './data/last-one.db',
    publicUrl: need('PUBLIC_URL').replace(/\/$/, ''),
    returnUrls: list('RETURN_URLS'),
    origins: list('ORIGINS'),
    trustProxy: env.TRUST_PROXY === '1',
    google,
    smtp,
  }
}
