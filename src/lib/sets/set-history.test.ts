import { describe, expect, it } from 'vitest'

import {
  assignSlot,
  clearKitKey,
  clearSlot,
  setKitKey,
  setTrim,
  setTune,
  swapSlotAudio,
} from '@/lib/card/model'
import { emptyLoadInfo } from '@/lib/card/parse'
import type { LoadInfo } from '@/lib/card/types'
import type { WavInfo } from '@/lib/wav/types'
import {
  describeChange,
  EMPTY_HISTORY,
  HISTORY_LIMIT,
  recordEdit,
  redoStep,
  undoStep,
  usedFiles,
  type SetContent,
  type SetHistory,
} from './set-history'

const wav = { sampleRate: 48_000, channels: 1, frames: 4_800 } as WavInfo

/** A Set with KICK on C4 and SNARE in slot 259, on no pad. */
const start: SetContent = {
  info: setKitKey(
    assignSlot(assignSlot(emptyLoadInfo(), 258, 'samples/KICK.wav', wav), 259, 'SNARE.wav', wav),
    0,
    258,
  ),
  files: { 'samples/kick.wav': 'kick', 'snare.wav': 'snare' },
}

const after = (edit: (info: LoadInfo) => LoadInfo, files = start.files): SetContent => ({
  info: edit(start.info),
  files,
})
const describeEdit = (edit: (info: LoadInfo) => LoadInfo) => describeChange(start, after(edit))

describe('describeChange', () => {
  it('names the pad and the sample put on it', () => {
    expect(describeEdit((info) => setKitKey(info, 1, 259))).toEqual({
      kind: 'pad',
      key: 1,
      slot: 259,
      file: 'SNARE.wav',
      pads: [1],
    })
    expect(describeEdit((info) => clearKitKey(info, 0))).toEqual({
      kind: 'pad-cleared',
      key: 0,
      pads: [0],
    })
    // A slot with nothing in it has no name to give.
    expect(describeEdit((info) => setKitKey(info, 1, 300))).toMatchObject({ file: null, slot: 300 })
    expect(
      describeEdit((info) => setKitKey(assignSlot(info, 260, 'CLAP.wav', wav), 4, 260)),
    ).toMatchObject({ kind: 'pad', key: 4, file: 'CLAP.wav' })
  })

  it('names a slot’s own changes, with the pads that play it', () => {
    expect(describeEdit((info) => setTrim(info, 258, 10, 20))).toEqual({
      kind: 'trim',
      slot: 258,
      pads: [0],
    })
    expect(describeEdit((info) => setTune(info, 259, 2, 0))).toEqual({
      kind: 'tune',
      slot: 259,
      pads: [],
    })
    expect(
      describeEdit((info) => swapSlotAudio(info, 258, 'K2.wav', wav, { start: 0, end: 0 })),
    ).toEqual({ kind: 'slot', slot: 258, file: 'K2.wav', pads: [0] })
    // Clearing a slot clears its pads too.
    expect(describeEdit((info) => clearSlot(info, 258))).toEqual({
      kind: 'slot-cleared',
      slot: 258,
      file: 'samples/KICK.wav',
      pads: [0],
    })
  })

  it('counts what an action of several edits did', () => {
    const two = (info: LoadInfo) =>
      assignSlot(assignSlot(info, 260, 'A.wav', wav), 261, 'B.wav', wav)
    expect(describeEdit(two)).toMatchObject({ kind: 'slot-samples', count: 2 })
    expect(describeEdit((info) => setKitKey(setKitKey(two(info), 0, 260), 1, 261))).toMatchObject({
      kind: 'pad-samples',
      count: 2,
      pads: [0, 1],
    })
    expect(describeEdit((info) => setKitKey(setKitKey(info, 1, 259), 2, 259))).toMatchObject({
      kind: 'pads',
      count: 2,
    })
    expect(describeEdit((info) => setTune(setTrim(info, 258, 1, 2), 259, 1, 0))).toMatchObject({
      kind: 'slots',
      count: 2,
    })
    expect(describeEdit((info) => clearKitKey(setTrim(info, 259, 1, 2), 0))).toMatchObject({
      kind: 'mixed',
    })
  })
})

