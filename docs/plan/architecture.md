# Architecture

The interfaces below are **proposals for WP0**. WP0 turns them into real code, and the other packages
build against that code, not against this page. Names follow the repo's conventions (`@/` alias,
tests beside the code).

## 1. Layers

```
┌───────────────────────────── src/components/ ─────────────────────────────┐
│ Plain UI now, designed UI later. Only layer that renders text via t().     │
├───────────────────────────── src/hooks/ ──────────────────────────────────┤
│ Headless state + actions: useCard, useSlots, useKit, useImport,            │
│ useMonitor, usePatches, useWorkspace. Receive adapters from context.       │
├───────────────────────────── src/lib/ (domain) ───────────────────────────┤
│ card/  wav/  midi/  patches/  params/  workspace/  — pure TypeScript       │
├───────────────────────────── src/lib/*/adapters ──────────────────────────┤
│ Real: File System Access, OPFS, IndexedDB, webmidi                          │
│ Fake: in-memory card, virtual MD-7, in-memory workspace                     │
└─────────────────────────────────────────────────────────────────────────────┘
```

Adapters are supplied through one React context, `DeviceProvider`, so tests, a dev "emulator mode"
and production differ only in what's passed in.

## 2. Shared types (WP0 creates these)

```ts
// src/lib/card/types.ts
export type SlotNumber = number // 258..359
export const SLOT_MIN = 258
export const SLOT_MAX = 359
export const KIT_EMPTY = 65535
export const KIT_KEYS = 13 // index 0 = C4 (note 60) … 12 = C5 (note 72)

export interface LoadInfo {
  version: 3
  trim_unit: 'frames'
  kit: number[] // length 13, SlotNumber or KIT_EMPTY
  slots: SlotRecord[]
}

export interface SlotRecord {
  slot: SlotNumber
  file: string
  start: number
  end: number // exclusive, 0 = end of file
  sample_rate_hz: number
  channels: number
  frames: number
  duration_ms: number
  pitch: { mode: 'original' | 'key-track'; base_note: number; fine_cents: number }
}

// src/lib/wav/types.ts: what WAV parsing tells the rest of the app
export interface WavInfo {
  formatTag: number // 1 = PCM, 0xfffe = extensible, 3 = float…
  bitsPerSample: number
  channels: number
  sampleRate: number
  frames: number
  dataOffset: number
  dataBytes: number
  fmtBeforeData: boolean
}

// src/lib/card/validate.ts: issues are codes plus data, translated in the UI
export type Severity = 'error' | 'warning' | 'info'
export interface Issue {
  code: IssueCode // e.g. 'wav.extensible', 'path.too-long', 'folder.over-32'
  severity: Severity
  path?: string
  slot?: SlotNumber
  data?: Record<string, number | string>
}
```

`validate()` takes the parsed manifest, a file listing and a `Map<path, WavInfo>`. It does not read
files itself, which keeps it synchronous and lets WP1 and WP3 work in parallel.

## 3. Adapter interfaces

```ts
// src/lib/card/card-store.ts
export interface CardEntry {
  path: string // relative to card root, '/'-separated
  kind: 'file' | 'dir'
  size?: number
}

export interface CardStore {
  readonly label: string // folder name shown to the user
  readonly writable: boolean
  list(dir?: string): Promise<CardEntry[]> // one level, unsorted like the device
  walk(): AsyncIterable<CardEntry> // whole tree
  read(path: string): Promise<Uint8Array>
  readRange(path: string, offset: number, length: number): Promise<Uint8Array> // WAV headers
  write(path: string, data: Uint8Array | string): Promise<void>
  remove(path: string): Promise<void>
  rename(from: string, to: string): Promise<void> // atomic manifest save
}
// Implementations: FsaCardStore (showDirectoryPicker), OpfsCardStore (tests, demo card),
// MemoryCardStore (unit tests). Later: UploadCardStore (read-only) + staged writes → zip.

// src/lib/midi/midi-access.ts
export interface MidiInputInfo {
  id: string
  name: string
  manufacturer: string
  state: 'connected' | 'disconnected'
}

export interface MidiAccess {
  inputs(): MidiInputInfo[]
  onInputsChanged(listener: () => void): () => void
  listen(inputId: string, listener: (bytes: Uint8Array, timestamp: number) => void): () => void
}
// Implementations: WebMidiAccess (webmidi), VirtualMidiAccess (hosts one or more virtual MD-7s).

// src/lib/workspace/types.ts (implemented by WP6 in sample-library.ts)
export interface LibrarySample {
  id: string // content hash
  name: string
  source: { fileName: string; info: WavInfo | null; decodedFrom?: string }
  md7: { opfsPath: string; info: WavInfo } // canonical 16-bit PCM copy
  tags: string[]
  addedAt: number
}

export interface SampleLibrary {
  add(name: string, original: Uint8Array, md7: Uint8Array, info: WavInfo): Promise<LibrarySample>
  list(query?: { text?: string; tag?: string }): Promise<LibrarySample[]>
  read(id: string): Promise<Uint8Array>
  remove(id: string): Promise<void>
  usage(): Promise<{ used: number; quota: number; persisted: boolean }>
}
// Implementations: OpfsIdbSampleLibrary, MemorySampleLibrary.
```

