/**
 * The `AudioWorklet` behind Record: batches the input's samples and posts them to the page
 * (docs/plan/recording.md §3). Plain JavaScript, because the browser loads this file as it is, by
 * its own address: `browser-inputs.ts` imports only the URL. Its output is silence.
 */
const CHUNK_FRAMES = 1024
/** Web Audio's block, for a block that arrives with no input. */
const QUANTUM_FRAMES = 128

class CaptureProcessor extends AudioWorkletProcessor {
  constructor(options) {
    super()
    this.count = options.processorOptions.channels
    this.begin()
    // The page asks for what's left when a take stops, and is told once it has it all.
    // oxlint-disable-next-line unicorn/prefer-add-event-listener -- Setting it also starts the port.
    this.port.onmessage = () => {
      this.send()
      // oxlint-disable-next-line unicorn/require-post-message-target-origin -- A port has none.
      this.port.postMessage({ type: 'flushed' })
    }
  }

  begin() {
    this.channels = Array.from({ length: this.count }, () => new Float32Array(CHUNK_FRAMES))
    this.filled = 0
  }

  send() {
    if (this.filled === 0) return
    const channels =
      this.filled === CHUNK_FRAMES
        ? this.channels
        : this.channels.map((channel) => channel.slice(0, this.filled))
    this.port.postMessage(
      { type: 'chunk', channels },
      channels.map((channel) => channel.buffer),
    )
    this.begin()
  }

  process([input]) {
    const frames = input[0]?.length ?? QUANTUM_FRAMES
    for (let done = 0; done < frames;) {
      const take = Math.min(frames - done, CHUNK_FRAMES - this.filled)
      // A channel the input leaves out stays silent, so the take keeps its length.
      this.channels.forEach((channel, index) => {
        if (input[index]) channel.set(input[index].subarray(done, done + take), this.filled)
      })
      done += take
      this.filled += take
      if (this.filled === CHUNK_FRAMES) this.send()
    }
    return true
  }
}

registerProcessor('md7-capture', CaptureProcessor)
