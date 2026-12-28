/**
 * The tempo, key and one-shot flag sample packs store inside a file (docs/plan/import-metadata.md
 * §3): the `acid` and `smpl` chunks of a WAV, and the Apple Loops `basc` chunk of an AIFF.
 *
 * Everything here is untrusted, and real files hold plenty that is wrong: `acid` chunks with
 * uninitialised flags, and one-shots that all claim 120 BPM. A value that doesn't make sense is
 * left out; nothing here fails or throws.
 */
import { isAiff, readExtended } from '@/lib/wav/aiff'
import { BPM_RANGE, type MusicalKey, type SampleMusic } from '@/lib/wav/types'

const FORM_HEADER_BYTES = 12
const CHUNK_HEADER_BYTES = 8
/** Far more than any real file has, so one made of tiny chunks can't hold the import up. */
const CHUNKS_MAX = 4096
const ACID_BYTES = 24
const ACID_ONE_SHOT = 0x01
const ACID_ROOT_SET = 0x02
/** Flags have only been seen in the low byte. Any above it mean the chunk was never filled in. */
const ACID_FLAGS_MAX = 0xff
/** Up to and including `smpl`'s MIDI unity note. */
const SMPL_MIN_BYTES = 16
/** What most writers put in `smpl` when nobody chose a note, so it says nothing. */
const SMPL_DEFAULT_NOTE = 60
/** Up to and including `basc`'s loop flag. */
const BASC_MIN_BYTES = 18
const COMM_MIN_BYTES = 18

/** `bpm` to two decimals, or undefined when it isn't a believable tempo. */
export function cleanBpm(bpm: number): number | undefined {
  const rounded = Math.round(bpm * 100) / 100
  return rounded >= BPM_RANGE.min && rounded <= BPM_RANGE.max ? rounded : undefined
}

/** The key of MIDI note `note`. 0 means "not set" in every one of these chunks. */
const keyOfNote = (note: number, minor?: boolean): MusicalKey | undefined =>
  note > 0 && note <= 127
    ? { tonic: note % 12, ...(minor === undefined ? {} : { minor }) }
    : undefined

/** `music` without the fields that are undefined. */
function known({
  bpm,
  key,
  oneShot,
}: { [K in keyof SampleMusic]: SampleMusic[K] | undefined }): SampleMusic {
  return {
    ...(bpm === undefined ? {} : { bpm }),
    ...(key === undefined ? {} : { key }),
    ...(oneShot === undefined ? {} : { oneShot }),
  }
}

/** The first whole chunk with each id. A chunk that runs past the end of the file ends the walk. */
function chunksOf(bytes: Uint8Array, view: DataView, littleEndian: boolean) {
  const found = new Map<string, DataView>()
  let offset = FORM_HEADER_BYTES
  for (let count = 0; count < CHUNKS_MAX; count++) {
    if (offset + CHUNK_HEADER_BYTES > bytes.length) break
    const id = String.fromCharCode(...bytes.subarray(offset, offset + 4))
    const size = view.getUint32(offset + 4, littleEndian)
    const body = offset + CHUNK_HEADER_BYTES
    if (body + size > bytes.length) break
    if (!found.has(id)) found.set(id, new DataView(bytes.buffer, bytes.byteOffset + body, size))
    offset = body + size + (size & 1)
  }
  return found
}

/** `acid`: flags, root note, two unknown fields, beats, metre, then the tempo as a float. */
function readAcid(chunk: DataView | undefined): SampleMusic {
  if (!chunk || chunk.byteLength < ACID_BYTES) return {}
  const flags = chunk.getUint32(0, true)
  if (flags > ACID_FLAGS_MAX) return {}
  const oneShot = (flags & ACID_ONE_SHOT) !== 0
  const beats = chunk.getUint32(12, true)
  return known({
    // A one-shot's tempo is only whatever the tool that wrote it was set to.
    bpm: oneShot ? undefined : cleanBpm(chunk.getFloat32(20, true)),
    key: (flags & ACID_ROOT_SET) !== 0 ? keyOfNote(chunk.getUint16(4, true)) : undefined,
    // A loop counts its beats, so a chunk without either says nothing.
    oneShot: oneShot ? true : beats > 0 ? false : undefined,
  })
}

/** `smpl`: only the MIDI unity note, the pitch the sample was recorded at. */
function readUnityNote(chunk: DataView | undefined): SampleMusic {
  if (!chunk || chunk.byteLength < SMPL_MIN_BYTES) return {}
  const note = chunk.getUint32(12, true)
  return note === SMPL_DEFAULT_NOTE ? {} : known({ key: keyOfNote(note) })
}

/**
 * `basc`: a version, beats, root note, scale (1 minor, 2 major, 3 neither, 4 both), metre, and 1
 * for a loop or 2 for a one-shot. It holds no tempo, so that comes from the beats and the length.
 */
function readBasc(chunk: DataView | undefined, common: DataView | undefined): SampleMusic {
  if (!chunk || chunk.byteLength < BASC_MIN_BYTES) return {}
  const beats = chunk.getUint32(4)
  const scale = chunk.getUint16(10)
  const kind = chunk.getUint16(16)
  let bpm: number | undefined
  if (kind !== 2 && beats > 0 && common && common.byteLength >= COMM_MIN_BYTES) {
    const seconds = common.getUint32(2) / readExtended(common, 8)
    bpm = cleanBpm((beats * 60) / seconds)
  }
  return known({
    bpm,
    key: keyOfNote(chunk.getUint16(8), scale === 1 ? true : scale === 2 ? false : undefined),
    oneShot: kind === 2 ? true : kind === 1 ? false : undefined,
  })
}

/** What a whole WAV or AIFF file says of its tempo and key. Empty when it says nothing. */
export function readLoopInfo(bytes: Uint8Array): SampleMusic {
  if (bytes.length < FORM_HEADER_BYTES) return {}
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (isAiff(bytes)) {
    const chunks = chunksOf(bytes, view, false)
    return readBasc(chunks.get('basc'), chunks.get('COMM'))
  }
  // 'RIFF' and 'WAVE'.
  if (view.getUint32(0) !== 0x52494646 || view.getUint32(8) !== 0x57415645) return {}
  const chunks = chunksOf(bytes, view, true)
  return { ...readUnityNote(chunks.get('smpl')), ...readAcid(chunks.get('acid')) }
}
