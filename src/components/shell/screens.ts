/**
 * The screens and floating windows, each its own chunk, so the main chunk stays small. The first
 * screen's chunk is asked for along with the app (`preloadScreen`), so it draws at once instead of
 * after a loading state. The rest load when first visited.
 */
import { createElement, lazy, useState, type ComponentType } from 'react'

import type { Route } from './route'

/** A component in its own chunk, which draws straight away once `preload` has finished. */
function chunk<Props extends object>(load: () => Promise<ComponentType<Props>>) {
  let loaded: ComponentType<Props> | undefined
  const Lazy = lazy(async () => ({ default: await load() }))
  function Chunk(props: Props) {
    // Chosen once: a change of component would throw away the screen's state.
    const [Loaded] = useState<ComponentType<Props>>(() => loaded ?? (Lazy as ComponentType<Props>))
    return createElement(Loaded, props)
  }
  return Object.assign(Chunk, {
    preload: async () => {
      loaded = await load()
    },
  })
}

export const SetsScreen = chunk(() =>
  import('@/components/sets/sets-screen').then((m) => m.SetsScreen),
)
export const SamplesScreen = chunk(() =>
  import('@/components/samples/samples-screen').then((m) => m.SamplesScreen),
)
export const KitScreen = chunk(() => import('@/components/kit/kit-screen').then((m) => m.KitScreen))
export const PatchesScreen = chunk(() =>
  import('@/components/patches/patches-screen').then((m) => m.PatchesScreen),
)
export const ParamsScreen = chunk(() =>
  import('@/components/params/params-screen').then((m) => m.ParamsScreen),
)
export const GatedScreen = chunk(() =>
  import('@/components/gated/gated-screen').then((m) => m.GatedScreen),
)
/** The Import dialog the Samples and Pads screens share, loaded with the first of them visited. */
export const ImportScope = chunk(() =>
  import('@/components/samples/import-dialog').then((m) => m.ImportScope),
)
export const ScreenMirrorWindow = chunk(() =>
  import('@/components/screen/screen-mirror-window').then((m) => m.ScreenMirrorWindow),
)
export const SoundDesignWindow = chunk(() =>
  import('@/components/patches/sound-design').then((m) => m.SoundDesignWindow),
)

/** What each screen needs before it can draw. The old addresses go by the screen they lead to. */
const SCREEN_CHUNKS: Record<Route, readonly { preload: () => Promise<void> }[]> = {
  home: [SetsScreen],
  card: [SetsScreen],
  samples: [ImportScope, SamplesScreen],
  kit: [ImportScope, KitScreen],
  monitor: [ImportScope, KitScreen],
  patches: [PatchesScreen],
  sound: [PatchesScreen, SoundDesignWindow],
  effects: [GatedScreen],
  settings: [ParamsScreen],
}

/** Loads what `route` needs. A failure is left for the screen to meet, and say, as it draws. */
export async function preloadScreen(route: Route): Promise<void> {
  await Promise.allSettled(SCREEN_CHUNKS[route].map((part) => part.preload()))
}
