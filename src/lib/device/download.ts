/** Offers `bytes` to the user as a download, through a temporary object URL. */
export function downloadFile(bytes: Uint8Array | Blob, fileName: string, type: string) {
  const file = bytes instanceof Blob ? bytes : new Blob([bytes.slice().buffer], { type })
  const url = URL.createObjectURL(file)
  const link = document.createElement('a')
  link.href = url
  link.download = fileName
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 0)
}