## 4. The virtual MD-7

```ts
// src/lib/midi/midi-access.ts (implemented by WP4 in virtual-md7.ts)
export interface VirtualMd7 {
  readonly input: MidiInputInfo // name 'MD-7 MIDI + HID' (or 'MD-7 MIDI' for BLE)
  channel: number // 1..16, like the device's MIDI page
  press(note: number, velocity?: number): void // emits 9n note vel, then Bn 01 vel
  release(note: number): void // emits 8n note 00, then Bn 01 00
  allNotesOff(): void // emits Bn 7B 00
  disconnect(): void
  reconnect(): void
  play(script: Md7Script): Promise<void> // timed sequences for tests and demos
}
```

It reproduces what `midi_out.c` sends, byte for byte (ref 02 §4). Once firmware supports input
(issue #1), the same object gains a receive side so the gated screens can be built against it.

## 5. Folder ownership

Each work package owns its folders. A session only edits its own folders, plus the shared files WP0
creates, and only when its prompt says so.

| Path                                                                                                                                                                                                                                      | Owner |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- |
| `src/lib/card/types.ts`, `card-store.ts`, `memory-card-store.ts`, `src/lib/wav/types.ts`, `src/lib/midi/midi-access.ts`, `src/lib/workspace/types.ts`, `src/test/**`, `e2e/support/`, `package.json`, `playwright.config.ts`, `AGENTS.md` | WP0   |
| `src/lib/card/` (model, parse, serialise, validate)                                                                                                                                                                                       | WP1   |
| `src/lib/card/adapters/`                                                                                                                                                                                                                  | WP2   |
| `src/lib/wav/`                                                                                                                                                                                                                            | WP3   |
| `src/lib/midi/` (except the interface)                                                                                                                                                                                                    | WP4   |
| `src/lib/patches/`, `src/lib/params/`                                                                                                                                                                                                     | WP5   |
| `src/lib/workspace/` implementations                                                                                                                                                                                                      | WP6   |
| `conformance/`, `.github/workflows/conformance.yml`                                                                                                                                                                                       | WP7   |
| `src/hooks/`, `src/lib/device/` (provider)                                                                                                                                                                                                | WP8   |
| `src/lib/record/` (recording an audio input, [recording.md](recording.md))                                                                                                                                                                | WP8   |
| `src/components/`, `src/App.tsx`, `src/i18n/locales/`, `e2e/` journeys                                                                                                                                                                    | WP9   |
| `src/lib/sets/types.ts`, `src/lib/sets/memory-set-store.ts` (Sets' shared types, [sets-build.md](sets-build.md) §3)                                                                                                                       | SET0  |
| `src/lib/workspace/set-store.ts`, the `db.ts` migration to v3                                                                                                                                                                             | SET1  |
| `src/lib/sets/` (sync and import)                                                                                                                                                                                                         | SET2  |

`package.json` and the lockfile are **only edited in WP0**, which adds every dependency phase 1
needs (`idb`, a zip library, a fake IndexedDB for tests), so parallel sessions never conflict on
the lockfile. A session that discovers it needs another package says so in its final report instead
of adding one.
