/**
 * Generates the sound library (docs/plan/sound-library.md §3–§4): the bank files under
 * `public/patch-library/<group>/` and their catalog, `src/lib/patches/library/catalog.ts`.
 *
 * - AMY (MIT): `amy/default-dx7-patches.bin` voices 128–1023, at the commit
 *   `gen-patch-sources.ts` pins, packed into 28 bulk dumps "AMY 01" to "AMY 28" in the file's order.
 *   Voices 0–127 are the MD-7's factory patches, so they stay out.
 * - fm1-factory-presets and aquanode-soundscapes (CC0 1.0): their bank files, copied byte for byte.
 *
 * Every download is checked against the SHA-256 pinned below, and the script stops on a mismatch.
 * The catalog lists each distinct voice once (same 155 parameter bytes), the CC0 banks first, so
 * an AMY voice that repeats one of theirs is left out. Nothing comes from the MD-7 firmware.
 *
 * Run it with Node 24, which executes TypeScript directly:
 *
 *     node scripts/gen-patch-library.ts
 */
import { createHash } from 'node:crypto'
import { mkdir, rm, writeFile } from 'node:fs/promises'
import { registerHooks } from 'node:module'
import path from 'node:path'

const ROOT = path.resolve(import.meta.dirname, '..')
export const BANK_DIR = path.join(ROOT, 'public/patch-library')
const CATALOG = path.join(ROOT, 'src/lib/patches/library/catalog.ts')

/** The AMY commit `gen-patch-sources.ts` pins. */
const AMY_COMMIT = '9d437db3c374f7f890c72b3182965f7908e77f56'
const AMY_SHA256 = '6f631cd7ff70bd9f6c164f8dcce56c054b5064d1843430969491fb92dc94d714'
const AMY_BANKS = 28

type Licence = 'MIT' | 'CC0-1.0'

interface Group {
  readonly id: string
  readonly name: string
  readonly sourceUrl: string
  readonly licence: Licence
}

/** A bank file copied unchanged from a pinned commit of `repo`. */
interface CopiedBank {
  readonly id: string
  readonly name: string
  readonly path: string
  readonly sha256: string
}

interface CopiedGroup {
  readonly group: Group
  readonly repo: string
  readonly commit: string
  readonly banks: readonly CopiedBank[]
}

const AMY: Group = {
  id: 'amy',
  name: 'AMY',
  sourceUrl: 'https://github.com/shorepine/amy',
  licence: 'MIT',
}

