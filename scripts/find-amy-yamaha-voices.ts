/**
 * Lists the AMY voices that `AMY_YAMAHA_VOICES` in `gen-patch-library.ts` pins: the indices in
 * AMY's `default-dx7-patches.bin` (128–1023) of every voice that matches one in the DX7 bulk dumps
 * given, by the catalog's duplicate rule. It made the pin from the Yamaha DX7 ROM 1A–4B and
 * VRC 101–112 banks the FM1 Editor & Librarian bundles (`public/dx7-banks/factory/` and `vrc/`).
 * Those files aren't in this repository and must never be added; the generator doesn't read them.
 *
 *     node scripts/find-amy-yamaha-voices.ts <bank.syx>…
 */
import { readFile } from 'node:fs/promises'
import { downloadAmy, loadBuilder } from './gen-patch-library.ts'

/** Sorted indices as inclusive ranges, `[from, to]`. */
export function toRanges(indices: readonly number[]): [number, number][] {
  const ranges: [number, number][] = []
  for (const index of [...indices].sort((a, b) => a - b)) {
    const last = ranges.at(-1)
    if (last && index === last[1] + 1) last[1] = index
    else if (!last || index > last[1]) ranges.push([index, index])
  }
  return ranges
}

async function main(files: readonly string[]) {
  if (files.length === 0) throw new Error('give the DX7 bulk dumps to compare with')
  const { amyVoicesIn } = await loadBuilder()
  const banks = await Promise.all(files.map(async (file) => new Uint8Array(await readFile(file))))
  const indices = amyVoicesIn(await downloadAmy(), banks)
  console.log(`${indices.length} AMY voices match`)
  console.log(JSON.stringify(toRanges(indices)))
}

if (import.meta.main) await main(process.argv.slice(2))
