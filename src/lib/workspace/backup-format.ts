/**
 * `workspace.json`, the record of everything in a workspace backup (docs/plan/workspace-backup.md
 * §2). `parseWorkspace` treats it as untrusted: it checks every field and builds new objects from
 * the ones it knows, and one bad record refuses the file, since the editor never writes one.
 */
import { parseLoadInfo } from '@/lib/card/parse'
import type { LoadInfo } from '@/lib/card/types'
import { dx7FromHex } from '@/lib/patches/dx7'
import { FACTORY_PATCHES } from '@/lib/patches/factory'
import { junoFromHex } from '@/lib/patches/juno'
import { tidyPatchName } from '@/lib/patches/name'
import { SET_VERSION_LIMIT, type SetRecord, type SetVersion } from '@/lib/sets/types'
import { checkEdit } from '@/lib/wav/edit'
import { BPM_RANGE, type EditOp, type FrameRange, type SampleMusic } from '@/lib/wav/types'
import { BackupError } from './backup-errors'
import { copyMusic } from './music'
import { normaliseTags } from './samples-shared'
import { SAMPLE_ROLES, type CardSnapshot, type LibrarySample, type PatchMeta } from './types'

export const WORKSPACE_PATH = 'workspace.json'
const FORMAT = 'md7-editor-backup'
/** Raise this when the format changes, and bring older files up to date in `parseWorkspace`. */
const VERSION = 1

/** A sample, without what restoring works out from its audio: the formats, sizes and hashes. */
export interface BackupSample extends Pick<
  LibrarySample,
  'id' | 'name' | 'tags' | 'role' | 'music' | 'addedAt' | 'derivedFrom'
> {
  fileName: string
  mimeType?: string
  /** SHA-256, hex, of each audio file, which is how the zip names it (`audioPath`). */
  original: string
  md7: string
}

export interface WorkspaceContent {
  createdAt: number
  samples: BackupSample[]
  sets: SetRecord[]
  setVersions: SetVersion[]
  patches: PatchMeta[]
  /** Starred card paths, lower-cased. */
  sampleFavourites: string[]
  cardSnapshots: CardSnapshot[]
  /** The Set being worked on. */
  activeSet: string | null
}

/**
 * Each audio file is in the zip once, however many samples share it, named after its hash. The
 * extension only helps someone opening the zip by hand; `audioHash` reads the name back.
 */
export const audioPath = (sha256: string, extension: string) => `audio/${sha256}.${extension}`

/** The hash of the audio file at `path`, or null for anything else in the zip. */
export const audioHash = (path: string): string | null =>
  /^audio\/([0-9a-f]{64})\.[a-z0-9]{1,8}$/.exec(path)?.[1] ?? null

export const serialiseWorkspace = (content: WorkspaceContent): string =>
  JSON.stringify({ format: FORMAT, version: VERSION, ...content })

type Json = Record<string, unknown>

const fail = (what: string): never => {
  throw new BackupError('damaged', what)
}

/** A plain object. Read its fields with `field`, so none comes from the prototype. */
function object(value: unknown, what: string): Json {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return fail(what)
  return value as Json
}

const field = (from: Json, key: string): unknown =>
  Object.hasOwn(from, key) ? from[key] : undefined

function list<T>(value: unknown, what: string, item: (value: unknown) => T): T[] {
  return Array.isArray(value) ? value.map(item) : fail(what)
}

const string = (value: unknown, what: string): string =>
  typeof value === 'string' ? value : fail(what)

function pattern(value: unknown, expected: RegExp, what: string): string {
  const text = string(value, what)
  return expected.test(text) ? text : fail(what)
}

const hash = (value: unknown, what: string) => pattern(value, /^[0-9a-f]{64}$/, what)
const setId = (value: unknown) => pattern(value, /^[\w-]{1,64}$/, 'a set id')

/** The latest time a `Date` holds: `toISOString` throws past it. */
const TIME_MAX = 8.64e15

const time = (value: unknown, what: string): number =>
  typeof value === 'number' && value >= 0 && value <= TIME_MAX ? Math.trunc(value) : fail(what)

const number = (value: unknown, what: string): number =>
  typeof value === 'number' && Number.isFinite(value) ? value : fail(what)

function oneOf<T extends string>(value: unknown, options: readonly T[], what: string): T {
  return options.find((option) => option === value) ?? fail(what)
}

const tags = (value: unknown) => normaliseTags(list(value, 'tags', (tag) => string(tag, 'a tag')))

/** Refuses two items with the same key, which would overwrite each other. */
function unique<T>(items: T[], key: (item: T) => string | number, what: string): T[] {
  return new Set(items.map(key)).size === items.length ? items : fail(`a repeated ${what}`)
}

function range(value: unknown): FrameRange {
  const from = object(value, 'an edit range')
  return {
    start: number(field(from, 'start'), 'an edit range'),
    end: number(field(from, 'end'), 'an edit range'),
  }
}

const EDITS = [
  'crop',
  'delete',
  'silence',
  'gain',
  'normalise',
  'fade',
  'reverse',
  'dc',
  'mono',
] as const satisfies readonly EditOp['kind'][]

