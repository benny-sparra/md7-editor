/**
 * Whether the browser has already granted MIDI access, so asking for it won't show a prompt.
 * False wherever the browser can't say.
 */
export async function isMidiAllowed(): Promise<boolean> {
  try {
    // With SysEx, as `WebMidiAccess.open` asks for it: a grant without SysEx doesn't count.
    const descriptor = { name: 'midi' as const, sysex: true }
    return (await navigator.permissions.query(descriptor)).state === 'granted'
  } catch {
    return false
  }
}
