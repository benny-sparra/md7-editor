/**
 * Whether the browser has already granted MIDI access, so asking for it won't show a prompt.
 * False wherever the browser can't say.
 */
export async function isMidiAllowed(): Promise<boolean> {
  try {
    // Without SysEx, which is a stronger permission the app doesn't ask for.
    const descriptor = { name: 'midi' as const, sysex: false }
    return (await navigator.permissions.query(descriptor)).state === 'granted'
  } catch {
    return false
  }
}
