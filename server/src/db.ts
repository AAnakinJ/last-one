import { DatabaseSync } from 'node:sqlite'

export function openDb(path: string) {
  const db = new DatabaseSync(path)
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL UNIQUE,
      password TEXT,
      google_sub TEXT UNIQUE,
      rev INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL
    ) STRICT;
    -- Inscription ou changement de mot de passe en attente du code reçu par e-mail.
    CREATE TABLE IF NOT EXISTS codes (
      email TEXT NOT NULL,
      purpose TEXT NOT NULL,
      code TEXT NOT NULL,
      password TEXT,
      tries INTEGER NOT NULL DEFAULT 0,
      expires_at INTEGER NOT NULL,
      PRIMARY KEY (email, purpose)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at INTEGER NOT NULL
    ) STRICT;
    CREATE INDEX IF NOT EXISTS sessions_user ON sessions(user_id);
    -- Allers-retours Google : state en cours, puis ticket à usage unique.
    CREATE TABLE IF NOT EXISTS oauth (
      id TEXT PRIMARY KEY,
      challenge TEXT NOT NULL,
      return_url TEXT NOT NULL,
      user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
      expires_at INTEGER NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS docs (
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      key TEXT NOT NULL,
      at INTEGER NOT NULL,
      rev INTEGER NOT NULL,
      body TEXT,
      PRIMARY KEY (user_id, key)
    ) STRICT, WITHOUT ROWID;
    CREATE INDEX IF NOT EXISTS docs_rev ON docs(user_id, rev);
    -- Partie partagée par QR code : qui a le jeton lit et modifie la fiche du compte.
    CREATE TABLE IF NOT EXISTS shares (
      token TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      match_id TEXT NOT NULL,
      expires_at INTEGER NOT NULL,
      UNIQUE (user_id, match_id)
    ) STRICT;
  `)
  return db
}
export type Db = DatabaseSync
