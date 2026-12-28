/**
 * Changes to a Library sample that depend on what it already holds, such as adding a tag or setting
 * its tempo and keeping its key. `SampleLibrary.update` replaces a whole field, so two of these made
 * at once could both read the old value and the second would undo the first.
 */
import type { LibrarySample, SampleChanges, SampleLibrary } from './types'

/** The last change queued on each library. It never rejects. */
const queues = new WeakMap<SampleLibrary, Promise<unknown>>()

/**
 * Reads a sample and saves what `change` makes of it, once every change queued before it is done.
 * `change` returns null to leave the sample alone. Resolves to the changed sample, or undefined if
 * it was left alone or has gone.
 *
 * The queue covers this tab only: two tabs changing the same field at once can still collide.
 */
export function changeSample(
  library: SampleLibrary,
  id: string,
  change: (sample: LibrarySample) => SampleChanges | null,
): Promise<LibrarySample | undefined> {
  const run = async () => {
    const sample = await library.get(id)
    const changes = sample && change(sample)
    return changes ? library.update(id, changes) : undefined
  }
  const result = (queues.get(library) ?? Promise.resolve()).then(run)
  queues.set(
    library,
    result.catch(() => undefined),
  )
  return result
}
