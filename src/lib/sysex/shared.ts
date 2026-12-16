/**
 * One session per MD-7 connection, shared by everything that talks to it: two sessions on one
 * port would read each other's replies. The last holder to let go closes it.
 */
import type { MidiAccess } from '@/lib/midi/midi-access'
import { connectMd7, type Md7Session } from './session'
import { midiTransport } from './transport'

interface Shared {
  session: Promise<Md7Session>
  holders: number
}

const open = new WeakMap<MidiAccess, Map<string, Shared>>()

export interface Md7Handle {
  readonly session: Promise<Md7Session>
  /** Lets go of the session. Safe to call twice. */
  readonly release: () => void
}

export function shareMd7(midi: MidiAccess, inputId: string, outputId: string): Md7Handle {
  const key = JSON.stringify([inputId, outputId])
  const sessions = open.get(midi) ?? new Map<string, Shared>()
  open.set(midi, sessions)
  let shared = sessions.get(key)
  if (!shared) {
    const created: Shared = {
      session: connectMd7(midiTransport(midi, inputId, outputId)),
      holders: 0,
    }
    // A session that failed or lost its device is no use to the next to ask.
    const forget = () => {
      if (sessions.get(key) === created) sessions.delete(key)
    }
    created.session
      .then((session) => session.on((event) => event.type === 'disconnected' && forget()))
      .catch(forget)
    sessions.set(key, created)
    shared = created
  }
  const held = shared
  held.holders++
  let released = false
  return {
    session: held.session,
    release() {
      if (released) return
      released = true
      if (--held.holders > 0) return
      if (sessions.get(key) === held) sessions.delete(key)
      // A session that never opened has nothing to close.
      held.session.then((session) => session.close()).catch(() => undefined)
    },
  }
}
