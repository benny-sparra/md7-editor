/**
 * Mirrors Board A's screen: opens the console link, asks for the widget tree (`tre`), and asks
 * again a moment after each answer. A port that never answers is the wrong board (Board C has the
 * same USB IDs on its own port), and a link that stops answering is reported as lost.
 */
import { ScreenLinkError, type LinkOpener, type ScreenLink, type ScreenLinkErrorCode } from './link'
import { modeFromLog, pageFromTree, type ScreenPage } from './page'
import { TreeReader, type ScreenTree } from './tree'

type MirrorStatus = 'idle' | 'connecting' | 'live' | 'paused' | 'error'

export type MirrorError =
  Exclude<ScreenLinkErrorCode, 'cancelled'> | 'not-screen-board' | 'lost' | 'no-reply'

export interface MirrorState {
  status: MirrorStatus
  error: MirrorError | null
  /** The last tree received; kept while paused and after an error. */
  tree: ScreenTree | null
  page: ScreenPage
}

export interface MirrorTiming {
  /** Pause between one answer and the next request, in milliseconds. */
  interval: number
  /** How long to wait for an answer. */
  timeout: number
  /** Unanswered requests in a row before the link counts as lost. */
  misses: number
}

const IDLE: MirrorState = { status: 'idle', error: null, tree: null, page: 'unknown' }

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

export class ScreenMirror {
  private state: MirrorState = IDLE
  private readonly listeners = new Set<() => void>()
  private link: ScreenLink | null = null
  private reader = new TreeReader()
  private waiting: ((tree: ScreenTree | null) => void) | null = null
  private loggedMode: ScreenPage = 'unknown'
  /** Bumped on every connect and disconnect, so a stale loop or callback stops. */
  private generation = 0

  private readonly open: LinkOpener
  private readonly timing: MirrorTiming

  constructor(
    open: LinkOpener,
    timing: MirrorTiming = { interval: 150, timeout: 2000, misses: 3 },
  ) {
    this.open = open
    this.timing = timing
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  getState = () => this.state

  async connect(): Promise<void> {
    if (this.state.status !== 'idle' && this.state.status !== 'error') return
    const generation = ++this.generation
    this.set({ ...IDLE, status: 'connecting' })
    let link: ScreenLink
    try {
      link = await this.open({
        onText: (text) => {
          if (generation === this.generation) this.receive(text)
        },
        onLost: () => {
          if (generation === this.generation) void this.fail('lost')
        },
      })
    } catch (error) {
      if (generation !== this.generation) return
      const code = error instanceof ScreenLinkError ? error.code : 'open-failed'
      this.set(code === 'cancelled' ? IDLE : { ...IDLE, status: 'error', error: code })
      return
    }
    if (generation !== this.generation) {
      await link.close()
      return
    }
    this.link = link
    this.reader = new TreeReader()
    this.loggedMode = 'unknown'
    const first = await this.request()
    if (generation !== this.generation) return
    if (!first) {
      await this.fail('not-screen-board')
      return
    }
    this.set({ status: 'live' })
    void this.poll(generation)
  }

  pause() {
    if (this.state.status === 'live') this.set({ status: 'paused' })
  }

  resume() {
    if (this.state.status === 'paused') this.set({ status: 'live' })
  }

  /**
   * Sends one control command (from `controls.ts`) while connected. The next tree shows what it
   * did. Does nothing when there is no link.
   */
  async press(command: string): Promise<void> {
    const connected = this.state.status === 'live' || this.state.status === 'paused'
    if (!this.link || !connected) return
    await this.link.send(command).catch(() => {})
  }

  async disconnect(): Promise<void> {
    this.generation++
    await this.closeLink()
    this.set(IDLE)
  }

  private set(patch: Partial<MirrorState>) {
    this.state = { ...this.state, ...patch }
    for (const listener of this.listeners) listener()
  }

  private async fail(error: MirrorError) {
    this.generation++
    await this.closeLink()
    this.set({ status: 'error', error })
  }

  private async closeLink() {
    const link = this.link
    this.link = null
    this.waiting?.(null)
    await link?.close().catch(() => {})
  }

  /** Asks for one tree; resolves with it, or null when none comes in time. */
  private request(): Promise<ScreenTree | null> {
    const link = this.link
    if (!link) return Promise.resolve(null)
    const reply = new Promise<ScreenTree | null>((resolve) => {
      const timer = setTimeout(() => {
        this.waiting = null
        resolve(null)
      }, this.timing.timeout)
      this.waiting = (tree) => {
        clearTimeout(timer)
        this.waiting = null
        resolve(tree)
      }
    })
    link.send('tre').catch(() => this.waiting?.(null))
    return reply
  }

  private async poll(generation: number) {
    let misses = 0
    while (generation === this.generation) {
      await sleep(this.timing.interval)
      if (generation !== this.generation) return
      if (this.state.status === 'paused') continue
      const tree = await this.request()
      if (generation !== this.generation) return
      if (tree) misses = 0
      else if (++misses >= this.timing.misses) await this.fail('no-reply')
    }
  }

  private receive(text: string) {
    for (const event of this.reader.push(text)) {
      if (event.type === 'log') {
        this.loggedMode = modeFromLog(event.line) ?? this.loggedMode
      } else if (event.type === 'tree') {
        this.set({ tree: event.tree, page: pageFromTree(event.tree, this.loggedMode) })
        this.waiting?.(event.tree)
      }
      // A rejected dump is skipped: the request times out, or the next dump answers it.
    }
  }
}
