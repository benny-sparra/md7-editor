import { unzipSync, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'

import { BACKUP_LIMITS, BackupError } from './backup-errors'
import { listStoredZip, readStoredEntry, StoredZipWriter } from './stored-zip'

const bytesOf = (text: string) => new TextEncoder().encode(text)
const blobOf = (bytes: Uint8Array) => new Blob([bytes.slice()])

async function zipOf(files: Record<string, string>): Promise<Uint8Array> {
  const zip = new StoredZipWriter()
  for (const [path, text] of Object.entries(files)) zip.add(path, bytesOf(text))
  return new Uint8Array(await zip.finish().arrayBuffer())
}

/** The code of the `BackupError` that `promise` fails with. */
const codeOf = (promise: Promise<unknown>) =>
  promise.then(
    () => 'nothing refused',
    (error: unknown) => (error instanceof BackupError ? error.code : error),
  )

/** Where `signature` starts, counting from the `nth`. */
function find(bytes: Uint8Array, signature: number, nth = 0): number {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  for (let at = 0; at + 4 <= bytes.length; at++) {
    if (view.getUint32(at, true) === signature && nth-- === 0) return at
  }
  throw new Error('not in the zip')
}

const DIRECTORY = 0x02014b50
const END = 0x06054b50

/** A zip of two files with one field of its directory or end record changed. */
async function changed(signature: number, change: (view: DataView, at: number) => void, nth = 0) {
  const bytes = await zipOf({ 'a.txt': 'first', 'b.txt': 'second' })
  change(new DataView(bytes.buffer), find(bytes, signature, nth))
  return blobOf(bytes)
}

describe('stored zips', () => {
  it('reads back what it writes, and so does another zip reader', async () => {
    const bytes = await zipOf({ 'a.txt': 'first', 'folder/b.txt': 'second', empty: '' })
    const file = blobOf(bytes)
    const entries = await listStoredZip(file)
    expect([...entries.keys()]).toEqual(['a.txt', 'folder/b.txt', 'empty'])
    const second = await readStoredEntry(file, entries.get('folder/b.txt')!)
    expect(new TextDecoder().decode(second)).toBe('second')
    expect(await readStoredEntry(file, entries.get('empty')!)).toHaveLength(0)
    expect(new TextDecoder().decode(unzipSync(bytes)['folder/b.txt'])).toBe('second')
  })

  it('reads a zip64 directory, as a zip of more than 65,535 entries has', async () => {
    const zip = new StoredZipWriter()
    for (let index = 0; index < 65_600; index++) zip.add(`f${index}`, new Uint8Array([index & 255]))
    const file = zip.finish()
    const entries = await listStoredZip(file)
    expect(entries.size).toBe(65_600)
    expect(await readStoredEntry(file, entries.get('f65599')!)).toEqual(
      new Uint8Array([65_599 & 255]),
    )
    // Writing that many entries takes seconds on a busy machine.
  }, 30_000)

  it('refuses what is not a zip', async () => {
    expect(await codeOf(listStoredZip(new Blob([])))).toBe('not-a-backup')
    expect(await codeOf(listStoredZip(new Blob(['not a zip, however long it goes on'])))).toBe(
      'not-a-backup',
    )
    const bytes = await zipOf({ 'a.txt': 'first' })
    expect(await codeOf(listStoredZip(blobOf(bytes.slice(0, -5))))).toBe('not-a-backup')
  })

  it('marks a compressed entry, and will not read it', async () => {
    const file = blobOf(zipSync({ 'a.txt': [bytesOf('a'.repeat(500)), { level: 9 }] }))
    const entry = (await listStoredZip(file)).get('a.txt')!
    expect(entry.stored).toBe(false)
    expect(await codeOf(readStoredEntry(file, entry))).toBe('repacked')
  })

  it.each(['../a.txt', '/a.txt', 'C:\\a.txt', 'a/../../b', 'nul\0'])(
    'refuses the path %j',
    async (path) => {
      expect(await codeOf(listStoredZip(blobOf(await zipOf({ [path]: 'x' }))))).toBe('damaged')
    },
  )

  it('refuses a repeated path', async () => {
    expect(await codeOf(listStoredZip(blobOf(await zipOf({ 'a/b': 'x', 'a//b': 'y' }))))).toBe(
      'damaged',
    )
  })

  it('refuses a directory over the limits before reading it', async () => {
    const file = blobOf(await zipOf({ a: 'x', b: 'y' }))
    expect(await codeOf(listStoredZip(file, { ...BACKUP_LIMITS, entries: 1 }))).toBe('too-large')
    expect(await codeOf(listStoredZip(file, { ...BACKUP_LIMITS, directoryBytes: 10 }))).toBe(
      'too-large',
    )
  })

  it.each<[string, number, number, (view: DataView, at: number) => void]>([
    ['more entries than it has', END, 0, (view, at) => view.setUint16(at + 10, 9, true)],
    ['a directory past the end', END, 0, (view, at) => view.setUint32(at + 16, 9_999, true)],
    ['a directory longer than the file', END, 0, (view, at) => view.setUint32(at + 12, 9e6, true)],
    ['an entry past the end', DIRECTORY, 1, (view, at) => view.setUint32(at + 42, 9_999, true)],
    [
      'an entry larger than the file',
      DIRECTORY,
      0,
      (view, at) => {
        view.setUint32(at + 20, 9e6, true)
        view.setUint32(at + 24, 9e6, true)
      },
    ],
    ['two sizes for one entry', DIRECTORY, 0, (view, at) => view.setUint32(at + 24, 1, true)],
    ['two entries in one place', DIRECTORY, 1, (view, at) => view.setUint32(at + 42, 0, true)],
    [
      'a name longer than the directory',
      DIRECTORY,
      1,
      (view, at) => view.setUint16(at + 28, 999, true),
    ],
    [
      'zip64 sizes it does not give',
      DIRECTORY,
      0,
      (view, at) => view.setUint32(at + 20, 0xffffffff, true),
    ],
  ])('refuses a directory that claims %s', async (_name, signature, nth, change) => {
    expect(await codeOf(listStoredZip(await changed(signature, change, nth)))).toBe('damaged')
  })

  it('refuses an entry whose bytes have changed', async () => {
    const bytes = await zipOf({ 'a.txt': 'first' })
    bytes[35] ^= 1
    const file = blobOf(bytes)
    const entry = (await listStoredZip(file)).get('a.txt')!
    expect(await codeOf(readStoredEntry(file, entry))).toBe('damaged')
  })
})
