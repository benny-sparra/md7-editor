import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import {
  FakeDirectoryHandle,
  FakeFileHandle,
  FakeFileSystem,
} from '@/lib/card/adapters/test/fake-fs-handle'
import { dx7FactoryVoice, dx7ToHex } from '@/lib/patches/dx7'
import { junoFactoryPatch, junoToHex } from '@/lib/patches/juno'
import { exportSetZip } from '@/lib/sets/export-zip'
import { starterContent } from '@/lib/sets/starter-set'
import type { SetRecord } from '@/lib/sets/types'
import { readWavInfo } from '@/lib/wav/read'
import { typicalSet, SET_FIXTURE_TIME } from '@/test/fixtures/sets'
import { makeWav, md7Wav } from '@/test/fixtures/wav'
import { LocalWorkspaceBackup, type LocalWorkspaceBackupOptions } from './backup'
import { BACKUP_LIMITS, BackupError } from './backup-errors'
import {
  audioPath,
  serialiseWorkspace,
  WORKSPACE_PATH,
  type WorkspaceContent,
} from './backup-format'
import { IdbCardSnapshotStore } from './card-snapshots'
import { openWorkspaceDb } from './db'
import { WorkspaceError } from './errors'
import { IdbPatchMetaStore } from './patch-meta'
import { IdbSampleFavouriteStore } from './sample-favourites'
import { OpfsIdbSampleLibrary } from './sample-library'
import { sha256Hex } from './samples-shared'
import { IdbSetStore } from './set-store'
import { StoredZipWriter } from './stored-zip'

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory()
})

const infoOf = (bytes: Uint8Array) => {
  const read = readWavInfo(bytes, bytes.length)
  if (read.status !== 'ok') throw new Error('not a WAV')
  return read.info
}

let made = 0

/** A browser's whole workspace, apart from any other's. */
function workspace(options: Omit<LocalWorkspaceBackupOptions, 'db' | 'root'> = {}) {
  const fs = new FakeFileSystem()
  const db = openWorkspaceDb({ name: `workspace-${++made}` })
  const now = () => SET_FIXTURE_TIME
  return {
    fs,
    db,
    library: new OpfsIdbSampleLibrary({ root: fs.root, db, storage: undefined, now }),
    sets: new IdbSetStore({ db, now }),
    patches: new IdbPatchMetaStore(db),
    favourites: new IdbSampleFavouriteStore(db),
    snapshots: new IdbCardSnapshotStore(db),
    backup: new LocalWorkspaceBackup({
      db,
      root: fs.root,
      storage: undefined,
      locks: undefined,
      now,
      ...options,
    }),
  }
}

type Workspace = ReturnType<typeof workspace>

/** Adds a sample as an import that converts a file does. */
function addSample(to: Workspace, frames: number, name = `Sample ${frames}`, tags: string[] = []) {
  const original = makeWav({ frames, bitsPerSample: 24 })
  const md7 = md7Wav(frames)
  return to.library.add({
    name,
    fileName: `${name}.WAV`,
    original,
    originalInfo: infoOf(original),
    mimeType: 'audio/wav',
    md7,
    md7Info: infoOf(md7),
    tags,
  })
}

