import { createRealDevice } from './real-device'
import type { Device } from './types'

/**
 * Emulator mode: off by default, so the editor talks to a real MD-7; `?emulator=1` turns it on, in
 * every build.
 */
export function isEmulatorMode(search: string): boolean {
  return new URLSearchParams(search).get('emulator') === '1'
}

/** The device for this page: the emulator (loaded as its own chunk) or the real browser APIs. */
export async function loadDevice(search = globalThis.location?.search ?? ''): Promise<Device> {
  if (!isEmulatorMode(search)) return createRealDevice()
  const { createEmulatedDevice } = await import('./emulated-device')
  return createEmulatedDevice()
}
