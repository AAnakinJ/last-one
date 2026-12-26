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
  private constructor(private name: string, private db: IDBPDatabase<Schema>) {}

  static async open(name = 'last-one'): Promise<Storage> {
    return new Storage(name, await Storage.connect(name))
  }

  private static connect(name: string) {
    return openDB<Schema>(name, 2, {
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
  }

  private last: Promise<unknown> = Promise.resolve()

  /**
   * iOS coupe parfois la base pendant la veille : on la rouvre et on recommence une fois.
   * Chaque écriture est une transaction, donc rejouable ; l'une après l'autre, pour qu'une ancienne ne passe jamais après une récente.
   */
  private retry(job: () => Promise<void>): Promise<void> {
    const run = this.last.then(async () => {
      try {
        await job()
      } catch (e) {
        if ((e as Error).name === 'QuotaExceededError') throw e
        const old = this.db
        this.db = await Storage.connect(this.name)
        try { old.close() } catch {}
        await job()
      }
    })
    this.last = run.catch(() => {})
    return run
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
    await this.retry(async () => {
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
    })
  }

  async setMeta(key: 'settings' | 'initializedAt' | 'lastExportAt' | 'account', value: unknown) {
    await this.retry(async () => {
      await this.db.put('meta', value, key)
    })
  }

  /** Remplace tout en une transaction : en cas d'échec, les données d'avant restent intactes. */
  async replaceAll(data: BackupData, exportedAt: number, now: number, records: SyncRecord[] = []) {
    await this.retry(async () => {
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
    })
  }

  /** Déconnexion : plus rien du compte ne reste sur l'appareil, sauf la langue. */
  async wipe() {
    await this.retry(async () => {
      const tx = this.db.transaction(['matches', 'players', 'meta', 'sync'], 'readwrite')
      const meta = tx.objectStore('meta')
      await Promise.all([
        tx.objectStore('matches').clear(), tx.objectStore('players').clear(), tx.objectStore('sync').clear(),
        meta.delete('account'), meta.delete('lastExportAt'), meta.delete('initializedAt'), tx.done,
      ])
    })
  }

  close() {
    this.db.close()
  }
}
