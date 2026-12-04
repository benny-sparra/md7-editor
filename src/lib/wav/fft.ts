/**
 * An in-place radix-2 FFT, for onset detection (docs/plan/loop-slicing.md §4.1). Small and
 * dependency-free; it only needs to be fast enough for a loop's worth of 1 024-point frames.
 */

/** Twiddle tables by size, since onset detection runs thousands of transforms of one size. */
const tables = new Map<number, { cos: Float64Array; sin: Float64Array; reverse: Uint32Array }>()

function tableFor(size: number) {
  let table = tables.get(size)
  if (table) return table
  const bits = Math.log2(size)
  const cos = new Float64Array(size / 2)
  const sin = new Float64Array(size / 2)
  for (let index = 0; index < size / 2; index++) {
    cos[index] = Math.cos((2 * Math.PI * index) / size)
    sin[index] = -Math.sin((2 * Math.PI * index) / size)
  }
  const reverse = new Uint32Array(size)
  for (let index = 0; index < size; index++) {
    let value = 0
    for (let bit = 0; bit < bits; bit++) value = (value << 1) | ((index >> bit) & 1)
    reverse[index] = value
  }
  table = { cos, sin, reverse }
  tables.set(size, table)
  return table
}

/**
 * Transforms `re` and `im` in place. Their length must be the same power of two.
 *
 * @throws RangeError when the length isn't a power of two
 */
export function fft(re: Float64Array, im: Float64Array): void {
  const size = re.length
  if (size !== im.length || size < 1 || (size & (size - 1)) !== 0) {
    throw new RangeError('fft size must be a power of two')
  }
  const { cos, sin, reverse } = tableFor(size)
  for (let index = 0; index < size; index++) {
    const other = reverse[index]
    if (other > index) {
      ;[re[index], re[other]] = [re[other], re[index]]
      ;[im[index], im[other]] = [im[other], im[index]]
    }
  }
  for (let half = 1; half < size; half *= 2) {
    const step = size / (half * 2)
    for (let start = 0; start < size; start += half * 2) {
      for (let offset = 0; offset < half; offset++) {
        const a = start + offset
        const b = a + half
        const wr = cos[offset * step]
        const wi = sin[offset * step]
        const tr = re[b] * wr - im[b] * wi
        const ti = re[b] * wi + im[b] * wr
        re[b] = re[a] - tr
        im[b] = im[a] - ti
        re[a] += tr
        im[a] += ti
      }
    }
  }
}
