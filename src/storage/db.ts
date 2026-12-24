import { openDB, type DBSchema, type IDBPDatabase } from 'idb'
import type { SyncRecord } from '../account/sync'
import type { Match, Player, Settings } from '../core/types'
import type { BackupData } from './schema'

export interface Account {
  id: string
  email: string
  token: string
  /** Dernière révision du serveur reçue ici. */
  rev: number
  /** Version de l'appli lors de la dernière lecture complète. */
  app: string
  /** Session refusée par le serveur : on continue à jouer, il faudra se reconnecter. */
  expired: boolean
}
export interface Meta {
  /** Absent = base neuve ou effacée : l'appli propose alors une restauration. */
  initializedAt: number | null
  lastExportAt: number | null
  account: Account | null
}

interface Schema extends DBSchema {
  matches: { key: string; value: Match }
  players: { key: string; value: Player }
  meta: { key: string; value: unknown }
  sync: { key: string; value: SyncRecord }
}

export interface Loaded extends BackupData {
  meta: Meta
  sync: SyncRecord[]
}

/** Écritures regroupées en une seule transaction. */
export interface Write {
  matches?: Match[]
  players?: Player[]
  removed?: string[]
  sync?: SyncRecord[]
  account?: Account
}

export class Storage {
  private constructor(private db: IDBPDatabase<Schema>) {}

  static async open(name = 'last-one'): Promise<Storage> {
    const db = await openDB<Schema>(name, 2, {
      upgrade(d, from) {
        if (from < 1) {
          d.createObjectStore('matches', { keyPath: 'id' })
          d.createObjectStore('players', { keyPath: 'id' })
          d.createObjectStore('meta')
        }
        if (from < 2) d.createObjectStore('sync', { keyPath: 'key' })
      },
      // Un autre onglet passe à une version plus récente : on lui laisse la place.
      blocking: (_c, _b, e) => { (e.target as IDBDatabase).close(); location.reload() },
    })
    return new Storage(db)
  }

  async load(): Promise<Loaded> {
    const get = <T>(key: string) => this.db.get('meta', key) as Promise<T | undefined>
    const [matches, players, sync, settings, initializedAt, lastExportAt, account] = await Promise.all([
      this.db.getAll('matches'), this.db.getAll('players'), this.db.getAll('sync'),
      get<Settings>('settings'), get<number>('initializedAt'), get<number>('lastExportAt'), get<Account>('account'),
    ])
    return {
      matches, players, sync,
      settings: settings ?? { locale: 'fr' },
      meta: { initializedAt: initializedAt ?? null, lastExportAt: lastExportAt ?? null, account: account ?? null },
    }
  }

  async write(w: Write) {
    const tx = this.db.transaction(['matches', 'players', 'sync', 'meta'], 'readwrite')
    const matches = tx.objectStore('matches'), players = tx.objectStore('players'), sync = tx.objectStore('sync')
    await Promise.all([
      ...(w.matches ?? []).map(m => matches.put(m)),
      ...(w.players ?? []).map(p => players.put(p)),
      ...(w.removed ?? []).map(k => (k.startsWith('match:') ? matches.delete(k.slice(6)) : players.delete(k.slice(7)))),
      ...(w.sync ?? []).map(r => sync.put(r)),
      ...(w.account ? [tx.objectStore('meta').put(w.account, 'account')] : []),
      tx.done,
    ])
  }

  async setMeta(key: 'settings' | 'initializedAt' | 'lastExportAt' | 'account', value: unknown) {
    await this.db.put('meta', value, key)
  }

  /** Remplace tout en une transaction : en cas d'échec, les données d'avant restent intactes. */
  async replaceAll(data: BackupData, exportedAt: number, now: number, records: SyncRecord[] = []) {
    const tx = this.db.transaction(['matches', 'players', 'meta', 'sync'], 'readwrite')
    const matches = tx.objectStore('matches'), players = tx.objectStore('players'), meta = tx.objectStore('meta'), sync = tx.objectStore('sync')
    await Promise.all([
      matches.clear(),
      players.clear(),
      ...data.matches.map(m => matches.put(m)),
      ...data.players.map(p => players.put(p)),
      ...records.map(r => sync.put(r)),
      meta.put(data.settings, 'settings'),
      meta.put(now, 'initializedAt'),
      meta.put(exportedAt, 'lastExportAt'),
      tx.done,
    ])
  }

  /** Déconnexion : plus rien du compte ne reste sur l'appareil, sauf la langue. */
  async wipe() {
    const tx = this.db.transaction(['matches', 'players', 'meta', 'sync'], 'readwrite')
    const meta = tx.objectStore('meta')
    await Promise.all([
      tx.objectStore('matches').clear(), tx.objectStore('players').clear(), tx.objectStore('sync').clear(),
      meta.delete('account'), meta.delete('lastExportAt'), meta.delete('initializedAt'), tx.done,
    ])
  }

  close() {
    this.db.close()
  }
}
