import { describe, expect, it } from 'vitest'

import { demoTreeDump } from './demo'
import { ScreenLinkError, type LinkCallbacks, type LinkOpener } from './link'
import { ScreenMirror, type MirrorState } from './mirror'

const FAST = { interval: 1, timeout: 30, misses: 2 }

/** A link that answers `tre` with `reply()` and records what it was sent. */
function fakeLink(reply: () => string | null = demoTreeDump) {
  const sent: string[] = []
  let callbacks: LinkCallbacks | null = null
  let closed = false
  const opener: LinkOpener = async (c) => {
    callbacks = c
    return {
      async send(command) {
        sent.push(command)
        const text = reply()
        if (text) setTimeout(() => callbacks?.onText(text), 1)
      },
      async close() {
        closed = true
      },
    }
  }
  return { opener, sent, lose: () => callbacks?.onLost(), closed: () => closed }
}

function until(mirror: ScreenMirror, check: (state: MirrorState) => boolean) {
  return new Promise<MirrorState>((resolve) => {
    if (check(mirror.getState())) return resolve(mirror.getState())
    const stop = mirror.subscribe(() => {
      if (!check(mirror.getState())) return
      stop()
      resolve(mirror.getState())
    })
  })
}

describe('ScreenMirror', () => {
  it('goes live on the first tree and keeps asking for more', async () => {
    const link = fakeLink()
    const mirror = new ScreenMirror(link.opener, FAST)
    await mirror.connect()
    expect(mirror.getState()).toMatchObject({ status: 'live', error: null, page: 'free-play' })
    expect(mirror.getState().tree?.nodes.length).toBeGreaterThan(10)
    await until(mirror, () => link.sent.length >= 3)
    expect(new Set(link.sent)).toEqual(new Set(['tre']))
    await mirror.disconnect()
    expect(mirror.getState()).toMatchObject({ status: 'idle', tree: null })
    expect(link.closed()).toBe(true)
  })

  it('calls a port that never sends a tree the wrong board, and closes it', async () => {
    const link = fakeLink(() => 'I (7607) UART_SLAVE_C: VU stream on\r\n')
    const mirror = new ScreenMirror(link.opener, FAST)
    await mirror.connect()
    expect(mirror.getState()).toMatchObject({ status: 'error', error: 'not-screen-board' })
    expect(link.closed()).toBe(true)
  })

  it('reports a link that stops answering', async () => {
    let answers = 2
    const link = fakeLink(() => (answers-- > 0 ? demoTreeDump() : null))
    const mirror = new ScreenMirror(link.opener, FAST)
    await mirror.connect()
    const state = await until(mirror, (s) => s.status === 'error')
    expect(state.error).toBe('no-reply')
    // The last picture stays up beside the error.
    expect(state.tree).not.toBeNull()
  })

  it('reports a lost cable', async () => {
    const link = fakeLink()
    const mirror = new ScreenMirror(link.opener, FAST)
    await mirror.connect()
    link.lose()
    expect((await until(mirror, (s) => s.status === 'error')).error).toBe('lost')
  })

  it('stops asking while paused', async () => {
    const link = fakeLink()
    const mirror = new ScreenMirror(link.opener, FAST)
    await mirror.connect()
    mirror.pause()
    expect(mirror.getState().status).toBe('paused')
    await new Promise((resolve) => setTimeout(resolve, 20))
    const count = link.sent.length
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(link.sent.length).toBe(count)
    mirror.resume()
    await until(mirror, () => link.sent.length > count)
    await mirror.disconnect()
  })

  it('presses controls only while connected', async () => {
    const link = fakeLink()
    const mirror = new ScreenMirror(link.opener, FAST)
    await mirror.press('kh60')
    expect(link.sent).toEqual([])
    await mirror.connect()
    mirror.pause()
    await mirror.press('kh60')
    expect(link.sent).toContain('kh60')
    await mirror.disconnect()
    const count = link.sent.length
    await mirror.press('kx60')
    expect(link.sent.length).toBe(count)
  })

  it('returns to idle when the port chooser is dismissed', async () => {
    const mirror = new ScreenMirror(async () => {
      throw new ScreenLinkError('cancelled')
    }, FAST)
    await mirror.connect()
    expect(mirror.getState()).toMatchObject({ status: 'idle', error: null })
  })

  it('reports a port that will not open', async () => {
    const mirror = new ScreenMirror(async () => {
      throw new ScreenLinkError('open-failed')
    }, FAST)
    await mirror.connect()
    expect(mirror.getState()).toMatchObject({ status: 'error', error: 'open-failed' })
  })

  it('follows the logged mode when the labels do not say', async () => {
    const page = [
      'I (1) SYNTH: Mode switch: Free Play → Turntable',
      '#TREE',
      '#O|0|-1|O|0|0|427|141|0|0|000000|255|0a0a0e|255|255|m14|212121|0|0||',
      '#O|1|0|L|0|0|50|14|0|0|000000|255|000000|0|255|m14|ffffff|0|0||PLAYING',
      '#ENDTREE 2',
      '',
    ].join('\n')
    const mirror = new ScreenMirror(fakeLink(() => page).opener, FAST)
    await mirror.connect()
    expect(mirror.getState().page).toBe('turntable')
    await mirror.disconnect()
  })
})
