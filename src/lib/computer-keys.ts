/**
 * Computer-keyboard keys for the kit's 13 keys, C4–C5, laid out as a DAW's musical typing: the
 * home row from A plays the white keys and the row above plays the black ones. Keys are matched by
 * `KeyboardEvent.code`, the physical key, so the shape holds on any keyboard layout.
 */
export const KIT_KEY_CODES = [
  'KeyA',
  'KeyW',
  'KeyS',
  'KeyE',
  'KeyD',
  'KeyF',
  'KeyT',
  'KeyG',
  'KeyY',
  'KeyH',
  'KeyU',
  'KeyJ',
  'KeyK',
] as const

/** Move the Synth screen's keys down or up an octave. */
export const OCTAVE_DOWN_CODE = 'KeyZ'
export const OCTAVE_UP_CODE = 'KeyX'

/** The kit key a physical key plays, or null. */
export function kitKeyForCode(code: string): number | null {
  const key = (KIT_KEY_CODES as readonly string[]).indexOf(code)
  return key < 0 ? null : key
}

/** What the layout prints on a physical letter key; its QWERTY letter without a layout map. */
export function codeLabel(code: string, layout?: ReadonlyMap<string, string>) {
  return (layout?.get(code) ?? code.slice(3)).toUpperCase()
}

/** The label of the physical key that plays a kit key. */
export function computerKeyLabel(key: number, layout?: ReadonlyMap<string, string>) {
  return codeLabel(KIT_KEY_CODES[key], layout)
}
