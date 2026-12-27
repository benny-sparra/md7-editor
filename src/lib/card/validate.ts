/**
 * Card validation: the rules in docs/v1-spec.md §4.2, from the firmware facts in ref 06.
 *
 * Synchronous and free of I/O: callers pass the parsed manifest, the card listing and the WAV
 * headers they have read. Problems found while parsing the manifest text (bad JSON, out-of-range
 * or duplicate slots, a malformed kit) come from `parseLoadInfo`; callers show both lists.
 */
import { baseName, parentPath, type CardEntry } from '@/lib/card/card-store'
import { utf8Length } from '@/lib/card/parse'
import {
  KIT_EMPTY,
  KIT_KEYS,
  LIMITS,
  MANIFEST_PATH,
  MANIFEST_TMP_PATH,
  type Issue,
  type LoadInfo,
  type SlotRecord,
} from '@/lib/card/types'
import { md7Playable } from '@/lib/wav/md7-compat'
import type { WavInfo } from '@/lib/wav/types'

/** The device skips listing names this long (`SD_MAX_FILENAME`, ref 06 §3). */
const LISTED_NAME_MAX_BYTES = 120

const LISTED_FILE = /\.(?:wav|sf2)$/i
const MIC_TAKE = /^MIC_TAKE_.*\.wav$/i
/** Anything but letters, digits, space and the plain punctuation every filesystem handles. */
const UNUSUAL_CHAR = /[^A-Za-z0-9 _\-.()+]/u

const isHiddenName = (name: string) =>
  name.startsWith('.') || utf8Length(name) > LISTED_NAME_MAX_BYTES

/**
 * The entries the device's browser shows (ref 06 §3): folders, `.wav` and `.sf2` files, without
 * dot-files or anything inside a hidden folder. Order is kept.
 */
export function visibleEntries(entries: readonly CardEntry[]): CardEntry[] {
  const hiddenDirs = new Set<string>()
  const hiddenBelow = (path: string) => {
    for (let dir = parentPath(path); dir !== ''; dir = parentPath(dir)) {
      if (hiddenDirs.has(dir)) return true
    }
    return false
  }
  return entries.filter((entry) => {
    const hidden = isHiddenName(baseName(entry.path)) || hiddenBelow(entry.path)
    if (entry.kind === 'dir') {
      if (hidden) hiddenDirs.add(entry.path)
      return !hidden
    }
    return !hidden && LISTED_FILE.test(entry.path)
  })
}

function pathIssues(path: string, slot?: number): Issue[] {
  const where = slot === undefined ? { path } : { path, slot }
  if (path === '' || path.startsWith('/') || path.includes('..') || path.includes(':')) {
    return [{ code: 'path.invalid', severity: 'error', ...where }]
  }
  const bytes = utf8Length(path)
  if (bytes > LIMITS.pathMaxChars) {
    return [
      {
        code: 'path.too-long',
        severity: 'error',
        ...where,
        data: { limit: LIMITS.pathMaxChars, actual: bytes },
      },
    ]
  }
  return []
}

/** The header value each `wav.*` code is about, for the UI's message. */
const WAV_ACTUAL: Partial<Record<Issue['code'], 'formatTag' | 'bitsPerSample' | 'channels'>> = {
  'wav.not-pcm': 'formatTag',
  'wav.not-16-bit': 'bitsPerSample',
  'wav.channels': 'channels',
}

/** The device's WAV rules, from WP3's `md7Playable` so there is one copy of them. */
function wavIssues(path: string, wav: WavInfo | null): Issue[] {
  if (wav === null) return [{ code: 'wav.unreadable', severity: 'error', path }]
  return md7Playable(wav).reasons.map((code) => {
    const field = WAV_ACTUAL[code]
    return {
      code,
      severity: 'error',
      path,
      ...(field ? { data: { actual: wav[field] } } : {}),
    }
  })
}

