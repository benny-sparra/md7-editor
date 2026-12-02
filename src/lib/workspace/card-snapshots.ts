/**
 * The manifests seen on each card, for "what changed" and undo. Keyed by card label plus the
 * manifest's hash, so seeing the same manifest again only moves it to the front.
 */
import { openWorkspaceDb, type WorkspaceDb } from './db'
import { toWorkspaceError } from './errors'
import { sha256Hex } from './samples-shared'
import type { CardSnapshot, CardSnapshotStore } from './types'

const cardRange = (cardLabel: string) =>
  IDBKeyRange.bound([cardLabel, -Infinity], [cardLabel, Infinity])

export class IdbCardSnapshotStore implements CardSnapshotStore {
  readonly #db: () => Promise<WorkspaceDb>
  readonly #listeners = new Set<() => void>()

  /** `db` defaults to `openWorkspaceDb()`. */
  constructor(db?: Promise<WorkspaceDb>) {
    let opened = db
    this.#db = () => (opened ??= openWorkspaceDb())
  }

  /** The most recently taken snapshot of the card. */
  async latest(cardLabel: string): Promise<CardSnapshot | undefined> {
    try {
      const db = await this.#db()
      const cursor = await db
        .transaction('cardSnapshots')
        .store.index('byCard')
        .openCursor(cardRange(cardLabel), 'prev')
      return cursor ? toSnapshot(cursor.value) : undefined
    } catch (error) {
      throw toWorkspaceError(error)
    }
  }

  /** Every snapshot of the card, newest first. */
  async list(cardLabel: string): Promise<CardSnapshot[]> {
    try {
      const db = await this.#db()
      const records = await db.getAllFromIndex('cardSnapshots', 'byCard', cardRange(cardLabel))
      return records.toReversed().map(toSnapshot)
    } catch (error) {
      throw toWorkspaceError(error)
    }
  }

  async add(snapshot: CardSnapshot): Promise<void> {
    try {
      const manifestHash = await sha256Hex(snapshot.manifestText)
      await (await this.#db()).put('cardSnapshots', { ...toSnapshot(snapshot), manifestHash })
    } catch (error) {
      throw toWorkspaceError(error)
    }
    for (const listener of this.#listeners) listener()
  }

  subscribe(listener: () => void): () => void {
    // Wrapped, so the same function subscribed twice is called twice and unsubscribes once.
    const call = () => listener()
    this.#listeners.add(call)
    return () => this.#listeners.delete(call)
  }
}

const toSnapshot = ({ cardLabel, takenAt, manifestText }: CardSnapshot): CardSnapshot => ({
  cardLabel,
  takenAt,
  manifestText,
})
