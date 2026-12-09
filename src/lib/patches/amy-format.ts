/**
 * Number formatting shared by the AMY wire-string converters (`juno-amy.ts`, `dx7-amy.ts`): the
 * way Python's `%` operator and AMY's own `amy.trunc` print numbers, so a converted patch matches
 * upstream's output byte for byte. Ported from `amy/__init__.py` (MIT, see THIRD_PARTY_NOTICES.md).
 */

/**
 * The whole and fraction digits of |x|'s exact binary value, which needs up to ~60 decimals here.
 * ES2018 raised `toFixed`'s limit from 20 to 100; the lint rule still checks the old one.
 */
export const exactDigits = (x: number) =>
  // oxlint-disable-next-line number-arg-out-of-range
  Math.abs(x).toFixed(100).split('.') as [string, string]

/**
 * Python's `'%.Nf' % x`: the double's exact value rounded to `places` decimals, ties to even, and
 * the sign kept on negative zero.
 */
export function fixed(x: number, places: number): string {
  const negative = x < 0 || Object.is(x, -0)
  const [whole, fraction] = exactDigits(x)
  const rest = fraction.slice(places)
  const half = '5'.padEnd(rest.length, '0')
  let digits = BigInt(whole + fraction.slice(0, places))
  if (rest > half || (rest === half && digits % 2n === 1n)) digits += 1n
  const text = digits.toString().padStart(places + 1, '0')
  const point = text.length - places
  return (negative ? '-' : '') + text.slice(0, point) + (places ? '.' + text.slice(point) : '')
}

export const stripZeros = (text: string) =>
  text.includes('.') ? text.replace(/0+$/, '').replace(/\.$/, '') : text

/** `amy.trunc`: at most 6 decimals, trailing zeros dropped. */
export const trunc = (x: number) => stripZeros(fixed(x, 6))

/** Python's `'%d' % x` for a float. */
export const int = (x: number) => String(Math.trunc(x))
