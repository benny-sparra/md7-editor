import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it } from 'vitest'

import { fakeDevice } from '@/hooks/test/fake-device'
import { DeviceProvider } from '@/lib/device/device-provider'
import { createMidiLog } from '@/lib/midi/midi-log'
import { MidiParser } from '@/lib/midi/parse'
import { MidiLogDialog } from '@/components/shell/midi-log-dialog'

afterEach(cleanup)

function renderLog(bytes: number[][]) {
  const parser = new MidiParser()
  const log = createMidiLog()
  bytes.forEach((message, index) =>
    parser.push(message, 100 + index * 10).forEach((event) => log.append(event)),
  )
  const device = fakeDevice()
  render(
    <DeviceProvider device={device}>
      <MidiLogDialog open log={log} input="MD-7 MIDI + HID" onClose={() => {}} />
    </DeviceProvider>,
  )
  return device
}

describe('MidiLogDialog', () => {
  it('offers no save while the log is empty', () => {
    renderLog([])
    expect(screen.getByText('Nothing received yet. Play a key on the MD-7.')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Save as JSON' })).toBeNull()
  })

  it('lets the keyboard reach the log, to scroll it', async () => {
    renderLog([[0x90, 60, 100]])
    const log = screen.getByRole('region', { name: 'MIDI message log' })
    screen.getByRole('button', { name: 'Close' }).focus()
    await userEvent.tab()
    expect(document.activeElement).toBe(log)
  })

  it('saves the log as a JSON capture from the keyboard', async () => {
    const device = renderLog([
      [0x90, 60, 100],
      [0xb0, 1, 100],
    ])
    const save = screen.getByRole('button', { name: 'Save as JSON' })
    save.focus()
    await userEvent.keyboard('{Enter}')

    expect(device.downloads).toHaveLength(1)
    const [{ bytes, fileName, type }] = device.downloads
    expect(fileName).toMatch(/^md7-midi-\d{8}-\d{6}\.json$/)
    expect(type).toBe('application/json')
    const capture = JSON.parse(new TextDecoder().decode(bytes))
    expect(capture.input).toBe('MD-7 MIDI + HID')
    expect(capture.messages).toEqual([
      [0, 0x90, 60, 100],
      [10, 0xb0, 1, 100],
    ])
  })
})
