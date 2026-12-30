// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'

import { downloadFile } from './download'

afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
})

describe('downloadFile', () => {
  it('clicks a download link for an object URL, then revokes the URL', async () => {
    vi.useFakeTimers()
    let blob: Blob | undefined
    const create = vi.fn((value: Blob) => {
      blob = value
      return 'blob:backup'
    })
    const revoke = vi.fn()
    Object.assign(URL, { createObjectURL: create, revokeObjectURL: revoke })
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      expect(this.href).toBe('blob:backup')
      expect(this.download).toBe('MD7-backup.zip')
    })

    downloadFile(
      new Uint8Array([0, 1, 2, 3, 4]).subarray(1, 4),
      'MD7-backup.zip',
      'application/zip',
    )

    expect(click).toHaveBeenCalledTimes(1)
    expect(blob?.type).toBe('application/zip')
    expect([...new Uint8Array(await blob!.arrayBuffer())]).toEqual([1, 2, 3])
    expect(revoke).not.toHaveBeenCalled()
    vi.runAllTimers()
    expect(revoke).toHaveBeenCalledWith('blob:backup')
  })
})