/** Fills a workspace with one of everything it keeps. */
async function fill(to: Workspace) {
  const { set } = await typicalSet(to.library)
  await to.sets.put(set)
  await to.sets.put({
    ...set,
    name: 'Renamed',
    updatedAt: SET_FIXTURE_TIME + 5,
    applied: { cardLabel: 'MD7', at: SET_FIXTURE_TIME, manifestHash: 'a'.repeat(64) },
  })
  const loop = await addSample(to, 100, 'Loop', ['Drums', 'break'])
  await to.library.update(loop.id, {
    role: 'perc',
    music: { bpm: 93.5, key: { tonic: 9, minor: true }, oneShot: false },
  })
  // Two slices of the loop, which share its original.
  for (const end of [40, 50]) {
    const md7 = md7Wav(end)
    await to.library.add({
      name: `Slice ${end}`,
      fileName: `Slice ${end}.wav`,
      original: await to.library.readOriginal(loop.id),
      originalInfo: loop.source.info,
      md7,
      md7Info: infoOf(md7),
      derivedFrom: {
        name: 'Loop',
        edits: [
          { kind: 'crop', range: { start: 0, end } },
          { kind: 'gain', db: -3 },
          { kind: 'fade', range: { start: 0, end: 10 }, direction: 'in', curve: 'equal-power' },
          { kind: 'normalise', peakDb: -1, range: { start: 1, end: 9 } },
          { kind: 'reverse' },
          { kind: 'dc' },
          { kind: 'mono' },
        ],
      },
    })
  }
  await to.patches.set({
    index: 3,
    favourite: true,
    tags: ['pad'],
    juno: junoToHex(junoFactoryPatch(4)),
  })
  await to.patches.set({
    index: 130,
    favourite: false,
    tags: [],
    dx7: dx7ToHex(dx7FactoryVoice(131)),
  })
  await to.favourites.set('Kits/808/Kick.wav', true)
  await to.snapshots.add({ cardLabel: 'MD7', takenAt: SET_FIXTURE_TIME, manifestText: '{"a":1}' })
  return set
}

const STORES = [
  'samples',
  'sets',
  'setVersions',
  'patchMeta',
  'sampleFavourites',
  'cardSnapshots',
] as const

/** Every file in OPFS, by path. */
function filesIn(dir: FakeDirectoryHandle, path = ''): Record<string, string> {
  return Object.fromEntries(
    [...dir.children].flatMap(([name, entry]) =>
      entry instanceof FakeFileHandle
        ? [[`${path}${name}`, Array.from(entry.data).join()]]
        : Object.entries(filesIn(entry, `${path}${name}/`)),
    ),
  )
}

/** Everything a workspace holds, in the database and OPFS. How often a Set was saved isn't part of it. */
async function everything({ db, fs }: Pick<Workspace, 'db' | 'fs'>) {
  const open = await db
  const records = await Promise.all(STORES.map((store) => open.getAll(store)))
  const plain = (record: object) => ({ ...record, revision: undefined })
  return {
    ...Object.fromEntries(STORES.map((store, i) => [store, records[i].map(plain)])),
    files: filesIn(fs.root),
  }
}

async function codeOf(promise: Promise<unknown>) {
  const error = await promise.then(
    () => undefined,
    (reason: unknown) => reason,
  )
  if (error instanceof BackupError || error instanceof WorkspaceError) return error.code
  throw new Error('expected a coded failure', { cause: error })
}

/** `from`'s backup, restored into `to`. */
async function copy(from: Workspace, to: Workspace, active: string | null = null) {
  const { file } = await from.backup.create(active)
  return (await to.backup.open(file)).restore()
}

