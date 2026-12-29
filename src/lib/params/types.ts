/** Which editor screen a parameter belongs to (spec §9). */
type ParamGroup = 'sound' | 'effects' | 'settings' | 'looper'

/**
 * What the firmware still needs before the editor can drive a parameter (spec §9). The UI shows
 * "Needs firmware update" for any parameter with `available: false`.
 */
export type FirmwareRequirement =
  /** The MD-7 must accept the change over USB/BLE MIDI (Program Change, CC or SysEx). */
  | 'midiInput'
  /** Board C drops `PARAM_FX_*` today (ref 04 §5). */
  | 'boardCEffects'
  /** The MD-7's parameter pages don't include it yet (MIDI config and volumes, spec §5). */
  | 'settingsPage'

/** Where a value lives in the SysEx parameter pages (`doc/sysex_implementation.md` §5). */
interface ParamAddress {
  readonly page: number
  readonly id: number
}

/** How the value reaches the hardware once a transport exists. */
type ParamWire =
  /** Board A → C `CMD_SET_PARAM 0x33 {paramId, value}` (ref 03, `param_id_t`). */
  | { readonly kind: 'setParam'; readonly paramId: number }
  /** Another Board A → C UART command (ref 03 command table). */
  | { readonly kind: 'command'; readonly command: number }
  /** Applied on Board B (motor laws, ref 07). */
  | { readonly kind: 'boardB' }
  /** Board A local state (for example the LEDs). */
  | { readonly kind: 'boardA' }

/** Display units as codes; the UI turns them into text. */
export type ParamUnit =
  'hz' | 'ms' | 'seconds' | 'q' | 'octaves' | 'percent' | 'midiChannel' | 'bpm'

/**
 * A formatted value, as data. `number` values are already scaled to `unit` and rounded to
 * `fractionDigits`; `option` values name an i18n key.
 */
export type ParamDisplay =
  | {
      readonly kind: 'number'
      readonly value: number
      readonly unit?: ParamUnit
      readonly fractionDigits: number
      /** Show a leading "+" for positive values. */
      readonly signed?: boolean
    }
  | { readonly kind: 'option'; readonly labelKey: string }

/** A data-only definition of one control on the MD-7. */
export interface ParamDef {
  /** Stable id, unique across all groups. */
  readonly id: string
  readonly group: ParamGroup
  /** i18n key for the control's label. */
  readonly labelKey: string
  /** Raw range, inclusive, in the units the wire carries. */
  readonly min: number
  readonly max: number
  /** Raw default as Board A starts it (or the firmware default when Board A has none). */
  readonly default: number
  /** i18n keys for each raw value from `min`, for enumerated parameters. */
  readonly options?: readonly string[]
  readonly wire: ParamWire
  /** Set for what the editor can read and change over SysEx; the rest is in `requires`. */
  readonly address?: ParamAddress
  readonly requires: readonly FirmwareRequirement[]
  /** Turns a raw value (clamped to the range) into display data. */
  readonly format: (raw: number) => ParamDisplay
}
