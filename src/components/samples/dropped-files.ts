/** Reading the files out of a drop or a folder pick, for the import. */
import type { BundleSource } from '@/lib/workspace/sample-bundle'

/** `file`, with where it sat in a picked or dropped folder, so it can be tagged by folder. */
export function withPath(file: File, path: string): BundleSource {
  if (!path.includes('/')) return file
  return { name: file.name, type: file.type, path, arrayBuffer: () => file.arrayBuffer() }
}

/** Every file under a dropped folder, read through the entry API. */
async function filesIn(entry: FileSystemEntry): Promise<BundleSource[]> {
  if (entry.isFile) {
    return new Promise((resolve) =>
      (entry as FileSystemFileEntry).file(
        // `fullPath` starts at the drop, with a leading slash: `/Kits/808/kick.wav`.
        (file) => resolve([withPath(file, entry.fullPath.replace(/^\//, ''))]),
        () => resolve([]),
      ),
    )
  }
  if (!entry.isDirectory) return []
  const reader = (entry as FileSystemDirectoryEntry).createReader()
  const children: FileSystemEntry[] = []
  // A directory reader hands entries over in batches until it returns an empty one.
  for (;;) {
    const batch = await new Promise<FileSystemEntry[]>((resolve) =>
      reader.readEntries(resolve, () => resolve([])),
    )
    if (batch.length === 0) break
    children.push(...batch)
  }
  return (await Promise.all(children.map(filesIn))).flat()
}

/**
 * The files in a drop, walking into folders where the browser lets us. Call it from the drop
 * handler itself: the browser empties the transfer once the handler returns.
 */
export function droppedFiles(transfer: DataTransfer): Promise<BundleSource[]> {
  const entries = [...transfer.items]
    .map((item) => item.webkitGetAsEntry?.())
    .filter((entry): entry is FileSystemEntry => Boolean(entry))
  if (entries.length === 0) return Promise.resolve([...transfer.files])
  return Promise.all(entries.map(filesIn)).then((lists) => lists.flat())
}

/** Whether a drag carries files from the computer, rather than something from the page. */
export const carriesFiles = (transfer: DataTransfer) => transfer.types.includes('Files')