describe('history', () => {
  /** Applies edits in turn, each with its origin. */
  const play = (
    edits: [edit: (info: LoadInfo) => LoadInfo, origin: Parameters<typeof recordEdit>[3]][],
  ) => {
    let history: SetHistory = EMPTY_HISTORY
    let now = start
    for (const [edit, origin] of edits) {
      const next = { ...now, info: edit(now.info) }
      history = recordEdit(history, now, next, origin)
      now = next
    }
    return { history, now }
  }
  const tune = (semitones: number) => (info: LoadInfo) => setTune(info, 258, semitones, 0)

  it('goes back and forward, and a new edit ends the redo', () => {
    const { history, now } = play([
      [(info) => setKitKey(info, 1, 259), { at: 0 }],
      [(info) => clearKitKey(info, 0), { at: 1 }],
    ])
    const back = undoStep(history)!
    expect(back.change).toMatchObject({ kind: 'pad-cleared', key: 0 })
    expect(back.content.info.kit.slice(0, 2)).toEqual([258, 259])
    const forward = redoStep(back.history)!
    expect(forward.content).toEqual(now)
    expect(redoStep(forward.history)).toBeNull()

    const other = after((info) => setKitKey(info, 2, 259))
    expect(recordEdit(back.history, back.content, other, { at: 2 }).future).toEqual([])
    expect(undoStep(undoStep(back.history)!.history)).toBeNull()
  })

  it('makes one step of a control until it rests, and of a drag however slow', () => {
    const keys = { control: 'tune' }
    expect(
      play([
        [tune(1), { ...keys, at: 0 }],
        [tune(2), { ...keys, at: 900 }],
        [tune(3), { ...keys, at: 1_800 }],
        [tune(4), { ...keys, at: 2_900 }],
      ]).history.past,
    ).toHaveLength(2)
    const drag = { control: 'tune', press: 1 }
    const { history } = play([
      [tune(1), { ...drag, at: 0 }],
      [tune(5), { ...drag, at: 60_000 }],
      // Pressed again straight away.
      [tune(6), { control: 'tune', press: 2, at: 60_001 }],
      [tune(7), { ...keys, at: 60_002 }],
    ])
    expect(history.past).toHaveLength(3)
    expect(undoStep({ ...history, past: history.past.slice(0, 1) })!.content).toEqual(start)
    // Another control doesn't join.
    expect(
      play([
        [tune(1), { control: 'tune', at: 0 }],
        [(info) => setTrim(info, 258, 5, 0), { control: 'trim', at: 1 }],
      ]).history.past,
    ).toHaveLength(2)
  })

  it('makes one step of a group', () => {
    const { history } = play([
      [(info) => setKitKey(info, 1, 259), { group: 1, at: 0 }],
      [(info) => setKitKey(info, 2, 259), { group: 1, at: 5_000 }],
      [(info) => setKitKey(info, 3, 259), { group: 2, at: 5_001 }],
    ])
    expect(history.past.map(({ change }) => change)).toMatchObject([
      { kind: 'pads', count: 2 },
      { kind: 'pad', key: 3 },
    ])
  })

  it('keeps no step for an edit that changes nothing, or a drag back to where it began', () => {
    const drag = { control: 'tune', press: 1, at: 0 }
    expect(play([[tune(0), drag]]).history.past).toEqual([])
    expect(
      play([
        [tune(3), drag],
        [tune(0), drag],
      ]).history.past,
    ).toEqual([])
  })

  it('forgets the oldest steps', () => {
    const { history } = play(
      Array.from({ length: HISTORY_LIMIT + 5 }, (_, at) => [tune((at % 2) + 1), { at }]),
    )
    expect(history.past).toHaveLength(HISTORY_LIMIT)
  })
})

it('keeps only the bindings the manifest uses', () => {
  expect(usedFiles({ ...start, files: { ...start.files, 'old.wav': 'old' } })).toEqual(start.files)
})
