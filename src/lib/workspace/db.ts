/**
 * The workspace's IndexedDB schema (docs/plan/README.md §3). Metadata only: WAV bytes live in OPFS
 * (`opfs-blobs.ts`). The schema grows through `MIGRATIONS`, one entry per version, so a database
 * from any earlier version is brought up to date step by step.
 */
import {
  openDB,
  type DBSchema,
  type IDBPDatabase,
  type IDBPTransaction,
  type StoreNames,
} from 'idb'
import type { SetRecord, SetVersion } from '@/lib/sets/types'
import { normaliseTags, tagKey } from './samples-shared'
import type { LibrarySample, PatchMeta } from './types'

export const DB_NAME = 'md7-editor'

/**
 * A `LibrarySample` as stored, with the OPFS file names for its bytes and its tags without case
 * (`tagKey`), which the `tagKey` index finds samples by.
 */
export interface SampleRecord extends LibrarySample {
  files: { original: string; md7: string }
  tagKeys: string[]
}

/** The `tagKeys` a record stores for `tags`. */
export const tagKeysOf = (tags: readonly string[]) => tags.map(tagKey)

interface SnapshotRecord {
  cardLabel: string
  /** SHA-256 of `manifestText`, hex. With `cardLabel`, the key. */
  manifestHash: string
  takenAt: number
  manifestText: string
}

/** A `SetRecord` as stored, with the distinct Library sample ids it uses for `bySample`. */
export interface SetRow extends SetRecord {
  sampleIds: string[]
}

interface WorkspaceSchema extends DBSchema {
  samples: {
    key: string
    value: SampleRecord
    /** `tag` is the v1 index on `tags` as spelled; v5 replaced it with `tagKey`. */
    indexes: { name: string; tag: string; tagKey: string; role: string }
  }
  cardSnapshots: {
    key: [string, string]
    value: SnapshotRecord
    indexes: { byCard: [string, number] }
  }
  patchMeta: {
    key: number
    value: PatchMeta
  }
  sampleFavourites: {
    /** The card path, lower-cased. */
    key: string
    value: { file: string }
  }
  sets: {
    key: string
    value: SetRow
    indexes: { bySample: string; byUpdated: number }
  }
  setVersions: {
    /** `[setId, savedAt]`, so one Set's versions sort oldest first. */
    key: [string, number]
    value: SetVersion
    indexes: { bySet: string }
  }
}

export type WorkspaceDb = IDBPDatabase<WorkspaceSchema>

type UpgradeTransaction = IDBPTransaction<
  WorkspaceSchema,
  StoreNames<WorkspaceSchema>[],
  'versionchange'
>

/** Upgrades the database from version `index` to `index + 1`. */
export type Migration = (db: WorkspaceDb, transaction: UpgradeTransaction) => void

