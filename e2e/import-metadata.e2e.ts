/**
 * Tempo and key (docs/plan/import-metadata.md): a WAV, an AIFF and a file that only has them in
 * its name come in with theirs; the Library filters by them from the keyboard; one is corrected by
 * hand, and the correction is still there after a reload.
 */
import { expect, test } from '@playwright/test'
import { bascChunk, makeAiff } from '../src/test/fixtures/aiff.ts'
import { typicalCard } from '../src/test/fixtures/cards.ts'
import { acidChunk, makeWav } from '../src/test/fixtures/wav.ts'
import { seedCard } from './support/card.ts'
import { closeImport, openImport } from './support/samples.ts'
import { openCardAsSet } from './support/sets.ts'

/** Two bars at 96 BPM: 5 seconds. */
const SECONDS = 5
const tone = Float32Array.from({ length: SECONDS * 44_100 }, (_, at) => Math.sin(at / 20) / 2)

const FILES = [
  {
    name: 'Acid.wav',
    mimeType: 'audio/wav',
    buffer: Buffer.from(
      makeWav({ frames: 4800, chunks: [acidChunk({ bpm: 93.5, beats: 8, root: 57 })] }),
    ),
  },
  {
    name: 'Apple.aif',
    mimeType: 'audio/aiff',
    buffer: Buffer.from(
      makeAiff({ samples: [tone], chunks: [bascChunk({ beats: 8, root: 50, scale: 1 })] }),
    ),
  },
  {
    name: 'Named 174bpm F#m.wav',
    mimeType: 'audio/wav',
    buffer: Buffer.from(makeWav({ frames: 4801 })),
  },
  { name: 'Plain.wav', mimeType: 'audio/wav', buffer: Buffer.from(makeWav({ frames: 4802 })) },
]

test('imports tempos and keys, filters by them and corrects one', async ({ page }) => {
  await seedCard(page, typicalCard())
  await page.goto('/?emulator=0')
  await openCardAsSet(page)
  await page.getByRole('link', { name: 'Samples' }).click()
  await openImport(page)
  await page.getByLabel('Choose files').setInputFiles(FILES)
  const tray = page.getByRole('list', { name: 'Import queue' })
  await expect(tray.getByText('Ready as-is')).toHaveCount(3)
  // Chromium can't decode AIFF, so the editor does.
  await expect(tray.getByText('Converted')).toHaveCount(1)
  await closeImport(page)

  const list = page.getByRole('group', { name: 'Samples' })
  await expect(list.getByText(/^93\.5 BPM · A · /)).toBeVisible()
  await expect(list.getByText(/^96 BPM · D minor · 5\.00 s/)).toBeVisible()
  await expect(list.getByText(/^174 BPM · F♯ minor · /)).toBeVisible()

  // Loops between 90 and 100 BPM, without the mouse.
  await page.getByRole('button', { name: 'Filters' }).focus()
  await page.keyboard.press('Enter')
  await page.getByRole('spinbutton', { name: 'Slowest tempo' }).focus()
  await page.keyboard.type('90')
  await page.keyboard.press('Tab')
  await page.keyboard.type('100')
  await expect(list.getByRole('radio')).toHaveCount(2)
  const key = page.getByRole('combobox', { name: 'Filter by musical key' })
  await key.selectOption({ label: 'D minor (1)' })
  await expect(list.getByRole('radio')).toHaveCount(1)
  await expect(list.getByRole('radio', { name: 'Apple' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Filters (2)' })).toBeVisible()
  await key.selectOption({ label: 'Any musical key' })

  // The tool that wrote Acid.wav got it wrong.
  await list.getByText('Acid', { exact: true }).click()
  const tempo = page.getByRole('spinbutton', { name: 'Tempo of Acid' })
  await tempo.fill('99')
  await tempo.press('Enter')
  await page
    .getByRole('combobox', { name: 'Musical key of Acid' })
    .selectOption({ label: 'A minor' })
  await expect(list.getByText(/^99 BPM · A minor · /)).toBeVisible()

  await page.reload()
  await page.getByRole('tab', { name: /^Library/ }).click()
  await expect(list.getByText(/^99 BPM · A minor · /)).toBeVisible()
})
