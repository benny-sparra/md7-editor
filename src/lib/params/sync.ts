/**
 * Keeps pages of parameters in step with the MD-7 (docs/plan/sysex-sync.md §6): a dump to start,
 * `PARAM_CHANGED` notices to follow, and changes made here sent one at a time per parameter, the
 * latest value winning. Everything the device says is untrusted: unknown ids are dropped and values
 * clamped to the parameter's range.
 */
import { SessionError, type Md7Session, type SessionErrorCode } from '@/lib/sysex/session'
import { LOOPER_PARAMS, SETTINGS_PARAMS, SOUND_PARAMS } from './definitions'
import type { ParamDef } from './types'

type ParamProblem =
  /** The MD-7 answered with another value: it won't change this one just now. */
  { code: 'kept'; id: string; value: number } | { code: SessionErrorCode; id: string }

export interface ParamSnapshot {
  /** By `ParamDef.id`; a parameter the MD-7 didn't report has no entry. */
  values: ReadonlyMap<string, number>
  /** The last change that didn't take, until the next one. */
  problem: ParamProblem | null
}

export interface ParamSyncOptions {
  /** Tries again while the MD-7 says it is busy. */
  busyRetries?: number
  busyDelayMs?: number
}

type Session = Pick<Md7Session, 'paramDump' | 'paramSet' | 'on'>

const clamp = (def: ParamDef, value: number) => Math.min(def.max, Math.max(def.min, value))
const codeOf = (error: unknown): SessionErrorCode => {
  if (error instanceof SessionError) return error.code
  throw error
}

export function createParamSync(
  session: Session,
  pages: readonly number[],
  onChange: (snapshot: ParamSnapshot) => void,
  { busyRetries = 10, busyDelayMs = 300 }: ParamSyncOptions = {},
) {
  const key = (page: number, id: number) => page * 128 + id
  const defs = new Map(
    [...SOUND_PARAMS, ...SETTINGS_PARAMS, ...LOOPER_PARAMS]
      .filter((def) => def.address && pages.includes(def.address.page))
      .map((def) => [key(def.address!.page, def.address!.id), def]),
  )
  /** What the MD-7 last said. */
  const confirmed = new Map<string, number>()
  /** What was asked for here and not yet answered. */
  const pending = new Map<string, number>()
  const sending = new Map<string, Promise<void>>()
  let problem: ParamProblem | null = null
  let stopped = false
  let bent = false
  let detach = () => {}

  const publish = () => {
    if (!stopped) onChange({ values: new Map([...confirmed, ...pending]), problem })
  }

  /** `attempt` again while the MD-7 is busy: taking a card, or slow to answer. */
  async function unlessBusy<T>(attempt: () => Promise<T>): Promise<T> {
    for (let tries = 0; ; tries++) {
      try {
        return await attempt()
      } catch (error) {
        if (codeOf(error) !== 'busy' || tries >= busyRetries) throw error
        await new Promise((resolve) => setTimeout(resolve, busyDelayMs))
      }
    }
  }

  async function send(def: ParamDef): Promise<void> {
    const { id } = def
    while (pending.has(id)) {
      let asked = pending.get(id)!
      try {
        const reply = await unlessBusy(() => {
          // A newer value may have arrived while waiting.
          asked = pending.get(id)!
          return session.paramSet(def.address!.page, def.address!.id, asked)
        })
        const value = clamp(def, reply.value)
        confirmed.set(id, value)
        if (pending.get(id) !== asked) continue
        pending.delete(id)
        if (value !== asked) problem = { code: 'kept', id, value }
      } catch (error) {
        const code = codeOf(error)
        pending.delete(id)
        problem = { code, id }
      }
      publish()
    }
    sending.delete(id)
  }

  return {
    /**
     * Reads the pages, then follows them. Resolves to whether all of them are in this firmware;
     * what isn't has no values. Rejects with a `SessionError`.
     */
    async start(): Promise<boolean> {
      let complete = true
      // Listening first, so nothing turned while the dump travels is missed.
      detach = session.on((event) => {
        if (event.type !== 'paramChanged') return
        const def = defs.get(key(event.page, event.id))
        // A change on its way from here is newer than the notice.
        if (!def || pending.has(def.id)) return
        confirmed.set(def.id, clamp(def, event.value))
        publish()
      })
      for (const page of pages) {
        const entries = await unlessBusy(() => session.paramDump(page)).catch((error: unknown) => {
          if (codeOf(error) !== 'not-found') throw error
          complete = false
          return []
        })
        for (const { id, value } of entries) {
          const def = defs.get(key(page, id))
          if (def) confirmed.set(def.id, clamp(def, value))
        }
      }
      publish()
      return complete
    },

    set(def: ParamDef, value: number): void {
      if (stopped || !confirmed.has(def.id)) return
      const next = clamp(def, Math.round(value))
      if (def.id === 'bend') bent = next !== 0
      problem = null
      pending.set(def.id, next)
      publish()
      if (!sending.has(def.id)) sending.set(def.id, send(def))
    },

    /** Stops following. A pitch bend made here is centred first: it has no spring. */
    async stop(): Promise<void> {
      const bend = [...defs.values()].find((def) => def.id === 'bend')
      if (bent && bend) this.set(bend, 0)
      stopped = true
      detach()
      await Promise.allSettled(sending.values())
    },
  }
}

export type ParamSync = ReturnType<typeof createParamSync>
