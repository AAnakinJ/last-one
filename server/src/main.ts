import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { createApp } from './app.ts'
import { readConfig } from './config.ts'
import { openDb } from './db.ts'
import { googleExchange } from './google.ts'
import { smtpMailer } from './mail.ts'

const config = readConfig(process.env)
mkdirSync(dirname(config.dbPath), { recursive: true })
const db = openDb(config.dbPath)
const server = createApp({
  config: { ...config, googleId: config.google?.id ?? null },
  db,
  mail: config.smtp && smtpMailer(config.smtp.url, config.smtp.from),
  google: config.google && googleExchange(config.google.id, config.google.secret),
})
server.listen(config.port, () => console.log(`Last One écoute sur ${config.port}, e-mail ${config.smtp ? 'actif' : 'inactif'}, Google ${config.google ? 'actif' : 'inactif'}`))
for (const sig of ['SIGTERM', 'SIGINT'] as const) process.on(sig, () => { server.close(() => { db.close(); process.exit(0) }); server.closeIdleConnections() })
