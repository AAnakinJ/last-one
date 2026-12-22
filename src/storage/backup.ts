import { BACKUP_MIGRATIONS, backupSchema, checkMatch, ImportError, migrate, parseStrict, SCHEMA_VERSION, type BackupData } from './schema'

export function exportBackup(data: BackupData, now: number): string {
  return JSON.stringify({
    format: 'dice-score-backup',
    schemaVersion: SCHEMA_VERSION,
    appVersion: __APP_VERSION__,
    exportedAt: now,
    data: { players: data.players, matches: data.matches, settings: { locale: data.settings.locale } },
  })
}

/** Lit et contrôle une sauvegarde sans rien écrire. Lève ImportError au moindre défaut. */
export function parseBackup(text: string): BackupData & { exportedAt: number } {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    throw new ImportError('malformed')
  }
  const doc = parseStrict(backupSchema, migrate(raw, BACKUP_MIGRATIONS))
  const { players, settings } = doc.data
  const ids = new Set(players.map(p => p.id))
  if (ids.size !== players.length) throw new ImportError('incoherent', 'players')
  if (new Set(doc.data.matches.map(m => m.id)).size !== doc.data.matches.length) throw new ImportError('incoherent', 'matches')
  const matches = doc.data.matches.map(m => {
    if (m.seats.some(s => !ids.has(s.playerId))) throw new ImportError('incoherent', 'players')
    return checkMatch({ ...m, config: m.config ?? null })
  })
  return { players, matches, settings, exportedAt: doc.exportedAt }
}