function edit(value: unknown): EditOp {
  const from = object(value, 'an edit')
  const kind = oneOf(field(from, 'kind'), EDITS, 'an edit kind')
  const optional = field(from, 'range') === undefined ? {} : { range: range(field(from, 'range')) }
  const read = (): EditOp => {
    switch (kind) {
      case 'crop':
      case 'delete':
      case 'silence':
        return { kind, range: range(field(from, 'range')) }
      case 'gain':
        return { kind, ...optional, db: number(field(from, 'db'), 'an edit level') }
      case 'normalise':
        return { kind, ...optional, peakDb: number(field(from, 'peakDb'), 'an edit level') }
      case 'fade':
        return {
          kind,
          range: range(field(from, 'range')),
          direction: oneOf(field(from, 'direction'), ['in', 'out'], 'a fade'),
          curve: oneOf(field(from, 'curve'), ['linear', 'equal-power'], 'a fade'),
        }
      case 'reverse':
        return { kind, ...optional }
      default:
        return { kind }
    }
  }
  const op = read()
  // How long the audio is at each step isn't known here, so this checks all but the far end.
  return checkEdit(Number.MAX_SAFE_INTEGER, op) === null ? op : fail('an edit out of range')
}

const optionalFlag = (value: unknown, what: string): boolean | undefined =>
  value === undefined || typeof value === 'boolean' ? value : fail(what)

/** A sample's tempo and key. Backups from before there were any have none. */
function music(value: unknown): SampleMusic | undefined {
  if (value === undefined) return undefined
  const from = object(value, 'a tempo and key')
  const result: SampleMusic = {}
  if (field(from, 'bpm') !== undefined) {
    const bpm = number(field(from, 'bpm'), 'a tempo')
    if (bpm < BPM_RANGE.min || bpm > BPM_RANGE.max) fail('a tempo')
    result.bpm = bpm
  }
  if (field(from, 'key') !== undefined) {
    const key = object(field(from, 'key'), 'a key')
    const tonic = number(field(key, 'tonic'), 'a key')
    if (!Number.isInteger(tonic) || tonic < 0 || tonic > 11) fail('a key')
    const minor = optionalFlag(field(key, 'minor'), 'a key')
    result.key = { tonic, ...(minor === undefined ? {} : { minor }) }
  }
  const oneShot = optionalFlag(field(from, 'oneShot'), 'a one-shot flag')
  if (oneShot !== undefined) result.oneShot = oneShot
  return result
}

function sample(value: unknown): BackupSample {
  const from = object(value, 'a sample')
  const derived = field(from, 'derivedFrom')
  const role = field(from, 'role')
  const mimeType = field(from, 'mimeType')
  const result: BackupSample = {
    id: hash(field(from, 'id'), 'a sample id'),
    name: string(field(from, 'name'), 'a sample name'),
    fileName: string(field(from, 'fileName'), 'a file name'),
    ...(mimeType === undefined ? {} : { mimeType: string(mimeType, 'a file type') }),
    original: hash(field(from, 'original'), 'an audio hash'),
    md7: hash(field(from, 'md7'), 'an audio hash'),
    tags: tags(field(from, 'tags')),
    ...(role === undefined ? {} : { role: oneOf(role, SAMPLE_ROLES, 'a role') }),
    ...copyMusic(music(field(from, 'music'))),
    addedAt: time(field(from, 'addedAt'), 'a date added'),
  }
  if (derived !== undefined) {
    const source = object(derived, 'an edit recipe')
    result.derivedFrom = {
      name: string(field(source, 'name'), 'an edit recipe'),
      edits: list(field(source, 'edits'), 'an edit recipe', edit),
    }
  }
  // The Library knows a sample by its audio (`sampleId`), so an id can't claim to be another's.
  if (result.id !== (derived === undefined ? result.original : result.md7)) fail('a sample id')
  return result
}

/**
 * A manifest, through the parser that reads a card's, so it holds to the same rules. As for a Set's
 * zip, one the device couldn't read refuses the file, and a slot it would skip is skipped.
 */
function manifest(value: unknown): LoadInfo {
  const { info, issues } = parseLoadInfo(JSON.stringify(object(value, 'a manifest')))
  const broken = issues.some(
    ({ severity, code }) => severity === 'error' && code.startsWith('manifest.'),
  )
  return broken ? fail('a manifest') : info
}

/** The sample behind each card path. One may be gone from the Library; the Set then says so. */
function files(value: unknown): Record<string, string> {
  // `fromEntries` keeps a path called `__proto__` as a plain key.
  return Object.fromEntries(
    Object.entries(object(value, 'a set’s files')).map(([path, id]) => [
      path.toLowerCase(),
      hash(id, 'a set’s sample'),
    ]),
  )
}

