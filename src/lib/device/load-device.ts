import { createRealDevice } from './real-device'
import type { Device } from './types'

/**
 * Emulator mode: `?emulator=1` turns it on (also in production builds, which Playwright tests),
 * `?emulator=0` turns it off, and without either it is on under the dev server.
 */
export function isEmulatorMode(search: string, dev: boolean): boolean {
  const flag = new URLSearchParams(search).get('emulator')
  if (flag === '1') return true
  if (flag === '0') return false
  return dev
}

/** The device for this page: the emulator (loaded as its own chunk) or the real browser APIs. */
export async function loadDevice(
  search = globalThis.location?.search ?? '',
  dev = import.meta.env.DEV,
): Promise<Device> {
  if (!isEmulatorMode(search, dev)) return createRealDevice()
  const { createEmulatedDevice } = await import('./emulated-device')
  return createEmulatedDevice()
}
