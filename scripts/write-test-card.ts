/**
 * Writes one of the fixture cards (`src/test/fixtures/cards.ts`) to a folder, usually the root of
 * an SD card, for the hardware pass (docs/plan/hardware-pass.md §3, S1).
 *
 * Run it with Node 24, which executes TypeScript directly:
 *
 *     node scripts/write-test-card.ts                          # list the cards
 *     node scripts/write-test-card.ts test-signals /Volumes/MD7TEST
 *
 * It refuses a folder that already holds anything other than the hidden files an operating system
 * puts on a fresh volume, so it can't overwrite a real card.
 */
import { mkdir, readdir, writeFile } from 'node:fs/promises'
import path from 'node:path'

import {
  brokenCard,
  emptyCard,
  firmwareExampleCard,
  oversizedManifestCard,
  testSignalCard,
  typicalCard,
  type CardFixture,
} from '../src/test/fixtures/cards.ts'

export const CARDS: Record<string, () => CardFixture> = {
  'test-signals': testSignalCard,
  broken: brokenCard,
  typical: typicalCard,
  'firmware-example': firmwareExampleCard,
  'oversized-manifest': oversizedManifestCard,
  empty: emptyCard,
}

/** What macOS and Windows put on a freshly formatted volume. Anything else means it's in use. */
const IGNORABLE = new Set(['System Volume Information'])

export function blockingEntries(names: readonly string[]): string[] {
  return names.filter((name) => !name.startsWith('.') && !IGNORABLE.has(name))
}

/** Writes `card` under `root`, creating folders as needed, in the card's file order. */
export async function writeCard(card: CardFixture, root: string): Promise<number> {
  const existing = await readdir(root).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return []
    throw error
  })
  const blocking = blockingEntries(existing)
  if (blocking.length > 0) {
    throw new Error(`${root} is not empty (${blocking.slice(0, 5).join(', ')}); use a blank card`)
  }
  for (const [file, data] of card.files) {
    const target = path.join(root, ...file.split('/'))
    await mkdir(path.dirname(target), { recursive: true })
    await writeFile(target, data)
  }
  return card.files.length
}

async function main(args: string[]) {
  const [name, root] = args
  if (!name || !root || !(name in CARDS)) {
    console.log('Usage: node scripts/write-test-card.ts <card> <folder>')
    console.log(`Cards: ${Object.keys(CARDS).join(', ')}`)
    process.exitCode = name ? 1 : 0
    return
  }
  try {
    const count = await writeCard(CARDS[name](), path.resolve(root))
    console.log(`Wrote ${count} files of the ${name} card to ${root}. Eject it before removing it.`)
  } catch (error) {
    console.error(error instanceof Error ? error.message : error)
    process.exitCode = 1
  }
}

// Only when run as a script, so the test can import the functions above.
if (import.meta.main) await main(process.argv.slice(2))