export const MIGRATIONS: readonly Migration[] = [
  // v1: the first schema.
  (db) => {
    const samples = db.createObjectStore('samples', { keyPath: 'id' })
    samples.createIndex('name', 'name')
    samples.createIndex('tag', 'tags', { multiEntry: true })
    const snapshots = db.createObjectStore('cardSnapshots', {
      keyPath: ['cardLabel', 'manifestHash'],
    })
    snapshots.createIndex('byCard', ['cardLabel', 'takenAt'])
    db.createObjectStore('patchMeta', { keyPath: 'index' })
  },
  // v2: favourite card files on the Samples screen.
  (db) => {
    db.createObjectStore('sampleFavourites', { keyPath: 'file' })
  },
  // v3: Sets (docs/plan/sets-build.md) and their saved versions. Samples keep no `md7.sha256`
  // here: an upgrade can't read OPFS, so sync fills it in later.
  (db) => {
    const sets = db.createObjectStore('sets', { keyPath: 'id' })
    sets.createIndex('bySample', 'sampleIds', { multiEntry: true })
    sets.createIndex('byUpdated', 'updatedAt')
    const versions = db.createObjectStore('setVersions', { keyPath: ['setId', 'savedAt'] })
    versions.createIndex('bySet', 'setId')
  },
  // v4: patch notes become tags, split at commas, as "note" read like a musical one. A patch left
  // with neither a favourite nor a tag is forgotten, as `IdbPatchMetaStore.set` does.
  (_db, transaction) => {
    const store = transaction.objectStore('patchMeta')
    void store.openCursor().then(async function step(cursor): Promise<void> {
      if (!cursor) return
      const { index, favourite, note = '' } = cursor.value as PatchMeta & { note?: string }
      const tags = normaliseTags(note.split(','))
      if (!favourite && tags.length === 0) await cursor.delete()
      else await cursor.update({ index, favourite, tags })
      return step(await cursor.continue())
    })
  },
  // v5: tags compare without case (docs/plan/tagging.md §4). Each sample drops tags that repeat
  // another in a different case, keeping the first spelling, and stores its tags without case for
  // the `tagKey` index, which replaces `tag`.
  (_db, transaction) => {
    const samples = transaction.objectStore('samples')
    samples.deleteIndex('tag')
    samples.createIndex('tagKey', 'tagKeys', { multiEntry: true })
    void samples.openCursor().then(async function step(cursor): Promise<void> {
      if (!cursor) return
      const tags = normaliseTags(cursor.value.tags)
      await cursor.update({ ...cursor.value, tags, tagKeys: tagKeysOf(tags) })
      return step(await cursor.continue())
    })
  },
  // v6: added favourite DX7 library voices, which v10 takes away.
  () => {},
  // v7: sample roles (docs/plan/tagging.md §5). No sample has one yet, so nothing to rewrite; a
  // sample without a role stays out of the index.
  (_db, transaction) => {
    transaction.objectStore('samples').createIndex('role', 'role')
  },
  // v8: commas separate tags everywhere (`normaliseTags`), so a tag saved with one in it, such as
  // `drums, 808` from the bulk field, becomes the tags it meant, on samples and on patches. A
  // patch left with neither a favourite nor a tag is forgotten, as `IdbPatchMetaStore.set` does.
  (_db, transaction) => {
    const samples = transaction.objectStore('samples')
    void samples.openCursor().then(async function step(cursor): Promise<void> {
      if (!cursor) return
      if (cursor.value.tags.some((tag) => tag.includes(','))) {
        const tags = normaliseTags(cursor.value.tags)
        await cursor.update({ ...cursor.value, tags, tagKeys: tagKeysOf(tags) })
      }
      return step(await cursor.continue())
    })
    const patches = transaction.objectStore('patchMeta')
    void patches.openCursor().then(async function step(cursor): Promise<void> {
      if (!cursor) return
      // A record from before v4 may still hold a note, not tags: v4 turns it into tags in this
      // same upgrade, splitting at commas already.
      const {
        index,
        favourite,
        tags = [],
      } = cursor.value as Omit<PatchMeta, 'tags'> & {
        tags?: string[]
      }
      if (tags.some((tag) => tag.includes(','))) {
        const tidy = normaliseTags(tags)
        if (!favourite && tidy.length === 0) await cursor.delete()
        else await cursor.update({ index, favourite, tags: tidy })
      }
      return step(await cursor.continue())
    })
  },
  // v9: added My patches, the voices copied from the DX7 libraries, which v10 takes away.
  () => {},
  // v10: the DX7 libraries and My patches are gone, with anything kept in them. A database that
  // skipped v6 and v9 above never had their stores.
  (db) => {
    const names = db.objectStoreNames as DOMStringList
    for (const name of ['libraryFavourites', 'myPatches']) {
      if (names.contains(name)) (db as unknown as IDBPDatabase).deleteObjectStore(name)
    }
  },
]

let outdated = false
const outdatedListeners = new Set<() => void>()

/**
 * Whether a newer version of the editor, in another tab, has upgraded the database since this page
 * opened it. This page can then no longer read or save anything there until it is reloaded.
 */
export const databaseOutdated = {
  get: () => outdated,
  subscribe: (listener: () => void) => {
    outdatedListeners.add(listener)
    return () => void outdatedListeners.delete(listener)
  },
}

/**
 * Opens (creating or upgrading) the workspace database. `migrations` and `name` are for tests;
 * the version is always the number of migrations. `onClose` is told when the connection closes
 * under its owner.
 */
export function openWorkspaceDb(
  options: { name?: string; migrations?: readonly Migration[]; onClose?: () => void } = {},
): Promise<WorkspaceDb> {
  const migrations = options.migrations ?? MIGRATIONS
  return openDB<WorkspaceSchema>(options.name ?? DB_NAME, migrations.length, {
    upgrade(db, oldVersion, _newVersion, transaction) {
      for (let version = oldVersion; version < migrations.length; version++) {
        migrations[version](db, transaction)
      }
    },
    // Another tab wants a newer schema: let it, rather than block it until this tab closes.
    blocking(_currentVersion, blockedVersion, event) {
      ;(event.target as IDBDatabase).close()
      options.onClose?.()
      // No version means the database is being deleted, and will be made afresh.
      if (blockedVersion === null) return
      outdated = true
      outdatedListeners.forEach((listener) => listener())
    },
    // The browser closed it, as when the user clears the site's data.
    terminated() {
      options.onClose?.()
    },
  })
}

/**
 * How a store reaches the database: opened on first use and kept until it fails or closes, so the
 * next call opens it again. `db` stands in for it in tests, as it is.
 */
export function workspaceDb(db?: Promise<WorkspaceDb>): () => Promise<WorkspaceDb> {
  if (db) return () => db
  let opened: Promise<WorkspaceDb> | undefined
  const open = () => {
    const forget = () => {
      if (opened === opening) opened = undefined
    }
    const opening: Promise<WorkspaceDb> = openWorkspaceDb({ onClose: forget })
    void opening.catch(forget)
    return opening
  }
  return () => (opened ??= open())
}
