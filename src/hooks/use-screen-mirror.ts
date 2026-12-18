/**
 * The MD-7's screen, live over SysEx, while mounted (sysex-sync.md §7). It talks only over USB, and
 * only once MIDI access has been granted, so it never prompts. Firmware that can say what it draws
 * gives a `tree` to render; otherwise tiles are painted straight onto a canvas, which can come and
 * go. Both at most once a frame.
 */
import { useCallback, useEffect, useRef, useState } from 'react'

import type { MonitorState } from '@/hooks/use-monitor'
import { useDevice } from '@/lib/device/device-provider'
import { toDeviceErrorCode, type DeviceErrorCode } from '@/lib/device/errors'
import { findMd7Inputs } from '@/lib/midi/detect'
import type { MidiInputInfo } from '@/lib/midi/midi-access'
import { createScreenMirror, type Area, type MirrorStats } from '@/lib/screen/mirror'
import { paintRgb565, unionArea } from '@/lib/screen/paint'
import type { ScreenState } from '@/lib/screen/state'
import { SCREEN_HEIGHT, SCREEN_WIDTH, type ScreenTree } from '@/lib/screen/tree'
import type { Md7Session } from '@/lib/sysex/session'
import { shareMd7 } from '@/lib/sysex/shared'

type MirrorStatus =
  /** MIDI access hasn't been granted. */
  | 'midi'
  | 'no-md7'
  | 'connecting'
  | 'unsupported'
  | 'failed'
  /** Subscribed, waiting for the first whole screen. */
  | 'loading'
  | 'ready'

interface Link {
  status: 'connecting' | 'unsupported' | 'failed' | 'loading' | 'ready'
  error: DeviceErrorCode | null
  state: ScreenState | null
  /** Whether the MD-7 sends pictures as well as text. */
  tiles: boolean
  /** What the screen draws, when the MD-7 sends that instead of pixels. */
  tree: ScreenTree | null
  /** The mirror's counters, at most a second old. */
  stats: MirrorStats | null
}

const connecting = (): Link => ({
  status: 'connecting',
  error: null,
  state: null,
  tiles: false,
  tree: null,
  stats: null,
})

/** Only the USB port: the MD-7 sends its screen to USB hosts alone. */
const usbPort = (ports: readonly MidiInputInfo[]) =>
  findMd7Inputs(ports).find((port) => port.transport === 'usb' && port.input.state === 'connected')
    ?.input.id

const WHOLE: Area = { x: 0, y: 0, width: SCREEN_WIDTH, height: SCREEN_HEIGHT }

export function useScreenMirror(monitor: MonitorState) {
  const device = useDevice()
  const inputId = monitor.access === 'ready' ? usbPort(monitor.inputs) : undefined
  const [link, setLink] = useState(connecting)
  const [attempt, setAttempt] = useState(0)
  const canvas = useRef<HTMLCanvasElement | null>(null)
  const repaint = useRef(() => {})
  const connected = useRef<Md7Session | null>(null)

  useEffect(() => {
    setLink(connecting())
    if (inputId === undefined) return
    let live = true
    let release = () => {}
    let stop = () => Promise.resolve()
    let frame = 0
    let dirty: Area | null = null
    let tree: ScreenTree | null = null
    let image: ImageData | null = null
    let counted = -Infinity
    const change = (next: Partial<Link>) => {
      if (live) setLink((current) => ({ ...current, ...next }))
    }
    void (async () => {
      const midi = await device.requestMidi()
      const outputId = usbPort(midi.outputs())
      if (!live) return
      if (outputId === undefined) {
        change({ status: 'failed', error: 'device.not-connected' })
        return
      }
      const handle = shareMd7(midi, inputId, outputId)
      release = handle.release
      // Firmware from before SysEx doesn't answer `HELLO` at all.
      const session = await handle.session.catch((error: unknown) => {
        if (toDeviceErrorCode(error) !== 'device.timeout') throw error
        return null
      })
      if (!live) return
      if (!session) {
        change({ status: 'unsupported' })
        return
      }
      const offered = () =>
        session.device.capabilities.screenState || session.device.capabilities.screenTiles
      // Just after power-on Board C can leave out what it learns from Board A.
      if (!offered()) await session.refresh()
      if (!live) return
      if (!offered()) {
        change({ status: 'unsupported' })
        return
      }
      connected.current = session
      const paint = () => {
        frame = 0
        if (live && tree) {
          change({ status: 'ready', tree, stats: { ...mirror.stats } })
          tree = null
          return
        }
        if (!live || !dirty) return
        const now = performance.now()
        if (mirror.whole && now - counted > 1000) {
          counted = now
          change({ status: 'ready', stats: { ...mirror.stats } })
        }
        // A canvas that arrives later is painted whole.
        const context = canvas.current?.getContext('2d')
        if (!context) return
        image ??= context.createImageData(SCREEN_WIDTH, SCREEN_HEIGHT)
        paintRgb565(mirror.pixels, image.data, dirty)
        context.putImageData(image, 0, 0, dirty.x, dirty.y, dirty.width, dirty.height)
        dirty = null
      }
      repaint.current = () => {
        dirty = WHOLE
        frame ||= requestAnimationFrame(paint)
      }
      const mirror = createScreenMirror(session, {
        onDraw(area) {
          dirty = unionArea(dirty, area)
          frame ||= requestAnimationFrame(paint)
        },
        objects: true,
        onTree(next) {
          tree = next
          frame ||= requestAnimationFrame(paint)
        },
        onPixels() {
          tree = null
          change({ tree: null })
        },
        onState: (state) => change({ state }),
        onLost: () => change({ status: 'failed', error: 'device.disconnected' }),
      })
      stop = () => mirror.stop()
      await mirror.start()
      // Text alone is whole at once.
      change({ status: mirror.tiles && !mirror.whole ? 'loading' : 'ready', tiles: mirror.tiles })
    })().catch((error: unknown) => {
      change({ status: 'failed', error: toDeviceErrorCode(error) })
    })
    return () => {
      live = false
      connected.current = null
      repaint.current = () => {}
      cancelAnimationFrame(frame)
      void stop().finally(() => release())
    }
  }, [device, inputId, attempt])

  const status: MirrorStatus =
    monitor.access !== 'ready' ? 'midi' : inputId === undefined ? 'no-md7' : link.status

  return {
    status,
    error: link.error,
    state: link.state,
    /** Whether there is a picture: `tree`, or pixels for the canvas given to `canvasRef`. */
    tiles: link.tiles,
    tree: link.tree,
    /** The running mirror's counters, for measuring it on a unit. */
    stats: link.stats,
    canvasRef: useCallback((element: HTMLCanvasElement | null) => {
      canvas.current = element
      if (element) repaint.current()
    }, []),
    /** Switches the MD-7 to a mode, by its number. Says what went wrong, or `null`. */
    switchMode: useCallback(async (mode: number): Promise<DeviceErrorCode | null> => {
      try {
        if (!connected.current) return 'device.not-connected'
        await connected.current.modeSet(mode)
        return null
      } catch (error) {
        return toDeviceErrorCode(error)
      }
    }, []),
    retry: useCallback(() => setAttempt((count) => count + 1), []),
  }
}
