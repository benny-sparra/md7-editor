/**
 * The card backup (docs/v1-spec.md §4.3): a zip of `load_info.json`, the other set files given and
 * every WAV those manifests reference, as the card spells their paths. `useCard` takes one before the first write of a
 * session; the Card screen offers one on demand.
 */
import type { Zippable } from 'fflate'

import type { CardEntry, CardStore } from './card-store'
import { MANIFEST_PATH, type LoadInfo } from './types'

export async function buildBackupZip(
  store: CardStore,
  entries: readonly CardEntry[],
  info: LoadInfo,
  sets: { infos: readonly LoadInfo[]; paths: readonly string[] } = { infos: [], paths: [] },
  /** `samples: false` keeps only the manifests and set files, for a card that is slow to read. */
  { samples = true }: { samples?: boolean } = {},
): Promise<Uint8Array> {
  const onCard = new Map<string, string>()
  for (const entry of entries) {
    if (entry.kind === 'file') onCard.set(entry.path.toLowerCase(), entry.path)
  }
  const paths = new Set<string>()
  const own = onCard.get(MANIFEST_PATH)
  if (own) paths.add(own)
  const slots = samples ? [info, ...sets.infos].flatMap((manifest) => manifest.slots) : []
  for (const file of [...sets.paths, ...slots.map((record) => record.file)]) {
    const path = onCard.get(file.toLowerCase())
    if (path) paths.add(path)
  }
  const files: Zippable = {}
  for (const path of paths) {
    // WAVs barely compress; storing them keeps the zip quick to build.
    files[path] = [await store.read(path), { level: /\.wav$/i.test(path) ? 0 : 6 }]
  }
  // Loaded on first backup, so the zip code stays out of the main chunk.
  const { zipSync } = await import('fflate')
  return zipSync(files)
}

/** `MD7-backup-2026-12-02-1405.zip` style names, in local time. */
export function backupFileName(label: string, now = new Date()): string {
  const pad = (value: number) => String(value).padStart(2, '0')
  const stamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}`
  const safe = label.replace(/[^A-Za-z0-9_-]+/g, '_') || 'card'
  return `${safe}-backup-${stamp}.zip`
}