function origin(value: unknown): SetRecord['origin'] {
  const from = object(value, 'a set’s origin')
  const kind = oneOf(field(from, 'kind'), ['new', 'copy', 'card', 'zip'], 'a set’s origin')
  switch (kind) {
    case 'copy':
      return { kind, setId: setId(field(from, 'setId')) }
    case 'card':
      return { kind, cardLabel: string(field(from, 'cardLabel'), 'a card name') }
    case 'zip':
      return { kind, fileName: string(field(from, 'fileName'), 'a file name') }
    default:
      return { kind }
  }
}

function set(value: unknown): SetRecord {
  const from = object(value, 'a set')
  const applied = field(from, 'applied')
  const result: SetRecord = {
    id: setId(field(from, 'id')),
    name: string(field(from, 'name'), 'a set name'),
    createdAt: time(field(from, 'createdAt'), 'a set’s date'),
    updatedAt: time(field(from, 'updatedAt'), 'a set’s date'),
    info: manifest(field(from, 'info')),
    files: files(field(from, 'files')),
    origin: origin(field(from, 'origin')),
  }
  if (applied !== undefined) {
    const last = object(applied, 'a set’s last apply')
    result.applied = {
      cardLabel: string(field(last, 'cardLabel'), 'a card name'),
      at: time(field(last, 'at'), 'a set’s last apply'),
      manifestHash: hash(field(last, 'manifestHash'), 'a manifest hash'),
    }
  }
  return result
}

function version(value: unknown): SetVersion {
  const from = object(value, 'a set version')
  return {
    setId: setId(field(from, 'setId')),
    savedAt: time(field(from, 'savedAt'), 'a set version’s date'),
    info: manifest(field(from, 'info')),
    files: files(field(from, 'files')),
  }
}

function patch(value: unknown): PatchMeta {
  const from = object(value, 'a patch')
  const index = number(field(from, 'index'), 'a patch number')
  const bank = Object.hasOwn(FACTORY_PATCHES, index) ? FACTORY_PATCHES[index].bank : null
  const favourite = field(from, 'favourite')
  if (bank === null || typeof favourite !== 'boolean') return fail('a patch')
  const result: PatchMeta = { index, favourite, tags: tags(field(from, 'tags')) }
  const name = field(from, 'name')
  if (name !== undefined) {
    const own = string(name, 'a patch’s name')
    if (own === '' || own !== tidyPatchName(own)) fail('a patch’s name')
    result.name = own
  }
  const juno = field(from, 'juno')
  const dx7 = field(from, 'dx7')
  if (juno !== undefined) {
    const hex = string(juno, 'a Juno patch')
    if (bank !== 'juno106' || !junoFromHex(hex)) fail('a Juno patch')
    result.juno = hex
  }
  if (dx7 !== undefined) {
    const hex = string(dx7, 'a DX7 patch')
    if (bank !== 'dx7' || !dx7FromHex(hex)) fail('a DX7 patch')
    result.dx7 = hex
  }
  return result
}

function snapshot(value: unknown): CardSnapshot {
  const from = object(value, 'a card snapshot')
  return {
    cardLabel: string(field(from, 'cardLabel'), 'a card name'),
    takenAt: time(field(from, 'takenAt'), 'a card snapshot’s date'),
    manifestText: string(field(from, 'manifestText'), 'a card snapshot'),
  }
}

/** Reads `workspace.json`. Throws `BackupError` unless every record in it is sound. */
export function parseWorkspace(text: string): WorkspaceContent {
  let root: unknown
  try {
    root = JSON.parse(text)
  } catch (error) {
    throw new BackupError('damaged', 'workspace.json is not JSON', { cause: error })
  }
  const from = object(root, 'workspace.json')
  if (field(from, 'format') !== FORMAT) throw new BackupError('not-a-backup', 'another format')
  const made = number(field(from, 'version'), 'a version')
  if (made > VERSION) throw new BackupError('too-new', `version ${made}`)
  if (made !== VERSION) fail('a version')

  const sets = unique(list(field(from, 'sets'), 'sets', set), (item) => item.id, 'set')
  const ids = new Set(sets.map((item) => item.id))
  const kept = new Map<string, number>()
  const setVersions = list(field(from, 'setVersions'), 'set versions', (value) => {
    const item = version(value)
    const count = (kept.get(item.setId) ?? 0) + 1
    kept.set(item.setId, count)
    if (!ids.has(item.setId) || count > SET_VERSION_LIMIT) fail('a set’s versions')
    return item
  })
  const active = field(from, 'activeSet')
  return {
    createdAt: time(field(from, 'createdAt'), 'the backup’s date'),
    samples: unique(list(field(from, 'samples'), 'samples', sample), (item) => item.id, 'sample'),
    sets,
    setVersions: unique(setVersions, (item) => `${item.setId} ${item.savedAt}`, 'set version'),
    patches: unique(list(field(from, 'patches'), 'patches', patch), (item) => item.index, 'patch'),
    sampleFavourites: list(field(from, 'sampleFavourites'), 'starred files', (path) =>
      string(path, 'a starred file').toLowerCase(),
    ),
    cardSnapshots: list(field(from, 'cardSnapshots'), 'card snapshots', snapshot),
    activeSet: active === null || active === undefined ? null : setId(active),
  }
}
