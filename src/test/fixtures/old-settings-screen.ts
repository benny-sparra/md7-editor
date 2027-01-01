/** The Settings page of firmware before 1.0.5: a box for each row, all on the screen at once. */
import { demoTreeDump, readDump, type DemoObject } from '../../lib/screen/demo.ts'
import { SCREEN_HEIGHT, SCREEN_WIDTH, type ScreenTree } from '../../lib/screen/tree.ts'

const ROWS = [
  ['USB-Audio', 'OFF'],
  ['Dual Out', 'OFF'],
  ['LED Bright', '80%'],
  ['Disc Notch Zero', 'AUX1'],
  ['Diagnostics', 'AUX1'],
  ['Firmware', 'AUX1'],
  ['MIDI Clock', 'Internal'],
]

export function oldSettingsTree(): ScreenTree {
  const objects: DemoObject[] = [
    { parent: -1, cls: 'O', box: [0, 0, SCREEN_WIDTH - 1, SCREEN_HEIGHT - 1] },
  ]
  ROWS.forEach(([name, value], index) => {
    const y = index * 18
    const row = objects.length
    objects.push(
      { parent: 0, cls: 'O', box: [4, y, 423, y + 17], border: [1, '2a2e38'] },
      { parent: row, cls: 'L', box: [13, y, 250, y + 17], text: name },
      { parent: row, cls: 'L', box: [300, y, 414, y + 17], align: 3, text: value },
    )
  })
  objects.push({ parent: 0, cls: 'L', box: [4, 126, 423, 141], text: 'AUX1 = act, M1 = adjust' })
  return readDump(demoTreeDump(objects))
}
