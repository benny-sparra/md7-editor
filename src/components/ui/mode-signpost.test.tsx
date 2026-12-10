import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'

import '@/i18n'
import enGB from '@/i18n/locales/en-GB'
import type { DeviceData } from '@/lib/device/modes'
import { ModeSignpost } from './mode-signpost'

afterEach(cleanup)

describe('ModeSignpost', () => {
  it('names the modes as the MD-7 does', () => {
    expect(Object.values(enGB.deviceModes.name)).toEqual([
      'Free Play',
      'Drum Looper',
      'Beat & Sampler',
      'Sequencer',
      'Turntable',
      'MIDI / USB',
    ])
  })

  it.each<[DeviceData, string]>([
    [
      'set',
      'On the MD-7, a set’s samples and kit are used in Free Play, Drum Looper, Beat & Sampler and Sequencer.',
    ],
    [
      'slots',
      'On the MD-7, sample slots are used in Free Play, Drum Looper, Beat & Sampler and Sequencer.',
    ],
    ['kit', 'On the MD-7, this kit is played in Beat & Sampler.'],
    ['factoryPatches', 'On the MD-7, factory patches are played in Free Play and Sequencer.'],
  ])('says where %s is used, as plain text', (data, text) => {
    render(<ModeSignpost data={data} />)
    expect(screen.getByText(text).tagName).toBe('P')
    expect(screen.queryByRole('link')).toBeNull()
    expect(screen.queryByRole('button')).toBeNull()
  })
})
