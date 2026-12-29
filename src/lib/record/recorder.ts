/**
 * Recording from an audio input (docs/plan/recording.md): turns the input on, meters it, keeps a
 * take's samples and hands over the finished take. The input is let go as soon as a take ends,
 * whatever ended it, and on `close`.
 */
import {
  RecordError,
  type AudioInputs,
  type InputDevice,
  type OpenInput,
  type RecordErrorCode,
} from './inputs'
import { isClipped, meterLevels } from './level'
import { TakeBuffer } from './take'

/** Both sides of a stereo input, or one of them in mono. */
export const CHANNEL_CHOICES = ['both', 'left', 'right'] as const
export type ChannelChoice = (typeof CHANNEL_CHOICES)[number]

/** How long the clipping warning stays between takes once the input is quieter, in seconds. */
const CLIP_HOLD_SECONDS = 2

export interface RecorderState {
  /** `off`: no input is on. `stopping`: the take's last samples are still coming in. */
  status: 'off' | 'opening' | 'ready' | 'recording' | 'stopping'
  inputs: InputDevice[]
  /** The input that is on, or was last. */
  inputId: string | null
  /** The channels the input has. */
  inputChannels: 1 | 2
  channels: ChannelChoice
  /** Whole seconds recorded so far. */
  seconds: number
  /** The input is too loud: just now, or at any point in the take being recorded. */
  clipped: boolean
  error: RecordErrorCode | null
}

export interface FinishedTake {
  /** The take as an MD-7 WAV. */
  wav: Uint8Array
  /** `limit`: it reached the longest take. `disconnected`: the input went away. */
  ended: 'stopped' | 'limit' | 'disconnected'
}

const START: RecorderState = {
  status: 'off',
  inputs: [],
  inputId: null,
  inputChannels: 1,
  channels: 'both',
  seconds: 0,
  clipped: false,
  error: null,
}

export class Recorder {
  readonly #source: AudioInputs
  readonly #onTake: (take: FinishedTake) => void
  readonly #listeners = new Set<() => void>()
  #state = START
  #input: OpenInput | null = null
  #take: TakeBuffer | null = null
  #levels: number[] = []
  #sinceClip = 0
  // Goes up with each open and release, so an input that arrives late is let go, not used.
  #turn = 0
  #unwatch: (() => void) | null = null

  constructor(source: AudioInputs, onTake: (take: FinishedTake) => void) {
    this.#source = source
    this.#onTake = onTake
  }

  readonly subscribe = (listener: () => void) => {
    this.#listeners.add(listener)
    return () => void this.#listeners.delete(listener)
  }

  readonly getState = () => this.#state

  /** The meter's readings in dBFS, one per recorded channel, for a caller that draws them. */
  readonly levels = (): readonly number[] => this.#levels

  /** Turns on the input `id`, or the browser's default, in place of any other. */
  async open(id: string | null): Promise<void> {
    if (this.#take) return
    this.#release()
    const turn = this.#turn
    this.#set({
      status: 'opening',
      inputId: id ?? this.#state.inputId,
      error: null,
      clipped: false,
      seconds: 0,
    })
    try {
      const input = await this.#source.open(id, {
        onChunk: (chunk) => turn === this.#turn && this.#hear(chunk),
        onEnded: () => turn === this.#turn && this.#ended(),
      })
      // The dialog closed, or another input was chosen, while the browser was asking.
      if (turn !== this.#turn) {
        input.close()
        return
      }
      this.#input = input
      const inputs = await this.#source.list()
      if (turn !== this.#turn) return
      this.#unwatch = this.#source.watch(() => void this.#devicesChanged())
      this.#set({ status: 'ready', inputs, inputId: input.id, inputChannels: input.channels })
    } catch (failure) {
      if (turn !== this.#turn) return
      this.#fail(failure instanceof RecordError ? failure.code : 'failed')
    }
  }

  /** Says why the input can't be turned on, without trying. */
  refuse(code: RecordErrorCode) {
    this.#fail(code)
  }

  setChannels(channels: ChannelChoice) {
    if (this.#take) return
    this.#levels = []
    this.#set({ channels })
  }

  start() {
    if (this.#state.status !== 'ready' || !this.#input) return
    const { channels, inputChannels } = this.#state
    this.#take = new TakeBuffer(channels === 'both' ? inputChannels : 1, this.#input.sampleRate)
    this.#set({ status: 'recording', seconds: 0, clipped: false })
  }

  async stop(): Promise<void> {
    if (this.#state.status !== 'recording' || !this.#input) return
    const turn = this.#turn
    this.#set({ status: 'stopping' })
    await this.#input.flush()
    // The last samples may have filled the take, or the input gone, and so finished it already.
    if (turn === this.#turn) this.#finish('stopped')
  }

  /** Lets the input go and forgets any take not finished. It can be opened again. */
  close() {
    this.#release()
    this.#take = null
    this.#set(START)
  }

  #set(change: Partial<RecorderState>) {
    this.#state = { ...this.#state, ...change }
    for (const listener of this.#listeners) listener()
  }

  #release() {
    this.#turn++
    this.#unwatch?.()
    this.#unwatch = null
    this.#input?.close()
    this.#input = null
    this.#levels = []
  }

  #fail(error: RecordErrorCode) {
    this.#release()
    this.#set({ status: 'off', error, clipped: false })
  }

  #hear(heard: Float32Array[]) {
    if (!this.#input) return
    const { channels, clipped } = this.#state
    const only = channels === 'both' || heard.length === 1 ? null : channels
    const chunk = only ? [heard[only === 'left' ? 0 : 1]] : heard
    const lasts = chunk[0].length / this.#input.sampleRate
    this.#levels = meterLevels(this.#levels, chunk, lasts)

    const clips = isClipped(chunk)
    this.#sinceClip = clips ? 0 : this.#sinceClip + lasts
    // In a take the warning stays: the damage is in the recording.
    const warn = clips || (clipped && (this.#take !== null || this.#sinceClip < CLIP_HOLD_SECONDS))
    if (warn !== clipped) this.#set({ clipped: warn })

    if (!this.#take) return
    this.#take.append(chunk)
    const seconds = Math.floor(this.#take.seconds)
    if (seconds !== this.#state.seconds) this.#set({ seconds })
    if (this.#take.full) this.#finish('limit')
  }

  #ended() {
    if (this.#take) this.#finish('disconnected')
    else this.#fail('disconnected')
  }

  #finish(ended: FinishedTake['ended']) {
    const take = this.#take
    this.#take = null
    if (!take || take.frames === 0) {
      this.#fail(ended === 'disconnected' ? 'disconnected' : 'empty')
      return
    }
    this.#release()
    let wav: Uint8Array
    try {
      wav = take.toWav()
    } catch {
      // Out of memory, on the longest takes: say so rather than seem to have finished.
      this.#fail('failed')
      return
    }
    this.#set({ status: 'off' })
    this.#onTake({ wav, ended })
  }

  /** Not every browser and driver ends the track when an input is unplugged, so the list is read. */
  async #devicesChanged() {
    const turn = this.#turn
    const inputs = await this.#source.list().catch(() => null)
    if (turn !== this.#turn || !inputs) return
    this.#set({ inputs })
    // A browser that doesn't name the open input can't say it's missing either.
    const id = this.#input?.id
    if (id && !inputs.some((input) => input.id === id)) this.#ended()
  }
}
