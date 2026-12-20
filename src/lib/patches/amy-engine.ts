/**
 * Loads AMY from `public/amy/` and starts its audio. Nothing here runs until the first Play: the
 * engine's two files are fetched then, and never on page load.
 *
 * `amy.js` is Emscripten's glue, built by `scripts/build-amy.sh`. It is loaded as a classic script,
 * which sets the `amyModule` factory as a global and tells it where its own file is, as it loads
 * itself again into the Audio Worklet.
 */
import { PatchSynthError, type AmyEngine } from './synth'

/** Named for the AMY commit it was built from. */
const FOLDER = '/amy/9c739c7/'
/** How long audio may take to start. It usually takes a few tens of milliseconds. */
const START_MS = 3000
const POLL_MS = 50

/** The part of Emscripten's module this file calls. */
interface AmyModule {
  cwrap(
    name: string,
    returns: 'number' | null,
    args: readonly 'string'[],
    options?: { async: boolean },
  ): (...args: string[]) => unknown
}

type AmyFactory = (options: { locateFile: (file: string) => string }) => Promise<AmyModule>

/** What loading needs from the browser, so tests can stand in for it. */
export interface AmyHost {
  readonly isolated: boolean
  loadFactory(url: string): Promise<AmyFactory>
  wait(ms: number): Promise<void>
  /** Listens in on whatever `start` connects to the speakers. */
  tap(start: () => Promise<void>): Promise<AmyEngine['readOutput']>
}

/**
 * AMY connects its own node to the speakers and keeps it to itself, so `connect` is watched while
 * its audio starts, and an analyser put beside the speakers.
 */
async function tapOutput(start: () => Promise<void>): Promise<AmyEngine['readOutput']> {
  let analyser: AnalyserNode | null = null
  const { prototype } = AudioNode
  // Called below on the node it was asked of.
  // oxlint-disable-next-line typescript/unbound-method
  const { connect } = prototype
  prototype.connect = function (this: AudioNode, ...args: unknown[]) {
    const [destination] = args
    if (destination instanceof AudioDestinationNode && !analyser) {
      analyser = new AnalyserNode(this.context, { fftSize: 2048 })
      Reflect.apply(connect, this, [analyser])
    }
    return Reflect.apply(connect, this, args)
  } as typeof connect
  try {
    await start()
  } finally {
    prototype.connect = connect
  }
  return (into) => {
    analyser?.getFloatTimeDomainData(into)
    return analyser !== null
  }
}

function loadScript(url: string): Promise<AmyFactory> {
  return new Promise((resolve, reject) => {
    const script = document.createElement('script')
    script.src = url
    script.addEventListener('load', () => {
      const { amyModule } = globalThis as { amyModule?: AmyFactory }
      if (amyModule) resolve(amyModule)
      else reject(new Error('amy.js defines no amyModule'))
    })
    script.addEventListener('error', () => {
      script.remove()
      reject(new Error('amy.js did not load'))
    })
    document.head.append(script)
  })
}

const browserHost: AmyHost = {
  get isolated() {
    // Missing in some environments, such as jsdom.
    return Boolean(globalThis.crossOriginIsolated)
  },
  loadFactory: loadScript,
  wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  tap: tapOutput,
}

/** Loads the engine and starts audio. Rejects with a `PatchSynthError`. Call from a user gesture. */
export async function loadAmyEngine(host: AmyHost = browserHost): Promise<AmyEngine> {
  if (!host.isolated) throw new PatchSynthError('synth.not-isolated')

  let amy: AmyModule
  try {
    const factory = await host.loadFactory(`${FOLDER}amy.js`)
    amy = await factory({ locateFile: (file) => FOLDER + file })
  } catch (cause) {
    throw new PatchSynthError('synth.load-failed', { cause })
  }

  try {
    const send = amy.cwrap('amy_add_message', null, ['string'])
    const clock = amy.cwrap('amy_sysclock', 'number', [])
    // Without AMY's default synths and start-up bleep: the preview loads the one synth it plays.
    amy.cwrap('amy_start_web_no_synths', null, [])()
    const startAudio = amy.cwrap('amy_live_start_web', null, [], { async: true })
    const readOutput = await host.tap(async () => {
      await Promise.race([startAudio(), host.wait(START_MS)])
      // AMY's clock counts the samples it has rendered, so it moves only once audio is running.
      for (let waited = 0; clock() === 0; waited += POLL_MS) {
        if (waited >= START_MS) throw new Error('audio did not start')
        await host.wait(POLL_MS)
      }
    })
    return { send: (message) => void send(message), readOutput }
  } catch (cause) {
    throw new PatchSynthError('synth.start-failed', { cause })
  }
}
