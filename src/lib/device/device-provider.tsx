import { Suspense, createContext, use, useState, type ReactNode } from 'react'

import { loadDevice } from './load-device'
import type { Device } from './types'

const DeviceContext = createContext<Device | null>(null)

interface DeviceProviderProps {
  /**
   * The device to use. Tests pass one directly; the app leaves it out, and the provider picks the
   * real device or the emulator from the URL (`loadDevice`).
   */
  device?: Device | Promise<Device>
  /** Shown while the emulator chunk loads. */
  fallback?: ReactNode
  children?: ReactNode
}

function ResolvedDevice({
  device,
  children,
}: {
  device: Device | Promise<Device>
  children?: ReactNode
}) {
  // A failed load throws here, for the nearest error boundary.
  const value = device instanceof Promise ? use(device) : device
  return <DeviceContext value={value}>{children}</DeviceContext>
}

/** Supplies every browser adapter to the hooks below it. */
export function DeviceProvider({ device, fallback = null, children }: DeviceProviderProps) {
  const [resolved] = useState(() => device ?? loadDevice())
  return (
    <Suspense fallback={fallback}>
      <ResolvedDevice device={resolved}>{children}</ResolvedDevice>
    </Suspense>
  )
}

/** The device from the nearest `DeviceProvider`. */
export function useDevice(): Device {
  const device = use(DeviceContext)
  if (!device) throw new Error('useDevice() needs a <DeviceProvider> above it')
  return device
}
