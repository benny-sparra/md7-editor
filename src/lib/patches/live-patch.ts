/**
 * Keeps the MD-7 playing a patch as it is in the editor, before it's saved to the card: each new
 * version goes to the device's memory, one at a time, the latest winning.
 */
import type { Md7Session } from '@/lib/sysex/session'

export interface LivePatch {
  /**
   * Has the MD-7 play `text`, AMY wire text, as factory patch `patch`. Resolves once it has the
   * latest version asked for; at once if it has that already.
   */
  play(patch: number, text: string): Promise<void>
}

/** `onFail` hears of an edit that didn't arrive or was refused; the MD-7 plays what it had. */
export function createLivePatch(
  session: Pick<Md7Session, 'patchEdit'>,
  onFail: () => void,
): LivePatch {
  type Version = { patch: number; text: string }
  let wanted: Version | null = null
  let sent: Version | null = null
  let running: Promise<void> | null = null

  const run = async () => {
    try {
      for (let next = wanted; next && next !== sent; next = wanted) {
        await session.patchEdit(next.patch, next.text)
        sent = next
      }
    } catch {
      onFail()
    } finally {
      running = null
    }
  }

  return {
    play(patch, text) {
      if (wanted?.patch !== patch || wanted.text !== text) wanted = { patch, text }
      if (wanted === sent) return Promise.resolve()
      running ??= run()
      return running
    },
  }
}