/** In catalog order, which is also the order duplicates are resolved in. */
export const COPIED: readonly CopiedGroup[] = [
  {
    group: {
      id: 'fm1',
      name: 'FM-1 factory presets',
      sourceUrl: 'https://github.com/KingParamount/fm1-factory-presets',
      licence: 'CC0-1.0',
    },
    repo: 'KingParamount/fm1-factory-presets',
    commit: '04b34cabd69745cf3a549af588619108e2866c0d',
    banks: [1, 2, 3, 4].map((n, i) => ({
      id: `fm1-${n}`,
      name: `FM-1 factory ${n}`,
      path: `banks/FM-1_factory_bank${n}.syx`,
      sha256: [
        '6a46c1eed389a775a1747f4488261c848e9ad43fdec6250ce2c8e004020428f9',
        '0f076624f75451ff5f1bbe92e44a8643c74ea9c56ccaaf190bf730d8ab730264',
        '5eab4699b4c50c82986d17726ea9997230efc1c5a7745ed7d251d31313e8b99d',
        '8142fb69249ad1d78a4665ebb2eb33f4e1b9689d2dfabce97077cc9da5d30308',
      ][i],
    })),
  },
  {
    group: {
      id: 'aquanode',
      name: 'Aquanode Soundscapes',
      sourceUrl: 'https://github.com/aquanodemusic/aquanode-soundscapes',
      licence: 'CC0-1.0',
    },
    repo: 'aquanodemusic/aquanode-soundscapes',
    commit: 'c050fabf402a60f1e8946b1bdc62bfb8ac2a6e92',
    // "Aquanode Presets 3.syx" is left out: voice 30 holds bytes above 0x7F, which a bulk dump
    // can't carry, so `decodeDx7BankSysex` refuses the file.
    banks: [
      [
        'aquanode-1',
        'Aquanode Presets 1',
        'Aquanode Presets 1',
        'b1ce630d7f6e8c4eec89f59fdb46fd0b623990fa0b97efe31f75dbfa7389b5f0',
      ],
      [
        'aquanode-2',
        'Aquanode Presets 2',
        'Aquanode Presets 2',
        'cf342ac6783c1f3d18524fdbe302119c225e046d26e8d1ca8070ea16ebdc1408',
      ],
      [
        'aquanode-4',
        'Aquanode Presets 4',
        'Aquanode Presets 4',
        'dbd63b38ca1dbfc2a05e4f1278821d14e8128f4906fce0c39d50aa7899a5ce2a',
      ],
      [
        'aquanode-aquazone',
        'Aquanode Aquazone',
        'Aquanode Aquazone Dexed Presets',
        'abbe4d70ecf2073f6326f777c176e39e942a4a08ff5d1684b3791fd6ccc73fc9',
      ],
      [
        'infinite-cycles-1',
        'Infinite Cycles Remakes 1',
        'Infinite Cycles Remakes 1',
        '8e43fe6fe4ab389e9610021fc309f0df275e0de1b3c1c5f480c219db22c256df',
      ],
      [
        'infinite-cycles-2',
        'Infinite Cycles Remakes 2',
        'Infinite Cycles Remakes 2',
        'c9e0b8813e435d6b0947d8253b89985b22ee9d9ae89cd0613491795fab524565',
      ],
      [
        'infinite-cycles-3',
        'Infinite Cycles Remakes 3',
        'Infinite Cycles Remakes 3',
        '7711cb96020bd6d70c74138c0b28af8be590af1fc1639d346bbbcd92ad2a5749',
      ],
      [
        'infinite-cycles-4',
        'Infinite Cycles Remakes 4',
        'Infinite Cycles Remakes 4',
        'ba070639874f519ff08175f9a2d9514bc678a03c5bb977dbd8afa9e1119fdcd4',
      ],
      [
        'infinite-cycles-5',
        'Infinite Cycles Remakes 5',
        'Infinite Cycles Remakes 5',
        '4428a4fb1198195a3409a2e1808d3419d975aee27642c8909461584df28d68ac',
      ],
      [
        'infinite-cycles-6',
        'Infinite Cycles Remakes 6',
        'Infinite Cycles Remakes 6',
        'dc626fc82e874667963b7e64356de240ee4a30fdc792b8613f093faaf770d087',
      ],
      [
        'infinite-cycles-greatest',
        'Infinite Cycles Remakes Greatest',
        'Infinite Cycles Remakes Greatest',
        '5316ed5b1910b454591b6bf51421bf8a74695a99ce159ecf60790436e3d382c2',
      ],
    ].map(([id, name, file, sha256]) => ({
      id,
      name,
      path: `dexed/Dexed Presets/${file}.syx`,
      sha256,
    })),
  },
]

export const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex')

/** Fails unless `bytes` hash to `expected`, so a changed upstream file never slips in. */
export function checkPinned(label: string, bytes: Uint8Array, expected: string): Uint8Array {
  const actual = sha256(bytes)
  if (actual !== expected) throw new Error(`${label}: SHA-256 ${actual}, expected ${expected}`)
  return bytes
}

const rawUrl = (repo: string, commit: string, file: string) =>
  `https://raw.githubusercontent.com/${repo}/${commit}/${file.split('/').map(encodeURIComponent).join('/')}`

