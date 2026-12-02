/**
 * Reads JSON the way cJSON 1.7.19's `cJSON_Parse` does, which is how the firmware reads
 * `load_info.json` (ESP-IDF v5.5.3 bundles that version). It differs from `JSON.parse` where
 * cJSON is lenient:
 *
 * - text after the root value is ignored, and so is everything after a NUL character;
 * - any byte up to 0x20 counts as whitespace, and raw control characters are allowed in strings;
 * - numbers are whatever `strtod` reads (`01`, `1.`, `-.5`);
 * - `\u` escapes with bad hex digits read as NUL, and every string ends at its first NUL, as a C
 *   string does;
 * - when a key appears twice, lookups find the first one.
 *
 * It works on UTF-8 bytes, as cJSON does, so the escape-length checks match byte for byte.
 */

type CJsonValue = null | boolean | number | string | CJsonValue[] | CJsonObject

/** A null-prototype object holding the first value of each key. */
type CJsonObject = { [key: string]: CJsonValue }

export interface CJsonResult {
  value: CJsonValue
  /** Non-whitespace text after the root value, which cJSON ignores. */
  trailing: boolean
  /** Where a key repeats, the later ones that lookups never see, as `slots[0].file`. */
  duplicateKeys: string[]
  /** `JSON.parse` would reject the root value's text: it relies on cJSON's leniency. */
  nonStandard: boolean
}

/** `CJSON_NESTING_LIMIT` */
const NESTING_LIMIT = 1000

const QUOTE = 0x22
const BACKSLASH = 0x5c

const encoder = new TextEncoder()
const decoder = new TextDecoder()

class Fail extends Error {}

const fail = (): never => {
  throw new Fail()
}

const isNumberChar = (byte: number) =>
  (byte >= 0x30 && byte <= 0x39) ||
  byte === 0x2b ||
  byte === 0x2d ||
  byte === 0x2e ||
  (byte | 0x20) === 0x65

/** The longest prefix `strtod` converts, for the characters cJSON hands it. */
const STRTOD = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/

function hex4(bytes: Uint8Array, at: number): number {
  let value = 0
  for (let i = 0; i < 4; i++) {
    const digit = Number.parseInt(String.fromCharCode(bytes[at + i]), 16)
    if (Number.isNaN(digit)) return 0
    value = value * 16 + digit
  }
  return value
}

/** A C string stops at its first NUL. */
const cString = (text: string) => {
  const nul = text.indexOf('\0')
  return nul === -1 ? text : text.slice(0, nul)
}

class Parser {
  private readonly bytes: Uint8Array
  private pos: number
  private depth = 0
  readonly duplicateKeys: string[] = []

  constructor(bytes: Uint8Array, start: number) {
    this.bytes = bytes
    this.pos = start
  }

  get offset() {
    return this.pos
  }

  skipWhitespace() {
    while (this.pos < this.bytes.length && this.bytes[this.pos] <= 0x20) this.pos++
  }

  private startsWith(word: string) {
    for (let i = 0; i < word.length; i++) {
      if (this.bytes[this.pos + i] !== word.charCodeAt(i)) return false
    }
    return true
  }

  value(path: string): CJsonValue {
    for (const [word, value] of [
      ['null', null],
      ['false', false],
      ['true', true],
    ] as const) {
      if (this.startsWith(word)) {
        this.pos += word.length
        return value
      }
    }
    const byte = this.bytes[this.pos]
    if (byte === QUOTE) return this.string()
    if (byte === 0x2d || (byte >= 0x30 && byte <= 0x39)) return this.number()
    if (byte === 0x5b) return this.array(path)
    if (byte === 0x7b) return this.object(path)
    return fail()
  }

  private number(): number {
    let end = this.pos
    while (end < this.bytes.length && isNumberChar(this.bytes[end])) end++
    const text = String.fromCharCode(...this.bytes.subarray(this.pos, end))
    const match = STRTOD.exec(text) ?? fail()
    this.pos += match[0].length
    return Number(match[0])
  }

