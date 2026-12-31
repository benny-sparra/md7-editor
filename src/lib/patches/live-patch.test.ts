import { describe, expect, it, vi } from 'vitest'

import { createLivePatch } from './live-patch'

/** A session whose edits arrive when the test says. */
function slowSession() {
  const sent: string[] = []
  const waiting: { resolve: () => void; reject: (error: Error) => void }[] = []
  const patchEdit = (patch: number, text: string) => {
    sent.push(`${patch}:${text}`)
    return new Promise<void>((resolve, reject) => waiting.push({ resolve, reject }))
  }
  return { patchEdit, sent, next: () => waiting.shift()! }
}

const settle = () => new Promise((resolve) => setTimeout(resolve))

describe('a live patch', () => {
  it('sends one version at a time, leaving out those overtaken', async () => {
    const session = slowSession()
    const live = createLivePatch(session, vi.fn())
    const done = live.play(5, 'a')
    void live.play(5, 'b')
    const latest = live.play(5, 'c')
    expect(session.sent).toEqual(['5:a'])
    session.next().resolve()
    await settle()
    expect(session.sent).toEqual(['5:a', '5:c'])
    session.next().resolve()
    await Promise.all([done, latest])

    // It has this one already.
    await live.play(5, 'c')
    expect(session.sent).toHaveLength(2)
    void live.play(6, 'c')
    expect(session.sent.at(-1)).toBe('6:c')
  })

  it('says when an edit was refused, and doesn’t reject', async () => {
    const session = slowSession()
    const onFail = vi.fn()
    const live = createLivePatch(session, onFail)
    const played = live.play(5, 'a')
    session.next().reject(new Error('refused'))
    await played
    expect(onFail).toHaveBeenCalledOnce()
  })
})