const UINT32_MAX = 0xffff_ffff
const UINT8_MAX = 0xff
const INT16 = { min: -0x8000, max: 0x7fff }

/**
 * `load_info.c` casts each number straight to the C type it stores. A value the type can't hold is
 * undefined behaviour, so what the device ends up with depends on its CPU.
 */
const C_RANGES = [
  ['start', 0, UINT32_MAX],
  ['end', 0, UINT32_MAX],
  ['sample_rate_hz', 0, UINT32_MAX],
  ['channels', 0, UINT8_MAX],
  ['frames', 0, UINT32_MAX],
  ['duration_ms', 0, UINT32_MAX],
  ['base_note', INT16.min, INT16.max],
  ['fine_cents', INT16.min, INT16.max],
] as const

function rangeIssues(record: SlotRecord): Issue[] {
  return C_RANGES.flatMap(([field, min, max]): Issue[] => {
    const value =
      field === 'base_note' || field === 'fine_cents' ? record.pitch[field] : record[field]
    if (value >= min && value <= max) return []
    return [
      {
        code: 'slot.value-out-of-range',
        severity: 'error',
        slot: record.slot,
        path: MANIFEST_PATH,
        data: { field, value, min, max },
      },
    ]
  })
}

const FORMAT_FIELDS = [
  ['sample_rate_hz', 'sampleRate'],
  ['channels', 'channels'],
  ['frames', 'frames'],
] as const

function slotIssues(
  record: SlotRecord,
  entry: CardEntry | undefined,
  wav: WavInfo | null | undefined,
): Issue[] {
  const { slot, file } = record
  const issues = [...pathIssues(file, slot), ...rangeIssues(record)]

  if (!entry) issues.push({ code: 'slot.file-missing', severity: 'error', slot, path: file })

  const missing = FORMAT_FIELDS.filter(([field]) => !(record[field] > 0)).map(([field]) => field)
  if (missing.length > 0) {
    issues.push({
      code: 'slot.format-missing',
      severity: 'error',
      slot,
      path: file,
      data: { fields: missing.join(',') },
    })
  }
  if (wav) {
    for (const [field, key] of FORMAT_FIELDS) {
      if (record[field] > 0 && record[field] !== wav[key]) {
        issues.push({
          code: 'slot.format-mismatch',
          severity: 'error',
          slot,
          path: file,
          data: { field, expected: wav[key], actual: record[field] },
        })
      }
    }
  }

  const frames = record.frames > 0 ? record.frames : (wav?.frames ?? 0)
  const { start, end } = record
  if (end !== 0 && start >= end) {
    issues.push({ code: 'trim.start-after-end', severity: 'warning', slot, data: { start, end } })
  }
  if (frames > 0 && end > frames) {
    issues.push({ code: 'trim.end-past-frames', severity: 'warning', slot, data: { end, frames } })
  }

  // The patch sampler clamps `end` to the file and resets a bad `start` to 0 (ref 06 §6).
  const trimEnd = end === 0 || end > frames ? frames : end
  const trimStart = start >= trimEnd ? 0 : start
  const length = trimEnd - trimStart
  if (length > LIMITS.patchSamplerMaxFrames) {
    issues.push({
      code: 'slot.too-long-for-patch-sampler',
      severity: 'info',
      slot,
      data: { limit: LIMITS.patchSamplerMaxFrames, actual: length },
    })
  }
  return issues
}

function kitIssues(info: LoadInfo): Issue[] {
  const issues: Issue[] = []
  if (info.kit.length !== KIT_KEYS) {
    issues.push({
      code: 'kit.wrong-length',
      severity: 'warning',
      path: MANIFEST_PATH,
      data: { expected: KIT_KEYS, actual: info.kit.length },
    })
  }
  const populated = new Set(info.slots.map((record) => record.slot))
  info.kit.forEach((value, key) => {
    if (value === KIT_EMPTY || populated.has(value)) return
    issues.push({
      code: 'kit.unknown-slot',
      severity: 'warning',
      path: MANIFEST_PATH,
      slot: value,
      data: { key },
    })
  })
  return issues
}