describe('a workspace backup', () => {
  it('restores everything into an empty browser, byte for byte', async () => {
    const from = workspace()
    const set = await fill(from)
    const { file, name, leftOut } = await from.backup.create(set.id)
    expect(leftOut).toEqual([])
    expect(name).toMatch(/^MD7-backup-2023-11-1\d-\d{4}\.zip$/)

    const to = workspace()
    const progress = vi.fn<(done: number) => void>()
    const opened = await to.backup.open(file)
    expect(opened).toMatchObject({ createdAt: SET_FIXTURE_TIME, sets: 1, patches: 2 })
    expect(await to.library.list()).toEqual([])
    expect(await opened.restore(progress)).toBe(set.id)
    expect(progress).toHaveBeenLastCalledWith(1)
    expect(await everything(to)).toEqual(await everything(from))
    // The stores read it as their own.
    expect(await to.sets.get(set.id)).toEqual(await from.sets.get(set.id))
    expect(await to.library.list({ tags: ['drums'] })).toHaveLength(1)
  })

  it('keeps one copy of audio that samples share', async () => {
    const from = workspace()
    const loop = await addSample(from, 100)
    const { file: before } = await from.backup.create(null)
    const original = await from.library.readOriginal(loop.id)
    const md7 = md7Wav(30)
    await from.library.add({
      name: 'Slice',
      fileName: 'Slice.wav',
      original,
      originalInfo: loop.source.info,
      md7,
      md7Info: infoOf(md7),
      derivedFrom: { name: 'Loop', edits: [{ kind: 'crop', range: { start: 0, end: 30 } }] },
    })
    const { file: after } = await from.backup.create(null)
    const added = after.size - before.size
    expect(added).toBeGreaterThan(md7.byteLength)
    expect(added).toBeLessThan(md7.byteLength + original.byteLength + 500)
  })

  it('leaves out a sample whose audio is missing or damaged, and says so', async () => {
    const from = workspace()
    await addSample(from, 10, 'Good')
    const gone = await addSample(from, 11, 'Gone')
    const bad = await addSample(from, 12, 'Damaged')
    const samples = from.fs.root.children.get('samples') as FakeDirectoryHandle
    ;(samples.children.get(gone.id) as FakeDirectoryHandle).children.delete('md7.wav')
    const damaged = (samples.children.get(bad.id) as FakeDirectoryHandle).children
    ;(damaged.get('original.wav') as FakeFileHandle).data[60] ^= 1

    const { file, leftOut } = await from.backup.create(null)
    expect(leftOut.toSorted()).toEqual(['Damaged', 'Gone'])
    expect((await workspace().backup.open(file)).samples).toBe(1)
  })

  it('refuses to make a file too large to restore', async () => {
    const from = workspace({ limits: { ...BACKUP_LIMITS, workspaceBytes: 50 } })
    expect(await codeOf(from.backup.create(null))).toBe('too-large')
  })
})

