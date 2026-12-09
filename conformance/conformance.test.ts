/**
 * Firmware conformance: runs the MD-7 sound engine's own manifest and WAV code (built by
 * `make -C conformance`, see README.md) over the fixture cards and checks that the editor agrees.
 * Skipped when the harness hasn't been built, so `npm run check` passes without it.
 */
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { emptyLoadInfo, parseLoadInfo } from '@/lib/card/parse'
import { serialiseLoadInfo } from '@/lib/card/serialise'
import { MANIFEST_PATH, type LoadInfo } from '@/lib/card/types'
import { md7Playable } from '@/lib/wav/md7-compat'
import { readWavInfo } from '@/lib/wav/read'
import {
  brokenCard,
  emptyCard,
  firmwareExampleCard,
  oversizedManifestCard,
  typicalCard,
  type CardFixture,
} from '@/test/fixtures/cards'
import { edgeCaseCards } from './edge-cases'
import expectedWav from './expected/wav.json'

const HARNESS = path.join(import.meta.dirname, 'build', 'harness')
const built = fs.existsSync(HARNESS)

type Verdict = 'both' | 'probe-only' | 'amy-only' | 'neither'

interface WavResult {
  probe: { ok: boolean; sample_rate_hz?: number; channels?: number; frames?: number }
  amy: { ok: boolean; sample_rate_hz?: number; channels?: number; frames?: number }
}

// Created in beforeAll: describe bodies run even when the suite is skipped.
let tempRoot = ''

function writeCard(fixture: CardFixture): string {
  const dir = fs.mkdtempSync(path.join(tempRoot, `${fixture.name}-`))
  for (const [file, data] of fixture.files) {
    const target = path.join(dir, file)
    fs.mkdirSync(path.dirname(target), { recursive: true })
    fs.writeFileSync(target, data)
  }
  return dir
}

