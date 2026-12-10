/** Which MD-7 modes use the data each screen edits, for the screens' signposts. */

/** The modes in the device's Fn menu that a signpost can name, in menu order. */
export type DeviceMode =
  'freePlay' | 'drumLooper' | 'beatSampler' | 'sequencer' | 'turntable' | 'midiUsb'

/** The data a signpost is about. */
export type DeviceData = 'set' | 'slots' | 'kit' | 'factoryPatches'

/**
 * Turntable plays WAVs from the card's top folder, which no set lists (ref 05 §7), and MIDI / USB
 * uses none of this data (ref 05 §9), so neither appears here.
 */
export const MODES_USING: Record<DeviceData, readonly DeviceMode[]> = {
  // Everything in `load_info.json`: the slots and the kit (ref 06 §5).
  set: ['freePlay', 'drumLooper', 'beatSampler', 'sequencer'],
  // Free Play's sound browser (ref 05 §2.1), looper voices (§5), kit keys (§6), sampler tracks (§4).
  slots: ['freePlay', 'drumLooper', 'beatSampler', 'sequencer'],
  // The key-to-slot map (ref 06 §5). Sequencer tracks keep key maps of their own (ref 05 §4.1).
  kit: ['beatSampler'],
  // Patches 0–257: Free Play (ref 05 §2.1) and the sequencer's note tracks (§4.1).
  factoryPatches: ['freePlay', 'sequencer'],
}