describe('restoring over a workspace', () => {
  it('changes nothing when it already holds everything', async () => {
    const here = workspace()
    const set = await fill(here)
    const before = await everything(here)
    expect(await copy(here, here, set.id)).toBeNull()
    expect(await everything(here)).toEqual(before)
  })

  it('keeps the names, roles and edits here, and adds tags and favourites', async () => {
    const from = workspace()
    const here = workspace()
    const theirs = await addSample(from, 10, 'Theirs', ['Kick', 'warm'])
    await from.library.update(theirs.id, { role: 'kick' })
    const mine = await addSample(here, 10, 'Mine', ['kick', 'mine'])
    await here.library.update(mine.id, { role: 'tom' })
    const juno = (index: number) => junoToHex(junoFactoryPatch(index))
    await from.patches.set({ index: 3, favourite: true, tags: ['a'], juno: juno(4) })
    await here.patches.set({ index: 3, favourite: false, tags: ['b'], juno: juno(5) })

    await copy(from, here)
    expect(await here.library.get(mine.id)).toMatchObject({
      name: 'Mine',
      role: 'tom',
      tags: ['kick', 'mine', 'warm'],
    })
    expect(await here.patches.all()).toEqual([
      { index: 3, favourite: true, tags: ['b', 'a'], juno: juno(5) },
    ])
  })

  it('restores a patch’s name, unless it has another here', async () => {
    const from = workspace()
    const here = workspace()
    await from.patches.set({ index: 3, favourite: false, tags: [], name: 'Theirs' })
    await from.patches.set({ index: 4, favourite: false, tags: [], name: 'Theirs' })
    await here.patches.set({ index: 3, favourite: false, tags: [], name: 'Mine' })
    await copy(from, here)
    expect(await here.patches.all()).toEqual([
      { index: 3, favourite: false, tags: [], name: 'Mine' },
      { index: 4, favourite: false, tags: [], name: 'Theirs' },
    ])
  })

  it('leaves out which version a card has, and keeps what this browser knows of it', async () => {
    const from = workspace()
    const here = workspace()
    const juno = junoToHex(junoFactoryPatch(4))
    await from.patches.set({ index: 3, favourite: false, tags: [], juno, saved: 'v0a1Z' })
    await from.patches.set({ index: 5, favourite: false, tags: [], saved: 'v0a1Z' })
    await here.patches.set({ index: 3, favourite: false, tags: [], saved: 'v0a0Z' })
    await copy(from, here)
    expect(await here.patches.all()).toEqual([
      { index: 3, favourite: false, tags: [], juno, saved: 'v0a0Z' },
    ])
  })

  it('fills in only the tempo or key missing here', async () => {
    const from = workspace()
    const here = workspace()
    const theirs = await addSample(from, 10, 'Loop')
    await from.library.update(theirs.id, { music: { bpm: 120, key: { tonic: 2 } } })
    const mine = await addSample(here, 10, 'Loop')
    await here.library.update(mine.id, { music: { bpm: 90 } })
    await copy(from, here)
    expect((await here.library.get(mine.id))?.music).toEqual({ bpm: 90, key: { tonic: 2 } })
  })

  it('keeps both of a Set that differs, once however often it is restored', async () => {
    const from = workspace()
    const here = workspace()
    const set = await fill(from)
    await here.sets.put({ ...set, name: 'Renamed', info: { ...set.info, slots: [] } })
    const { file } = await from.backup.create(set.id)

    expect(await (await here.backup.open(file)).restore()).toBeNull()
    const sets = await here.sets.list()
    expect(sets.map((item) => item.name).sort()).toEqual(['Renamed', 'Renamed (2)'])
    expect((await here.sets.get(set.id))?.info.slots).toEqual([])
    const added = sets.find((item) => item.name === 'Renamed (2)')!
    expect(added.info).toEqual(set.info)
    expect(await here.sets.versions(added.id)).toHaveLength(2)

    await (await here.backup.open(file)).restore()
    expect(await here.sets.list()).toHaveLength(2)
  })

  /** The Set a first visit makes, as `useSets` saves it. */
  async function starter(to: Workspace): Promise<SetRecord> {
    const set: SetRecord = {
      id: crypto.randomUUID(),
      name: 'My first set',
      createdAt: 5,
      updatedAt: 5,
      ...(await starterContent(to.library)),
      origin: { kind: 'new' },
    }
    await to.sets.put(set)
    return set
  }

  it('replaces the example Set of a first visit, samples and all', async () => {
    const from = workspace()
    const here = workspace()
    const set = await fill(from)
    await starter(here)
    expect(await copy(from, here, set.id)).toBe(set.id)
    expect(await everything(here)).toEqual(await everything(from))
  })

  it('brings back what was done to the example samples', async () => {
    const from = workspace()
    const example = await starter(from)
    const kick = example.files['kits/starter/kick.wav']
    await from.library.update(kick, { name: 'Big kick', tags: ['mine'], role: 'kick' })
    const here = workspace()
    await starter(here)
    await copy(from, here, example.id)
    expect(await everything(here)).toEqual(await everything(from))
  })

  it('keeps an example Set that has been used, and example samples that have', async () => {
    const from = workspace()
    const set = await fill(from)
    const used = workspace()
    const example = await starter(used)
    await used.sets.put({ ...example, name: 'Mine now', updatedAt: 6 })
    expect(await copy(from, used, set.id)).toBeNull()
    expect(await used.sets.list()).toHaveLength(2)

    const tagged = workspace()
    const { files } = await starter(tagged)
    await tagged.library.update(files['kits/starter/kick.wav'], { tags: ['mine'] })
    await copy(from, tagged, set.id)
    expect((await tagged.library.list({ tags: ['mine'] })).map((item) => item.name)).toEqual([
      'KICK',
    ])
    expect(await tagged.library.list({ text: 'cowbell' })).toHaveLength(1)
  })

  it('keeps the example Set when the backup has no Sets', async () => {
    const from = workspace()
    await addSample(from, 10)
    const here = workspace()
    await starter(here)
    await copy(from, here)
    expect(await here.sets.list()).toHaveLength(1)
  })
})

