/** Offers `bytes` to the user as a download, through a temporary object URL. */
export function downloadFile(bytes: Uint8Array | Blob, fileName: string, type: string) {
  // `Blob` copies just the view it is given, so copying first would hold an export's bytes twice
  // more. The cast is for the types only: none of these views sits on a `SharedArrayBuffer`.
  const file =
    bytes instanceof Blob ? bytes : new Blob([bytes as Uint8Array<ArrayBuffer>], { type })
  const url = URL.createObjectURL(file)
  const link = document.createElement('a')
  link.href = url
  link.download = fileName
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 0)
}
