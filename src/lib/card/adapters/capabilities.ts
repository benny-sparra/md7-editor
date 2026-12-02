export interface CardSupport {
  /** `showDirectoryPicker`, needed to open a real card (Chromium browsers only). */
  picker: boolean
  /** The origin private file system, used for the demo card. */
  opfs: boolean
  /** `FileSystemFileHandle.move()`, which makes renames a single step. */
  move: boolean
}

/** What the browser offers for card access, so the UI can explain what's missing. */
export function cardSupport(scope: typeof globalThis = globalThis): CardSupport {
  const fileHandle = (scope as { FileSystemFileHandle?: { prototype: object } })
    .FileSystemFileHandle
  return {
    picker: typeof (scope as { showDirectoryPicker?: unknown }).showDirectoryPicker === 'function',
    opfs: typeof scope.navigator?.storage?.getDirectory === 'function',
    move: typeof (fileHandle?.prototype as { move?: unknown } | undefined)?.move === 'function',
  }
}
