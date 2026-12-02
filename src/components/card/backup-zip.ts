/**
 * The on-demand card backup (docs/v1-spec.md §4.3): a zip of `load_info.json` plus every WAV the
 * manifest references, as the card spells their paths.
 */
import { zipSync, type Zippable } from 'fflate'

import type { CardEntry, CardStore } from '@/lib/card/card-store'
import { MANIFEST_PATH, type LoadInfo } from '@/lib/card/types'

export async function buildBackupZip(
  store: CardStore,
  entries: readonly CardEntry[],
  info: LoadInfo,
): Promise<Uint8Array> {
  const onCard = new Map<string, string>()
  for (const entry of entries) {
    if (entry.kind === 'file') onCard.set(entry.path.toLowerCase(), entry.path)
  }
  const paths = new Set<string>()
  if (onCard.has(MANIFEST_PATH)) paths.add(MANIFEST_PATH)
  for (const record of info.slots) {
    const path = onCard.get(record.file.toLowerCase())
    if (path) paths.add(path)
  }
  const files: Zippable = {}
  for (const path of paths) {
    // WAVs barely compress; storing them keeps the zip quick to build.
    files[path] = [await store.read(path), { level: path === MANIFEST_PATH ? 6 : 0 }]
  }
  return zipSync(files)
}

/** Offers `bytes` to the user as a download. */
export function downloadBytes(bytes: Uint8Array, fileName: string, type: string) {
  const url = URL.createObjectURL(new Blob([bytes.slice().buffer], { type }))
  const link = document.createElement('a')
  link.href = url
  link.download = fileName
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 0)
}

/** `md7-card-2026-12-02-1405.zip` style names, in local time. */
export function backupFileName(label: string, now = new Date()): string {
  const pad = (value: number) => String(value).padStart(2, '0')
  const stamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}`
  const safe = label.replace(/[^A-Za-z0-9_-]+/g, '_') || 'card'
  return `${safe}-backup-${stamp}.zip`
}
