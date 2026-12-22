import { openDB, type DBSchema, type IDBPDatabase } from 'idb'
import type { Match, Player, Settings } from '../core/types'
import type { BackupData } from './schema'

export interface Meta {
  /** Absent = base neuve ou effacée : l'appli propose alors une restauration. */
  initializedAt: number | null
  lastExportAt: number | null
}

interface Schema extends DBSchema {
  matches: { key: string; value: Match }
  players: { key: string; value: Player }
  meta: { key: string; value: unknown }
}

export interface Loaded extends BackupData {
  meta: Meta
}

export class Storage {
  private constructor(private db: IDBPDatabase<Schema>) {}

  static async open(name = 'last-one'): Promise<Storage> {
    const db = await openDB<Schema>(name, 1, {
      upgrade(d) {
        d.createObjectStore('matches', { keyPath: 'id' })
        d.createObjectStore('players', { keyPath: 'id' })
        d.createObjectStore('meta')
      },
    })
    return new Storage(db)
  }

  async load(): Promise<Loaded> {
    const [matches, players, settings, initializedAt, lastExportAt] = await Promise.all([
      this.db.getAll('matches'),
      this.db.getAll('players'),
      this.db.get('meta', 'settings'),
      this.db.get('meta', 'initializedAt'),
      this.db.get('meta', 'lastExportAt'),
    ])
    return {
      matches,
      players,
      settings: (settings as Settings | undefined) ?? { locale: 'fr' },
      meta: { initializedAt: (initializedAt as number) ?? null, lastExportAt: (lastExportAt as number) ?? null },
    }
  }

  async saveMatch(match: Match, newPlayers: Player[] = []) {
    const tx = this.db.transaction(['matches', 'players'], 'readwrite')
    await Promise.all([tx.objectStore('matches').put(match), ...newPlayers.map(p => tx.objectStore('players').put(p)), tx.done])
  }

  async deleteMatch(id: string) {
    await this.db.delete('matches', id)
  }

  async setMeta(key: 'settings' | 'initializedAt' | 'lastExportAt', value: unknown) {
    await this.db.put('meta', value, key)
  }

  /** Remplace tout en une transaction : en cas d'échec, les données d'avant restent intactes. */
  async replaceAll(data: BackupData, exportedAt: number, now: number) {
    const tx = this.db.transaction(['matches', 'players', 'meta'], 'readwrite')
    const matches = tx.objectStore('matches')
    const players = tx.objectStore('players')
    const meta = tx.objectStore('meta')
    await Promise.all([
      matches.clear(),
      players.clear(),
      ...data.matches.map(m => matches.put(m)),
      ...data.players.map(p => players.put(p)),
      meta.put(data.settings, 'settings'),
      meta.put(now, 'initializedAt'),
      meta.put(exportedAt, 'lastExportAt'),
      tx.done,
    ])
  }

  close() {
    this.db.close()
  }
}
