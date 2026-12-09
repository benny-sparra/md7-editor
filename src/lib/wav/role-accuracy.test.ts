import { describe, expect, it } from 'vitest'

import { drum, type DrumVoice } from '@/test/fixtures/drums'
import { decodePcm16 } from '@/lib/wav/edit'
import { soundFeatures } from '@/lib/wav/features'
import { readWavInfo } from '@/lib/wav/read'
import { ONE_SHOT_MAX_SECONDS } from '@/lib/workspace/facets'
import { suggestRole } from '@/lib/workspace/roles'
import { SAMPLE_ROLES, type SampleRole } from '@/lib/workspace/types'
import { evaluate, meetsBar, report, sweep, type LabelledSound } from '@/lib/wav/role-accuracy'

const VOICES: [DrumVoice, SampleRole][] = [
  ['kick', 'kick'],
  ['snare', 'snare'],
  ['clap', 'clap'],
  ['closedHat', 'closed-hat'],
  ['openHat', 'open-hat'],
]
const RATES = [22_050, 32_000, 44_100, 48_000, 64_000, 88_200, 96_000]
const generated: LabelledSound[] = VOICES.flatMap(([voice, role]) =>
  RATES.map((rate) => ({
    name: `${voice} ${rate}`,
    role,
    features: soundFeatures([drum(voice, rate)], rate)!,
  })),
)

describe('sound roles accuracy test', () => {
  it('scores leave-one-out suggestions per role', () => {
    const { byRole, confusion } = evaluate(generated)
    for (const [, role] of VOICES) {
      const score = byRole.get(role)!
      expect(score.count).toBe(RATES.length)
      // Every suggestion right, and nearly every sample given one.
      expect(score.right).toBe(score.suggested)
      expect(score.suggested).toBeGreaterThanOrEqual(RATES.length - 1)
    }
    expect(confusion.size).toBe(0)
  })

  it('reports each pair of thresholds against the bar', () => {
    const evaluations = sweep(generated)
    expect(meetsBar(evaluate(generated))).toBe(true)
    const text = report(evaluations)
    expect(text).toContain('| rules only | met |')
    expect(text).toMatch(/\| share 0.6, distance 1 \| met \|/)
    expect(text).toContain('Best that meets the bar: rules only, covering 100 %.')
  })

  it('says when nothing meets the bar', () => {
    const muddled = generated.map((sound, index) => ({
      ...sound,
      role: VOICES[index % VOICES.length][1],
    }))
    expect(report(sweep(muddled))).toContain('No thresholds meet the bar.')
  })
})

/**
 * Node's file system, as far as the folder run needs it. `src/` is typed for the browser, so it is
 * loaded by a name TypeScript doesn't follow.
 */
interface FileSystem {
  readdir(
    path: string,
    options: { withFileTypes: true },
  ): Promise<{ name: string; isDirectory(): boolean }[]>
  readdir(path: string, options: { recursive: true }): Promise<string[]>
  readFile(path: string): Promise<Uint8Array>
}
const FILE_SYSTEM = 'node:fs/promises'

/** Every one-shot WAV under `dir`, labelled by the role its top folder names. */
async function readLabelled(dir: string): Promise<{ sounds: LabelledSound[]; skipped: number }> {
  const fs = (await import(/* @vite-ignore */ FILE_SYSTEM)) as FileSystem
  const sounds: LabelledSound[] = []
  let skipped = 0
  for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue
    const role = (SAMPLE_ROLES as readonly string[]).includes(entry.name)
      ? (entry.name as SampleRole)
      : suggestRole(entry.name)
    if (!role) continue
    const files = await fs.readdir(`${dir}/${entry.name}`, { recursive: true })
    for (const file of files.filter((name) => /\.wav$/i.test(name))) {
      const bytes = new Uint8Array(await fs.readFile(`${dir}/${entry.name}/${file}`))
      const header = readWavInfo(bytes, bytes.length)
      const channels = header.status === 'ok' ? decodePcm16(bytes, header.info) : null
      const oneShot =
        header.status === 'ok' &&
        channels !== null &&
        channels[0].length < ONE_SHOT_MAX_SECONDS * header.info.sampleRate
      const features = oneShot ? soundFeatures(channels, header.info.sampleRate) : null
      if (features) sounds.push({ name: file, role, features })
      else skipped++
    }
  }
  return { sounds, skipped }
}

const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env
const folder = env?.SOUND_ROLES_DIR
const write = (text: string) =>
  (globalThis as { process?: { stdout?: { write(text: string): void } } }).process?.stdout?.write(
    text,
  )

describe.runIf(folder)('sound roles accuracy over SOUND_ROLES_DIR', () => {
  it('reports', { timeout: 600_000 }, async () => {
    const { sounds, skipped } = await readLabelled(folder!)
    write(
      `\n${sounds.length} one-shots, ${skipped} skipped (not 16-bit PCM, a loop, or silent)\n\n`,
    )
    write(report(sweep(sounds)))
    expect(sounds.length).toBeGreaterThan(0)
  })
})
