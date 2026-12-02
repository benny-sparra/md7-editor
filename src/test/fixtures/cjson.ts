/**
 * Reproduces cJSON's `cJSON_Print` (formatted) output, which is how the MD-7 firmware writes
 * `load_info.json` (`load_info.c` `load_info_write_json`). Used to build byte-exact fixture
 * manifests. Rules, from cJSON's `print_object` / `print_array`:
 *
 * - Objects: `{`, newline, each member indented with one tab per depth as `"key":<TAB>value`,
 *   members separated by `,` + newline, then the closing `}` indented one level less.
 * - Arrays stay on one line: `[a, b, c]`, and `[]` when empty. Objects inside them still break
 *   lines, indented by the combined depth.
 * - No trailing newline. Integral numbers print as integers.
 *
 * The WP7 conformance harness checks this against the real cJSON.
 */

// `object` rather than an index signature, so typed records such as `SlotRecord` are accepted.
type JsonValue = string | number | boolean | null | JsonValue[] | object

function printString(value: string): string {
  let out = '"'
  for (const char of value) {
    const code = char.charCodeAt(0)
    if (char === '"') out += '\\"'
    else if (char === '\\') out += '\\\\'
    else if (char === '\b') out += '\\b'
    else if (char === '\f') out += '\\f'
    else if (char === '\n') out += '\\n'
    else if (char === '\r') out += '\\r'
    else if (char === '\t') out += '\\t'
    else if (code < 0x20) out += `\\u${code.toString(16).padStart(4, '0')}`
    else out += char
  }
  return `${out}"`
}

function printNumber(value: number): string {
  if (!Number.isFinite(value)) return 'null'
  if (Number.isInteger(value)) return String(value)
  // cJSON tries %1.15g, then %1.17g if that doesn't round-trip.
  const short = Number(value.toPrecision(15))
  return String(short === value ? short : Number(value.toPrecision(17)))
}

function print(value: JsonValue, depth: number): string {
  if (value === null) return 'null'
  if (typeof value === 'boolean') return value ? 'true' : 'false'
  if (typeof value === 'number') return printNumber(value)
  if (typeof value === 'string') return printString(value)
  if (Array.isArray(value)) {
    return `[${value.map((item) => print(item, depth + 1)).join(', ')}]`
  }
  const inner = depth + 1
  const members = Object.entries(value as Record<string, JsonValue>).map(
    ([key, item]) => `${'\t'.repeat(inner)}${printString(key)}:\t${print(item, inner)}`,
  )
  const body = members.length ? `${members.join(',\n')}\n` : ''
  return `{\n${body}${'\t'.repeat(depth)}}`
}

export function cjsonPrint(value: JsonValue): string {
  return print(value, 0)
}