describe('a restore that fails', () => {
  /** A workspace with something in it, and a backup of another to restore. */
  async function ready(options?: Omit<LocalWorkspaceBackupOptions, 'db' | 'root'>) {
    const from = workspace()
    await fill(from)
    const here = workspace(options)
    await addSample(here, 10, 'Here')
    await here.sets.put({ ...(await typicalSet()).set, id: 'mine', files: {} })
    return { file: (await from.backup.create(null)).file, here, before: await everything(here) }
  }

  it.each(['write', 'close'] as const)(
    'leaves everything as it was when a %s fails',
    async (method) => {
      const { file, here, before } = await ready()
      const opened = await here.backup.open(file)
      // Partway: the first samples' originals are written by then.
      let writes = 0
      const check = here.fs.check.bind(here.fs)
      vi.spyOn(here.fs, 'check').mockImplementation((name, entry) => {
        if (name === method && ++writes > 5) throw new DOMException('full', 'QuotaExceededError')
        check(name, entry)
      })
      expect(await codeOf(opened.restore())).toBe('quota')
      expect(writes).toBeGreaterThan(5)
      vi.restoreAllMocks()
      expect(await everything(here)).toEqual(before)
    },
  )

  it('leaves everything as it was when the database refuses a record', async () => {
    const { file, here, before } = await ready()
    const opened = await here.backup.open(file)
    // The last store written, so every other record has been put by then.
    // eslint-disable-next-line typescript/unbound-method -- called with its store below
    const put = IDBObjectStore.prototype.put
    vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (
      this: IDBObjectStore,
      ...args
    ) {
      if (this.name === 'cardSnapshots') throw new DOMException('full', 'QuotaExceededError')
      return put.apply(this, args)
    })
    const code = await codeOf(opened.restore())
    vi.restoreAllMocks()
    expect(code).toBe('quota')
    expect(await everything(here)).toEqual(before)
  })

  it('refuses one that would not fit, before writing anything', async () => {
    const storage = { estimate: async () => ({ usage: 900, quota: 1_000 }) }
    const { file, here, before } = await ready({ storage })
    expect(await codeOf(here.backup.open(file))).toBe('no-space')
    expect(await everything(here)).toEqual(before)
  })

  it('refuses while another tab is restoring', async () => {
    const request = vi.fn((_name: string, _options: unknown, run: (lock: null) => unknown) =>
      run(null),
    )
    const { file, here, before } = await ready({ locks: { request } as never })
    expect(await codeOf((await here.backup.open(file)).restore())).toBe('busy')
    expect(await everything(here)).toEqual(before)
  })
})