function harness(...args: string[]): string {
  return execFileSync(HARNESS, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
}

/** What the editor makes of the card's manifest, read the way the card store reads text. */
function editorLoadInfo(fixture: CardFixture): LoadInfo {
  const entry = fixture.files.find(([file]) => file === MANIFEST_PATH)
  if (!entry) return emptyLoadInfo()
  const [, data] = entry
  const text = typeof data === 'string' ? data : new TextDecoder().decode(data)
  return parseLoadInfo(text).info
}

function restore(fixture: CardFixture) {
  const firmware = JSON.parse(harness('load-info', writeCard(fixture))) as LoadInfo
  return { firmware, editor: editorLoadInfo(fixture) }
}

function write(fixture: CardFixture) {
  const firmware = harness('write-info', writeCard(fixture))
  return { firmware, editor: serialiseLoadInfo(editorLoadInfo(fixture)) }
}

function verdict(result: WavResult): Verdict {
  if (result.probe.ok && result.amy.ok) return 'both'
  if (result.probe.ok) return 'probe-only'
  if (result.amy.ok) return 'amy-only'
  return 'neither'
}

/**
 * Cards where the firmware and the editor disagree today, with why. Their tests use `it.fails`, so
 * they keep passing while the difference stands and fail once WP1 closes it: then delete the entry.
 */
const KNOWN_DIFFERENCES: Record<string, string> = {}

/**
 * `brokenCard()` WAVs the pinned firmware plays but the editor still refuses, on purpose. Units run
 * whatever firmware they were last flashed with, so the editor keeps the rule of the released
 * firmware until it can tell which firmware a unit runs (docs/upstream/firmware-progress.md).
 * Delete an entry when the editor's rule changes.
 */
const STRICTER_THAN_FIRMWARE: Record<string, string> = {
  // Sound engine #2 (ca129de) lets AMY play WAVE_FORMAT_EXTENSIBLE files holding 16-bit PCM.
  // Earlier firmware lists them but plays them silent, so import still converts them.
  'bad/EXTENSIBLE.wav': 'wav.extensible',
}

const cards: CardFixture[] = [
  emptyCard(),
  firmwareExampleCard(),
  typicalCard(),
  brokenCard(),
  oversizedManifestCard(),
  ...edgeCaseCards(),
]
const agreeing = cards.filter((card) => !(card.name in KNOWN_DIFFERENCES))
const differing = cards.filter((card) => card.name in KNOWN_DIFFERENCES)

describe.skipIf(!built)('firmware conformance', () => {
  beforeAll(() => {
    tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'md7-conformance-'))
  })

  afterAll(() => {
    fs.rmSync(tempRoot, { recursive: true, force: true })
  })

  describe.each(agreeing)('$name card', (fixture) => {
    it('restores the same kit and slots as parseLoadInfo', () => {
      const { firmware, editor } = restore(fixture)
      expect(firmware.kit).toEqual(editor.kit)
      expect(firmware.slots).toEqual(editor.slots)
    })

    it('writes the manifest byte for byte like serialiseLoadInfo', () => {
      const { firmware, editor } = write(fixture)
      expect(firmware).toBe(editor)
    })
  })

  describe.each(differing)('$name card (known difference)', (fixture) => {
    it.fails('restores the same kit and slots as parseLoadInfo', () => {
      const { firmware, editor } = restore(fixture)
      expect(firmware.kit).toEqual(editor.kit)
      expect(firmware.slots).toEqual(editor.slots)
    })

    it.fails('writes the manifest byte for byte like serialiseLoadInfo', () => {
      const { firmware, editor } = write(fixture)
      expect(firmware).toBe(editor)
    })
  })

  describe('WAV files', () => {
    const broken = brokenCard()
    const wavs = broken.files.map(([file]) => file).filter((file) => /\.wav$/i.test(file))
    const results = new Map<string, WavResult>()

    beforeAll(() => {
      const dir = writeCard(broken)
      for (const file of wavs) {
        results.set(file, JSON.parse(harness('wav', path.join(dir, file))) as WavResult)
      }
    })

    it('matches the committed verdicts for every brokenCard() WAV', () => {
      const actual = Object.fromEntries(wavs.map((file) => [file, verdict(results.get(file)!)]))
      expect(actual).toEqual(expectedWav)
    })

    it('agrees with md7Playable on every brokenCard() WAV', () => {
      for (const [file, data] of broken.files.filter(([name]) => wavs.includes(name))) {
        const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data
        const read = readWavInfo(bytes, bytes.length)
        const { probe, amy } = results.get(file)!
        // An unreadable header is wav.unreadable in the editor, so neither parser may accept it.
        const playable = read.status === 'ok' ? md7Playable(read.info) : undefined
        const editor = {
          plays: playable?.ok ?? false,
          probeAccepts: playable?.probeAccepts ?? false,
        }
        const plays = probe.ok && amy.ok && !(file in STRICTER_THAN_FIRMWARE)
        expect.soft(editor, file).toEqual({ plays, probeAccepts: probe.ok })
      }
    })

    it('rejects every file behind a wav.* trigger in at least one firmware parser', () => {
      const triggered = Object.entries(broken.triggers).filter(([code]) => code.startsWith('wav.'))
      for (const [code, file] of triggered) {
        if (String(file) in STRICTER_THAN_FIRMWARE) continue
        expect
          .soft(verdict(results.get(String(file))!), `${code} (${String(file)})`)
          .not.toBe('both')
      }
    })

    it.each(Object.entries(STRICTER_THAN_FIRMWARE))(
      'plays %s, which the editor still flags as %s',
      (file, code) => {
        expect(verdict(results.get(file)!)).toBe('both')
        expect(broken.triggers).toHaveProperty(code, file)
      },
    )

    it('plays every brokenCard() WAV outside bad/', () => {
      for (const file of wavs.filter((name) => !name.startsWith('bad/'))) {
        expect.soft(verdict(results.get(file)!), file).toBe('both')
      }
    })
  })

  describe.each([firmwareExampleCard(), typicalCard()])('$name card format fields', (fixture) => {
    it('match what the slot probe (CMD_SLOT_SET) measures from each file', () => {
      const dir = writeCard(fixture)
      for (const record of editorLoadInfo(fixture).slots) {
        const { probe } = JSON.parse(harness('wav', path.join(dir, record.file))) as WavResult
        expect.soft(probe, record.file).toEqual(
          expect.objectContaining({
            ok: true,
            sample_rate_hz: record.sample_rate_hz,
            channels: record.channels,
            frames: record.frames,
          }),
        )
      }
    })
  })
})