function listingIssues(visible: CardEntry[], slotFiles: Set<string>): Issue[] {
  const issues: Issue[] = []
  const folders = new Map<string, CardEntry[]>()
  for (const entry of visible) {
    const folder = parentPath(entry.path)
    folders.set(folder, [...(folders.get(folder) ?? []), entry])
  }

  for (const [folder, children] of folders) {
    if (children.length > LIMITS.folderMaxEntries) {
      issues.push({
        code: 'folder.over-limit',
        severity: 'warning',
        path: folder,
        data: { limit: LIMITS.folderMaxEntries, actual: children.length },
      })
    }

    const byPrefix = new Map<string, CardEntry[]>()
    for (const entry of children) {
      const prefix = baseName(entry.path).slice(0, LIMITS.nameDisplayChars)
      byPrefix.set(prefix, [...(byPrefix.get(prefix) ?? []), entry])
    }
    for (const [prefix, group] of byPrefix) {
      if (group.length < 2) continue
      for (const entry of group) {
        const other = group.find((item) => item !== entry) as CardEntry
        issues.push({
          code: 'name.prefix-clash',
          severity: 'warning',
          path: entry.path,
          data: { prefix, other: baseName(other.path) },
        })
      }
    }
  }

  for (const entry of visible) {
    const name = baseName(entry.path)
    const odd = UNUSUAL_CHAR.exec(name)?.[0]
    if (odd !== undefined) {
      issues.push({
        code: 'name.non-ascii',
        severity: 'warning',
        path: entry.path,
        data: { char: odd },
      })
    }
    // Slot files get their path checked with the slot.
    if (entry.kind === 'file' && !slotFiles.has(entry.path.toLowerCase())) {
      issues.push(...pathIssues(entry.path))
    }
    if (entry.kind === 'file' && MIC_TAKE.test(name)) {
      issues.push({ code: 'mic-take.may-be-corrupt', severity: 'info', path: entry.path })
    }
  }
  return issues
}

/**
 * Checks a card against the device's rules.
 *
 * @param entries every entry on the card, as `CardStore.walk()` lists them
 * @param wav WAV headers by card path; `null` for a file that couldn't be parsed
 * @param manifestBytes size of the manifest that is (or will be) on the card, if known
 */
export function validate(
  info: LoadInfo,
  entries: readonly CardEntry[],
  wav: ReadonlyMap<string, WavInfo | null>,
  manifestBytes?: number,
): Issue[] {
  const issues: Issue[] = []

  if (manifestBytes !== undefined && manifestBytes > LIMITS.manifestMaxBytes) {
    issues.push({
      code: 'manifest.too-large',
      severity: 'error',
      path: MANIFEST_PATH,
      data: { limit: LIMITS.manifestMaxBytes, actual: manifestBytes },
    })
  }
  if (entries.some((entry) => entry.path.toLowerCase() === MANIFEST_TMP_PATH)) {
    issues.push({ code: 'manifest.tmp-present', severity: 'warning', path: MANIFEST_TMP_PATH })
  }

  issues.push(...kitIssues(info))

  // FAT names are case-insensitive, so the device finds `kick.WAV` for `kick.wav`.
  const files = new Map<string, CardEntry>()
  for (const entry of entries) {
    if (entry.kind === 'file') files.set(entry.path.toLowerCase(), entry)
  }
  for (const record of info.slots) {
    const entry = files.get(record.file.toLowerCase())
    issues.push(...slotIssues(record, entry, entry ? wav.get(entry.path) : undefined))
  }

  const slotFiles = new Set(info.slots.map((record) => record.file.toLowerCase()))
  issues.push(...listingIssues(visibleEntries(entries), slotFiles))

  for (const [path, header] of wav) issues.push(...wavIssues(path, header))

  return issues
}