describe('a hostile backup', () => {
  const wav = md7Wav(10)
  let typical: ReturnType<typeof typicalSet> | undefined

  /** A sound backup's record, to spoil. */
  async function content(): Promise<WorkspaceContent> {
    // The same for every test, and slow to build.
    typical ??= typicalSet()
    const set = structuredClone((await typical).set)
    const id = await sha256Hex(wav)
    const { info, files } = set
    return {
      createdAt: 1,
      samples: [{ id, name: 'A', fileName: 'a.wav', original: id, md7: id, tags: [], addedAt: 1 }],
      sets: [set],
      setVersions: [{ setId: set.id, savedAt: 1, info, files }],
      patches: [{ index: 3, favourite: true, tags: [] }],
      sampleFavourites: ['a.wav'],
      cardSnapshots: [{ cardLabel: 'MD7', takenAt: 1, manifestText: '{}' }],
      activeSet: null,
    }
  }

  async function fileOf(text: string, audio: Record<string, Uint8Array> = {}) {
    const zip = new StoredZipWriter()
    zip.add(audioPath(await sha256Hex(wav), 'wav'), wav)
    for (const [path, bytes] of Object.entries(audio)) zip.add(path, bytes)
    zip.add(WORKSPACE_PATH, new TextEncoder().encode(text))
    return zip.finish()
  }

  const open = (file: Blob, limits = BACKUP_LIMITS) => workspace({ limits }).backup.open(file)

  it('starts from one that opens', async () => {
    const opened = await open(await fileOf(serialiseWorkspace(await content())))
    expect(opened).toMatchObject({ samples: 1, sets: 1, patches: 1 })
  })

  it('refuses a zip that is something else', async () => {
    const zip = new StoredZipWriter()
    zip.add('readme.txt', new Uint8Array(3))
    expect(await codeOf(open(zip.finish()))).toBe('not-a-backup')
    // A Set's own export, whose manifest is compressed.
    const { set, library } = await typicalSet()
    const exported = await exportSetZip(set, library)
    expect(await codeOf(open(new Blob([exported.slice()])))).toBe('not-a-backup')
    expect(await codeOf(open(await fileOf('{"format":"other"}')))).toBe('not-a-backup')
  })

  it('refuses a newer version, and one that never was', async () => {
    const text = serialiseWorkspace(await content())
    const version = (value: string) => fileOf(text.replace('"version":1,', `"version":${value},`))
    expect(await codeOf(open(await version('2')))).toBe('too-new')
    expect(await codeOf(open(await version('0')))).toBe('damaged')
    expect(await codeOf(open(await version('"1"')))).toBe('damaged')
  })

  it('refuses what is not JSON, or not an object', async () => {
    for (const text of ['', '{', '[]', 'null', '7']) {
      expect(await codeOf(open(await fileOf(text)))).toBe('damaged')
    }
  })

  it('refuses a record or an audio file over the limits before reading it', async () => {
    const file = await fileOf(serialiseWorkspace(await content()))
    expect(await codeOf(open(file, { ...BACKUP_LIMITS, workspaceBytes: 100 }))).toBe('too-large')
    expect(await codeOf(open(file, { ...BACKUP_LIMITS, audioBytes: 10 }))).toBe('too-large')
  })

  const other = 'b'.repeat(64)
  /** The record as JSON, to break in ways its type wouldn't allow. */
  type Loose = any
  it.each<[string, (from: Loose) => void]>([
    ['no samples', (from) => delete from.samples],
    ['samples that are not a list', (from) => (from.samples = {})],
    ['a sample twice', (from) => from.samples.push(from.samples[0])],
    ['a sample id that is a path', (from) => (from.samples[0].id = '../../x')],
    ['a sample claiming another’s id', (from) => (from.samples[0].id = other)],
    ['audio that is not in the zip', (from) => Object.assign(from.samples[0], { md7: other })],
    ['a name that is not text', (from) => (from.samples[0].name = { a: 1 })],
    ['a role that does not exist', (from) => (from.samples[0].role = 'constructor')],
    ['a tempo that is not a number', (from) => (from.samples[0].music = { bpm: '120' })],
    ['a tempo past any music', (from) => (from.samples[0].music = { bpm: 17_640 })],
    ['a key off the keyboard', (from) => (from.samples[0].music = { key: { tonic: 12 } })],
    ['a key between two notes', (from) => (from.samples[0].music = { key: { tonic: 1.5 } })],
    [
      'a scale that is not a yes or no',
      (from) => (from.samples[0].music = { key: { tonic: 1, minor: 'yes' } }),
    ],
    ['a one-shot flag that is not a yes or no', (from) => (from.samples[0].music = { oneShot: 1 })],
    ['a tempo and key that are a list', (from) => (from.samples[0].music = [])],
    ['a tag that is not text', (from) => (from.samples[0].tags = [1])],
    ['a date past what a Date holds', (from) => (from.samples[0].addedAt = 1e300)],
    ['an edit that does not exist', (from) => recipe(from, { kind: 'explode' })],
    [
      'an edit range backwards',
      (from) => recipe(from, { kind: 'crop', range: { start: 9, end: 1 } }),
    ],
    ['an edit range missing', (from) => recipe(from, { kind: 'crop' })],
    ['an edit level that is not a number', (from) => recipe(from, { kind: 'gain', db: '3' })],
    ['a set twice', (from) => from.sets.push(from.sets[0])],
    ['a set id that is a path', (from) => (from.sets[0].id = '../x')],
    ['a set date before time', (from) => (from.sets[0].updatedAt = -1)],
    ['a set with no manifest', (from) => delete from.sets[0].info],
    ['a set whose sample id is not a hash', (from) => (from.sets[0].files = { 'a.wav': 'x' })],
    ['a set from nowhere', (from) => (from.sets[0].origin = { kind: 'moon' })],
    ['a set applied without a hash', (from) => (from.sets[0].applied = { cardLabel: 'A', at: 1 })],
    ['versions of no set', (from) => (from.setVersions[0].setId = 'gone')],
    ['a version twice', (from) => from.setVersions.push(from.setVersions[0])],
    [
      'more versions than are kept',
      (from) => {
        for (let savedAt = 2; savedAt < 30; savedAt++) {
          from.setVersions.push({ ...from.setVersions[0], savedAt })
        }
      },
    ],
    ['a patch that does not exist', (from) => (from.patches[0].index = 9_999)],
    ['a patch between two', (from) => (from.patches[0].index = 1.5)],
    ['a patch favourite that is not a yes or no', (from) => (from.patches[0].favourite = 'yes')],
    ['a patch name that is not text', (from) => (from.patches[0].name = 7)],
    ['an empty patch name', (from) => (from.patches[0].name = '')],
    ['a patch name that is too long', (from) => (from.patches[0].name = 'x'.repeat(41))],
    ['a patch name over two lines', (from) => (from.patches[0].name = 'a\nb')],
    ['a Juno edit that is not one', (from) => (from.patches[0].juno = 'zz')],
    [
      'a DX7 edit of a Juno patch',
      (from) => (from.patches[0].dx7 = dx7ToHex(dx7FactoryVoice(128))),
    ],
    ['a starred file that is not text', (from) => (from.sampleFavourites = [null])],
    ['a card snapshot with no text', (from) => delete from.cardSnapshots[0].manifestText],
    ['an active set that is a path', (from) => (from.activeSet = '../x')],
  ])('refuses %s', async (_name, spoil) => {
    const record = JSON.parse(serialiseWorkspace(await content()))
    spoil(record)
    expect(await codeOf(open(await fileOf(JSON.stringify(record))))).toBe('damaged')
  })

  it('reads a backup from before samples had a tempo or key', async () => {
    const record = JSON.parse(serialiseWorkspace(await content()))
    for (const sample of record.samples) delete sample.music
    const opened = await open(await fileOf(JSON.stringify(record)))
    expect(opened.samples).toBe(record.samples.length)
  })

  function recipe(from: Loose, edit: object) {
    from.samples[0].derivedFrom = { name: 'A', edits: [edit] }
  }

  it('reads no field from a prototype, and pollutes none', async () => {
    const text = serialiseWorkspace(await content())
    const inherited = text.replace('"name":"A"', '"__proto__":{"name":"A"}')
    expect(await codeOf(open(await fileOf(inherited)))).toBe('damaged')

    const id = await sha256Hex(wav)
    const here = workspace()
    const path = text.replace('"files":{', `"files":{"__proto__":"${id}",`)
    await (await here.backup.open(await fileOf(path))).restore()
    const [set] = await here.sets.list()
    expect(Object.hasOwn(set.files, '__proto__')).toBe(true)
    expect(Object.getPrototypeOf(set.files)).toBe(Object.prototype)
  })

  it.each<[string, () => Uint8Array]>([
    ['audio that is not what its name says', () => md7Wav(11)],
    ['an MD-7 copy that is not a WAV', () => new TextEncoder().encode('not a wav')],
  ])('refuses %s, and leaves nothing behind', async (_name, audio) => {
    const record = await content()
    const bytes = audio()
    const isWav = _name.startsWith('audio')
    // The first is under a hash that isn't its own; the second is honest about its hash.
    const hash = isWav ? 'c'.repeat(64) : await sha256Hex(bytes)
    record.samples.push({ ...record.samples[0], id: hash, original: hash, md7: hash })
    const here: Workspace = workspace()
    const before = await everything(here)
    const file = await fileOf(serialiseWorkspace(record), { [audioPath(hash, 'wav')]: bytes })
    const opened = await here.backup.open(file)
    expect(await codeOf(opened.restore())).toBe('damaged')
    const after = await everything(here)
    expect(after).toEqual(before)
  })
})