async function download(url: string): Promise<Uint8Array> {
  const response = await fetch(url)
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`)
  return new Uint8Array(await response.arrayBuffer())
}

interface Bank {
  readonly id: string
  readonly group: string
  readonly name: string
  readonly file: string
}

interface CatalogVoices {
  readonly voices: readonly unknown[]
  readonly duplicates: Readonly<Record<string, string>>
}

/** What the script uses of `src/lib/patches/library/build.ts`. */
interface Builder {
  packAmyBanks: (bin: Uint8Array) => Uint8Array[]
  catalogVoices: (banks: readonly { bank: Bank; bytes: Uint8Array }[]) => CatalogVoices
  renderCatalog: (
    header: readonly string[],
    groups: readonly Group[],
    banks: readonly (Bank & { sha256: string })[],
    voices: CatalogVoices,
  ) => string
}

/**
 * Loads the catalog builder. `src/` imports without file extensions, the bundler's way, so plain
 * Node is shown where the `.ts` files are. Its types are restated above because this tsconfig
 * can't follow `src/` imports.
 */
async function loadBuilder(): Promise<Builder> {
  registerHooks({
    resolve: (specifier, context, next) =>
      /^\.\.?\//.test(specifier) && !path.extname(specifier)
        ? next(`${specifier}.ts`, context)
        : next(specifier, context),
  })
  const builder = '../src/lib/patches/library/build.ts'
  return (await import(builder)) as Builder
}

async function main() {
  const { packAmyBanks, catalogVoices, renderCatalog } = await loadBuilder()
  const files: { bank: Bank; bytes: Uint8Array }[] = []
  for (const { group, repo, commit, banks } of COPIED) {
    for (const bank of banks) {
      const bytes = await download(rawUrl(repo, commit, bank.path))
      checkPinned(`${repo}/${bank.path}`, bytes, bank.sha256)
      files.push({
        bank: { id: bank.id, group: group.id, name: bank.name, file: `${group.id}/${bank.id}.syx` },
        bytes,
      })
    }
  }
  const bin = checkPinned(
    'amy/default-dx7-patches.bin',
    await download(rawUrl('shorepine/amy', AMY_COMMIT, 'amy/default-dx7-patches.bin')),
    AMY_SHA256,
  )
  const amy = packAmyBanks(bin)
  if (amy.length !== AMY_BANKS)
    throw new Error(`expected ${AMY_BANKS} AMY banks, made ${amy.length}`)
  amy.forEach((bytes, i) => {
    const n = String(i + 1).padStart(2, '0')
    files.push({
      bank: { id: `amy-${n}`, group: AMY.id, name: `AMY ${n}`, file: `amy/amy-${n}.syx` },
      bytes,
    })
  })

  const voices = catalogVoices(files)
  const groups = [...COPIED.map((c) => c.group), AMY]
  const header = [
    'Generated by scripts/gen-patch-library.ts. Do not edit; rerun `node scripts/gen-patch-library.ts`.',
    'Sources, credited in THIRD_PARTY_NOTICES.md:',
    `- AMY (${AMY.sourceUrl}) at ${AMY_COMMIT.slice(0, 7)}, \`amy/default-dx7-patches.bin\``,
    '  voices 128–1023, MIT licence, Copyright (c) 2022 Brian Whitman and Daniel PW Ellis.',
    ...COPIED.map(
      (c) => `- ${c.group.name} (${c.group.sourceUrl}) at ${c.commit.slice(0, 7)}, CC0 1.0.`,
    ),
    'The bank files are in public/patch-library/.',
  ]
  const source = renderCatalog(
    header,
    groups,
    files.map(({ bank, bytes }) => ({ ...bank, sha256: sha256(bytes) })),
    voices,
  )
  const prettier = await import('prettier')
  const options = await prettier.resolveConfig(CATALOG)
  const formatted = await prettier.format(source, { ...options, filepath: CATALOG })

  await rm(BANK_DIR, { recursive: true, force: true })
  for (const { bank, bytes } of files) {
    const out = path.join(BANK_DIR, bank.file)
    await mkdir(path.dirname(out), { recursive: true })
    await writeFile(out, bytes)
  }
  await writeFile(CATALOG, formatted)

  const removed = Object.keys(voices.duplicates)
  const amyRemoved = removed.filter((id) => id.startsWith('amy-')).length
  console.log(
    `Wrote ${files.length} banks (${files.length * 32} voices) to ${path.relative(ROOT, BANK_DIR)}`,
  )
  console.log(
    `Catalog lists ${voices.voices.length} voices; left out ${removed.length} duplicates (${amyRemoved} AMY)`,
  )
}

// Only when run as a script, so the test can import the pins above.
if (import.meta.main) await main()
