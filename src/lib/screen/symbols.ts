/**
 * LVGL draws its symbols (`LV_SYMBOL_*`) from Font Awesome glyphs in the Private Use Area, which
 * no web font here has. Swap the ones a music UI uses for Unicode look-alikes and drop the rest.
 */
const SYMBOLS: Record<number, string> = {
  0xf001: '♪', // audio
  0xf00c: '✓', // ok
  0xf00d: '✕', // close
  0xf021: '↻', // refresh
  0xf048: '⏮', // prev
  0xf04b: '▶', // play
  0xf04c: '⏸', // pause
  0xf04d: '■', // stop
  0xf051: '⏭', // next
  0xf053: '◀', // left
  0xf054: '▶', // right
  0xf067: '+', // plus
  0xf068: '−', // minus
  0xf071: '⚠', // warning
  0xf074: '⇄', // shuffle
  0xf077: '▲', // up
  0xf078: '▼', // down
  0xf079: '↺', // loop
}

export function lvglText(text: string): string {
  return text.replace(/[\ue000-\uf8ff]/g, (glyph) => SYMBOLS[glyph.charCodeAt(0)] ?? '')
}
