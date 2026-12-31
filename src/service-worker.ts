/** The entry `scripts/offline.ts` bundles as `/sw.js`. */
import {
  removeOffline,
  serveOffline,
  type OfflineBuild,
  type WorkerScope,
} from '@/lib/offline/service-worker'

/** Filled in once the build's files are written; `null` in a build that takes the worker away. */
declare const OFFLINE_BUILD: OfflineBuild | null

const scope = globalThis as unknown as WorkerScope
const build = OFFLINE_BUILD
if (build) serveOffline(scope, build)
else removeOffline(scope)
