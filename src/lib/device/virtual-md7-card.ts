/**
 * Gives a virtual MD-7 an SD card it answers SysEx about, so the emulator and tests can sync a
 * set over "USB" with no hardware. The card is the fake device from `fake-md7.ts`: in memory,
 * following the spec's sync and write rules, with real SHA-256 so files match by content.
 */
import type { VirtualMd7Device } from '@/lib/midi/virtual-md7'
import { createFakeMd7, type FakeMd7, type FakeMd7Options } from '@/lib/sysex/fake-md7'
import { sha256Sync } from '@/lib/sysex/sha256'

export function giveCard(md7: VirtualMd7Device, options: FakeMd7Options = {}): FakeMd7 {
  const card = createFakeMd7({ hash: sha256Sync, strict: true, ...options })
  card.transport.subscribe(
    (bytes) => md7.emit(...bytes),
    () => undefined,
  )
  md7.receive = (bytes) => {
    try {
      card.transport.send(bytes)
    } catch {
      // A message the fake can't read is lost, as a device would drop it.
    }
  }
  return card
}
