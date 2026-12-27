import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { LibrarySample } from '@/lib/workspace/types'
import { SampleList, type SampleItem } from './sample-list'
import type { AuditionController } from './types'

/** The play buttons drawn, by name: one for each row rendered. */
const drawn = vi.hoisted((): string[] => [])
vi.mock('./audition-button', () => ({
  AuditionButton: ({ label }: { label: string }) => {
    drawn.push(label)
    return null
  },
}))

const sample = (name: string): LibrarySample => ({
  id: name.toLowerCase(),
  name,
  source: { fileName: `${name}.wav`, info: null },
  md7: {
    info: { sampleRate: 48000, channels: 1, frames: 48000 } as LibrarySample['md7']['info'],
    bytes: 96044,
  },
  tags: [],
  addedAt: 0,
})

/** Listed anew, as each read of the Library gives new objects. */
const list = (change: Partial<Record<string, Partial<LibrarySample>>> = {}): SampleItem[] =>
  ['Kick', 'Snare', 'Hat', 'Clap'].map((name) => {
    const each = { ...sample(name), ...change[name] }
    return { id: each.id, name: each.name, sample: each, row: undefined }
  })

const onTag = vi.fn(async () => 1)

/** The list as the screen gives it, with new callbacks on every render. */
function Harness({ items, choice }: { items: SampleItem[]; choice?: string }) {
  const [picked, setChosenId] = useState('kick')
  const chosenId = choice ?? picked
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set())
  return (
    <SampleList
      items={items}
      chosenId={chosenId}
      onChoose={(id) => setChosenId(id)}
      ticked={ticked}
      onTick={(ids, on) => setTicked(new Set(on ? ids : []))}
      audition={
        { state: { playing: null, error: null }, actions: {} } as unknown as AuditionController
      }
      onPlay={() => {}}
      onFavourite={() => {}}
      tags={[{ tag: '808', count: 1 }]}
      onTag={onTag}
      usedIn={new Map()}
      name="samples"
    />
  )
}

describe('SampleList', () => {
  beforeEach(() => {
    drawn.length = 0
  })
  afterEach(cleanup)

  it('renders only the two rows a choice changes', () => {
    render(<Harness items={list()} />)
    expect(drawn).toHaveLength(4)
    drawn.length = 0
    fireEvent.click(screen.getByRole('radio', { name: 'Hat' }))
    expect(screen.getByRole<HTMLInputElement>('radio', { name: 'Hat' }).checked).toBe(true)
    expect(drawn).toEqual(['Play Kick', 'Play Hat'])
  })

  it('renders only the row ticked', () => {
    render(<Harness items={list()} />)
    drawn.length = 0
    fireEvent.click(screen.getByRole('checkbox', { name: 'Tick Kick' }))
    expect(screen.getByRole<HTMLInputElement>('checkbox', { name: 'Tick Kick' }).checked).toBe(true)
    expect(drawn).toEqual(['Play Kick'])
  })

  it('renders only the rows that changed when the Library is listed again', () => {
    const { rerender } = render(<Harness items={list()} />)
    drawn.length = 0
    rerender(<Harness items={list()} />)
    expect(drawn).toEqual([])
    rerender(<Harness items={list({ Snare: { role: 'snare' } })} />)
    expect(drawn).toEqual(['Play Snare'])
  })

  it('keeps a row chosen while the list that changes its id is drawn', () => {
    const { rerender } = render(<Harness items={list()} />)
    drawn.length = 0
    rerender(<Harness items={list({ Kick: { id: 'loaded' } })} choice="loaded" />)
    expect(screen.getByRole<HTMLInputElement>('radio', { name: 'Kick' }).checked).toBe(true)
    // Once, as the new list's row: the old one wasn't drawn again without the choice.
    expect(drawn).toEqual(['Play Kick'])
  })

  it('has a tag picker only while its popover is open, kept up to date', async () => {
    const { rerender } = render(<Harness items={list()} />)
    expect(screen.queryByRole('textbox', { hidden: true })).toBeNull()
    const user = userEvent.setup()
    const button = screen.getByRole('button', { name: 'Tags for Snare' })
    await user.click(button)
    const picker = within(screen.getByRole('dialog', { name: 'Tags for Snare' }))
    expect(document.activeElement).toBe(picker.getByRole('textbox', { name: 'New tag' }))
    await user.click(picker.getByRole('checkbox', { name: '808' }))
    expect(onTag).toHaveBeenCalledWith('snare', '808', true)
    rerender(<Harness items={list({ Snare: { tags: ['808'] } })} />)
    expect(picker.getByRole<HTMLInputElement>('checkbox', { name: '808' }).checked).toBe(true)
    await user.click(button)
    expect(screen.queryByRole('textbox', { hidden: true })).toBeNull()
  })
})