  private string(): string {
    const { bytes } = this
    // Find the closing quote, stepping over escaped characters.
    let end = this.pos + 1
    while (end < bytes.length && bytes[end] !== QUOTE) {
      if (bytes[end] === BACKSLASH) {
        if (end + 1 >= bytes.length) fail()
        end++
      }
      end++
    }
    if (end >= bytes.length) fail()

    const out: number[] = []
    let at = this.pos + 1
    while (at < end) {
      if (bytes[at] !== BACKSLASH) {
        out.push(bytes[at++])
        continue
      }
      const escape = String.fromCharCode(bytes[at + 1])
      const simple = {
        b: 0x08,
        f: 0x0c,
        n: 0x0a,
        r: 0x0d,
        t: 0x09,
        '"': 0x22,
        '\\': 0x5c,
        '/': 0x2f,
      }[escape]
      if (simple !== undefined) {
        out.push(simple)
        at += 2
      } else if (escape === 'u') {
        at += this.unicodeEscape(at, end, out)
      } else fail()
    }
    this.pos = end + 1
    return cString(decoder.decode(new Uint8Array(out)))
  }

  /** cJSON's `utf16_literal_to_utf8`: returns the bytes consumed. */
  private unicodeEscape(at: number, end: number, out: number[]): number {
    const { bytes } = this
    if (end - at < 6) fail()
    const first = hex4(bytes, at + 2)
    if (first >= 0xdc00 && first <= 0xdfff) fail()
    let codepoint = first
    let length = 6
    if (first >= 0xd800 && first <= 0xdbff) {
      const second = at + 6
      if (end - second < 6 || bytes[second] !== BACKSLASH || bytes[second + 1] !== 0x75) fail()
      const low = hex4(bytes, second + 2)
      if (low < 0xdc00 || low > 0xdfff) fail()
      codepoint = 0x10000 + (((first & 0x3ff) << 10) | (low & 0x3ff))
      length = 12
    }
    out.push(...encoder.encode(String.fromCodePoint(codepoint)))
    return length
  }

  private enter() {
    if (this.depth >= NESTING_LIMIT) fail()
    this.depth++
  }

  private array(path: string): CJsonValue[] {
    this.enter()
    const items: CJsonValue[] = []
    this.pos++
    this.skipWhitespace()
    if (this.bytes[this.pos] !== 0x5d) {
      do {
        if (items.length > 0) this.pos++
        this.skipWhitespace()
        items.push(this.value(`${path}[${items.length}]`))
        this.skipWhitespace()
      } while (this.bytes[this.pos] === 0x2c)
      if (this.bytes[this.pos] !== 0x5d) fail()
    }
    this.pos++
    this.depth--
    return items
  }

  private object(path: string): CJsonObject {
    this.enter()
    const object = Object.create(null) as CJsonObject
    this.pos++
    this.skipWhitespace()
    if (this.bytes[this.pos] !== 0x7d) {
      let first = true
      do {
        if (!first) this.pos++
        first = false
        this.skipWhitespace()
        if (this.bytes[this.pos] !== QUOTE) fail()
        const key = this.string()
        this.skipWhitespace()
        if (this.bytes[this.pos] !== 0x3a) fail()
        this.pos++
        this.skipWhitespace()
        const keyPath = path === '' ? key : `${path}.${key}`
        const value = this.value(keyPath)
        if (key in object) this.duplicateKeys.push(keyPath)
        else object[key] = value
        this.skipWhitespace()
      } while (this.bytes[this.pos] === 0x2c)
      if (this.bytes[this.pos] !== 0x7d) fail()
    }
    this.pos++
    this.depth--
    return object
  }
}

/** Parses `text` as `cJSON_Parse` would; `undefined` where cJSON returns NULL. */
export function parseCJson(text: string): CJsonResult | undefined {
  // The firmware passes a C string, so a NUL ends the text.
  const visible = cString(text)
  const bytes = encoder.encode(visible)
  // cJSON skips a UTF-8 byte order mark only when at least one byte follows it.
  const bom = bytes.length >= 4 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf
  const parser = new Parser(bytes, bom ? 3 : 0)

  let value: CJsonValue
  let from: number
  try {
    parser.skipWhitespace()
    from = parser.offset
    value = parser.value('')
  } catch (error) {
    if (error instanceof Fail) return undefined
    throw error
  }
  const to = parser.offset

  let nonStandard = false
  try {
    JSON.parse(decoder.decode(bytes.subarray(from, to)))
  } catch {
    nonStandard = true
  }
  const rest = decoder.decode(bytes.subarray(to)) + text.slice(visible.length)
  return {
    value,
    // eslint-disable-next-line no-control-regex
    trailing: /[^\x00-\x20]/.test(rest),
    duplicateKeys: parser.duplicateKeys,
    nonStandard,
  }
}
