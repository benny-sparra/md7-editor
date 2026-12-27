/**
 * The example drum kit a first visit starts with, so there is something to hear and move around
 * before the user has samples of their own. The sounds are synthesised in code (`drums.ts`).
 *
 * `use-sets.ts` imports this file dynamically, so the synthesis stays out of the main bundle.
 */
import { assignSlot, setKitKey } from '@/lib/card/model'
import { emptyLoadInfo } from '@/lib/card/parse'
import { SLOT_MIN } from '@/lib/card/types'
import { readWavInfo } from '@/lib/wav/read'
import type { SampleLibrary } from '@/lib/workspace/types'
import { drum, type DrumVoice } from '@/test/fixtures/drums'
import { audioWav } from '@/test/fixtures/wav'

import { STARTER_FOLDER } from './set-names'
import type { SetRecord } from './types'

/**
 * In kit key order, from the first key up. Names match the demo card's: the Library knows a sample
 * by its audio, so importing that card shows whichever name got there first.
 */
const KIT: [name: string, voice: DrumVoice][] = [
  ['KICK', 'kick'],
  ['SNARE', 'snare'],
  ['CLAP', 'clap'],
  ['CHH', 'closedHat'],
  ['OHH', 'openHat'],
  ['CONGA_HI', 'congaHigh'],
  ['CONGA_LO', 'congaLow'],
  ['SHAKER', 'shaker'],
  ['COWBELL', 'cowbell'],
]

/** Adds the example sounds to the Library and returns a Set's contents with them on the kit. */
export async function starterContent(
  library: SampleLibrary,
): Promise<Pick<SetRecord, 'info' | 'files'>> {
  let info = emptyLoadInfo()
  const files: SetRecord['files'] = {}
  for (const [key, [name, voice]] of KIT.entries()) {
    const fileName = `${name}.wav`
    const path = `${STARTER_FOLDER}${fileName}`
    const bytes = audioWav([drum(voice)])
    const read = readWavInfo(bytes)
    if (read.status !== 'ok') throw new Error(`Starter sample ${name} is not a readable WAV`)
    const sample = await library.add({
      name,
      fileName,
      original: bytes,
      originalInfo: read.info,
      md7: bytes,
      md7Info: read.info,
    })
    const slot = SLOT_MIN + key
    info = setKitKey(assignSlot(info, slot, path, read.info), key, slot)
    files[path.toLowerCase()] = sample.id
  }
  return { info, files }
}
