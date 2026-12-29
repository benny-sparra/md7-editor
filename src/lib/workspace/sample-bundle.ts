/**
 * Samples in bulk: the library exported as one zip of MD-7 WAVs, and imports that arrive as zips
 * or folders expanded into the audio files they hold.
 */
import type { Zippable } from 'fflate'

import { listEntries, SET_ZIP_LIMITS } from '@/lib/sets/read-set-zip'

import type { LibrarySample, SampleLibrary } from './types'

/** A `File`, or anything shaped like one. */
export interface BundleSource {
  readonly name: string
  readonly type?: string
  /**
   * Where the file sat in what was picked or dropped, with `/` between folders and the file name
   * last (`Kits/808/kick.wav`). Absent for a file picked or dropped on its own.
   */
  readonly path?: string
  readonly size?: number
  arrayBuffer(): Promise<ArrayBuffer>
}

const AUDIO = /\.(?:wav|wave|aif|aiff|mp3|flac|ogg)$/i

/** A file input's `accept` for the audio the import can convert. */
export const AUDIO_ACCEPT = 'audio/*,.wav,.wave,.aif,.aiff,.mp3,.flac,.ogg'

const baseName = (path: string) => path.slice(path.lastIndexOf('/') + 1)

/** Files the import can convert, judged by name or type. */
function isAudio(source: { name: string; type?: string }): boolean {
  return AUDIO.test(source.name) || Boolean(source.type?.startsWith('audio/'))
}

function isZip(source: { name: string; type?: string }): boolean {
  return /\.zip$/i.test(source.name) || source.type === 'application/zip'
}

/** Zip members worth importing: audio, and not macOS resource forks or hidden files. */
function wanted(path: string): boolean {
  const name = baseName(path)
  return AUDIO.test(name) && !name.startsWith('.') && !path.split('/').includes('__MACOSX')
}

function fromBytes(path: string, bytes: Uint8Array): BundleSource {
  return {
    name: baseName(path),
    path,
    arrayBuffer: async () => bytes.slice().buffer,
  }
}

/** Folders that say nothing about the sound: macOS's zip leftovers and hidden folders. */
const noiseFolder = (folder: string) => folder === '__MACOSX' || folder.startsWith('.')

/**
 * The folders a file sat in, outermost first, to tag it with: `Kits/808/kick.wav` gives `Kits` and
 * `808`, so a folder of kits stays sorted in the Library.
 */
export function folderTags(path: string | undefined): string[] {
  if (!path) return []
  return path
    .split('/')
    .slice(0, -1)
    .map((folder) => folder.trim())
    .filter((folder) => folder !== '' && !noiseFolder(folder))
}

export interface ExpandedSources {
  files: BundleSource[]
  /** Zips that couldn't be read. */
  unreadable: string[]
  /** Files that aren't audio or zips, left out. */
  skipped: string[]
}

/** The audio members of a zip, refusing one over the limits before anything is inflated. */
async function unzipAudio(source: BundleSource, limits: typeof SET_ZIP_LIMITS) {
  const tooLarge = () => new Error('too large')
  if (source.size !== undefined && source.size > limits.zipBytes) throw tooLarge()
  const bytes = new Uint8Array(await source.arrayBuffer())
  if (bytes.byteLength > limits.zipBytes) throw tooLarge()
  let total = 0
  for (const entry of await listEntries(bytes, limits.entries)) {
    if (wanted(entry.name)) total += entry.bytes
  }
  if (total > limits.usedBytes) throw tooLarge()
  const { unzipSync } = await import('fflate')
  return unzipSync(bytes, { filter: (file) => wanted(file.name) })
}

/** Replaces each zip with the audio files inside it, and drops anything that isn't audio. */
export async function expandSources(
  sources: Iterable<BundleSource>,
  limits = SET_ZIP_LIMITS,
): Promise<ExpandedSources> {
  const result: ExpandedSources = { files: [], unreadable: [], skipped: [] }
  for (const source of sources) {
    if (isZip(source)) {
      try {
        const members = await unzipAudio(source, limits)
        // The zip stands for a folder of its own name, in the folder it came from.
        const folder = (source.path ?? source.name).replace(/\.zip$/i, '')
        for (const [path, bytes] of Object.entries(members).toSorted(([a], [b]) =>
          a.localeCompare(b),
        )) {
          result.files.push(fromBytes(`${folder}/${path}`, bytes))
        }
      } catch {
        result.unreadable.push(source.name)
      }
    } else if (isAudio(source)) {
      result.files.push(source)
    } else {
      result.skipped.push(source.name)
    }
  }
  return result
}

/** A file name for a sample: its library name, made safe, with `.wav`. */
function wavName(name: string): string {
  const safe = name.replace(/[^\w .()+-]+/g, '_').trim() || 'sample'
  return `${safe}.wav`
}

/** The samples' MD-7 WAVs in one zip, named after the samples, with clashes numbered. */
export async function buildLibraryZip(
  library: Pick<SampleLibrary, 'readMd7'>,
  samples: readonly LibrarySample[],
): Promise<Uint8Array> {
  const files: Zippable = {}
  const used = new Set<string>()
  for (const sample of samples) {
    let name = wavName(sample.name)
    for (let n = 2; used.has(name.toLowerCase()); n++) {
      name = wavName(`${sample.name} (${n})`)
    }
    used.add(name.toLowerCase())
    // WAVs barely compress; storing them keeps the zip quick to build.
    files[name] = [await library.readMd7(sample.id), { level: 0 }]
  }
  // Loaded with the first zip, so the zip code stays out of the main chunk.
  const { zipSync } = await import('fflate')
  return zipSync(files)
}

/** `MD7-samples-2026-12-02-1405.zip` style names, in local time. */
export function libraryZipName(now = new Date()): string {
  const pad = (value: number) => String(value).padStart(2, '0')
  return `MD7-samples-${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}.zip`
}
