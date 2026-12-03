import { createRealDevice } from './real-device'
import type { Device } from './types'

/**
 * Emulator mode: on by default for now, in every build; `?emulator=0` turns it off for real
 * hardware and `?emulator=1` turns it back on.
 */
export function isEmulatorMode(search: string): boolean {
  return new URLSearchParams(search).get('emulator') !== '0'
}

/** The device for this page: the emulator (loaded as its own chunk) or the real browser APIs. */
export async function loadDevice(search = globalThis.location?.search ?? ''): Promise<Device> {
  if (!isEmulatorMode(search)) return createRealDevice()
  const { createEmulatedDevice } = await import('./emulated-device')
  return createEmulatedDevice()
}
