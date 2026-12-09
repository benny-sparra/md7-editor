import { describe, expect, it } from 'vitest'

import { demoTreeDump } from './demo'
import { TreeReader, parseRecord, screenTexts, type TreeReaderEvent } from './tree'

const ROOT = '#O|0|-1|O|0|0|427|141|0|0|000000|255|0a0a0e|255|255|m14|212121|0|0||'
const LABEL = '#O|1|0|L|10|2|90|18|0|0|000000|255|000000|0|255|m12|00ffcc|2|0||FREE PLAY'

function dump(...records: string[]) {
  return [
    '#TREE',
    ...records,
    `#ENDTREE ${records.filter((r) => r.startsWith('#O')).length}`,
    '',
  ].join('\r\n')
}

const trees = (events: TreeReaderEvent[]) => events.filter((e) => e.type === 'tree')
const rejected = (events: TreeReaderEvent[]) =>
  events.flatMap((e) => (e.type === 'rejected' ? [e.reason] : []))

describe('parseRecord', () => {
  it('reads geometry, colours, font and text', () => {
    expect(parseRecord(LABEL)).toMatchObject({
      index: 1,
      parent: 0,
      kind: 'label',
      x1: 10,
      y2: 18,
      fontSize: 12,
      textColour: '00ffcc',
      textAlign: 'center',
      backgroundOpacity: 0,
      text: 'FREE PLAY',
    })
  })

  it('reads arcs, bars and lines', () => {
    const arc = parseRecord(
      '#O|2|0|A|97|33|128|64|0|0|000000|255|ffffff|0|255|m14|212121|0|0|0,135,0,270,135,3,ffaa00,255,12,e0e0e0,0|',
    )
    expect(arc.arc).toEqual({
      start: 0,
      end: 135,
      backgroundStart: 0,
      backgroundEnd: 270,
      rotation: 135,
      indicator: { width: 3, colour: 'ffaa00', opacity: 255 },
      track: { width: 12, colour: 'e0e0e0', opacity: 0 },
    })
    const bar = parseRecord(
      '#O|3|0|B|0|0|50|5|3|0|000000|255|222222|255|255|m14|212121|0|0|-5,-10,10,33ff00,sym|',
    )
    expect(bar.bar).toEqual({ value: -5, min: -10, max: 10, colour: '33ff00', symmetrical: true })
    const line = parseRecord(
      '#O|4|0|N|4|22|85|71|0|0|000000|255|ffffff|0|255|m14|212121|0|0|2,2,00ffcc,1,255|',
    )
    expect(line.line).toMatchObject({ expected: 2, width: 2, rounded: true, points: [] })
  })

  it('accepts records from firmware without the clip-corner field', () => {
    expect(
      parseRecord('#O|1|0|L|10|2|90|18|0|0|000000|255|000000|0|255|m12|00ffcc|1||OLD'),
    ).toMatchObject({ text: 'OLD', clipCorner: false, textAlign: 'left' })
  })

  it.each([
    ['too few fields', '#O|1|0|L|10|2'],
    ['an unknown class', LABEL.replace('|L|', '|Z|')],
    ['a bad colour', LABEL.replace('00ffcc', 'zzzzzz')],
    ['a fractional coordinate', LABEL.replace('|10|2|', '|10.5|2|')],
    ['a huge coordinate', LABEL.replace('|10|2|', '|99999999|2|')],
    ['an inverted box', LABEL.replace('|10|2|90|18|', '|90|2|10|18|')],
    ['an opacity over 255', LABEL.replace('|255|000000|0|', '|999|000000|0|')],
    ['an alignment out of range', LABEL.replace('|2|0||', '|9|0||')],
    ['an arc missing values', ROOT.replace('|O|', '|A|').replace('|0||', '|0|1,2,3|')],
    ['text over 256 characters', `${LABEL}${'x'.repeat(300)}`],
  ])('refuses %s', (_name, record) => {
    expect(() => parseRecord(record)).toThrow('bad-record')
  })
})

describe('TreeReader', () => {
  it('assembles the demo page, however the text is chunked', () => {
    const text = demoTreeDump()
    const whole = new TreeReader().push(text)
    expect(trees(whole)).toHaveLength(1)

    const reader = new TreeReader()
    const pieces: TreeReaderEvent[] = []
    for (let i = 0; i < text.length; i += 7) pieces.push(...reader.push(text.slice(i, i + 7)))
    expect(pieces).toEqual(whole)
  })

  it('collects polyline points and passes log lines through', () => {
    const reader = new TreeReader()
    const events = reader.push(
      dump(
        ROOT,
        'I (60408) SYNTH: motor update',
        '#O|1|0|N|4|22|85|71|0|0|000000|255|ffffff|0|255|m14|212121|0|0|3,2,00ffcc,1,255|',
        '#P|1,2,50,3,51',
        '#P|1,4,52',
      ),
    )
    const [tree] = trees(events)
    expect(tree?.type === 'tree' && tree.tree.nodes[1]?.line?.points).toEqual([
      [2, 50],
      [3, 51],
      [4, 52],
    ])
    expect(events).toContainEqual({ type: 'log', line: 'I (60408) SYNTH: motor update' })
  })

  it('lists label text in paint order', () => {
    const [event] = trees(new TreeReader().push(dump(ROOT, LABEL)))
    expect(event?.type === 'tree' && screenTexts(event.tree)).toEqual(['FREE PLAY'])
  })

  it.each([
    ['a wrong count', ['#TREE', ROOT, '#ENDTREE 5'].join('\n') + '\n', 'count-mismatch'],
    ['a record out of order', dump(ROOT, LABEL.replace('#O|1|', '#O|3|')), 'bad-order'],
    ['a forward parent', dump(ROOT, LABEL.replace('#O|1|0|', '#O|1|1|')), 'bad-order'],
    ['a second root', dump(ROOT, LABEL.replace('#O|1|0|', '#O|1|-1|')), 'bad-order'],
    ['points for a label', dump(ROOT, LABEL, '#P|1,2,3'), 'bad-points'],
    [
      'more points than declared',
      dump(
        ROOT,
        '#O|1|0|N|0|0|9|9|0|0|000000|255|ffffff|0|255|m14|212121|0|0|1,2,00ffcc,1,255|',
        '#P|1,1,1,2,2',
      ),
      'bad-points',
    ],
    [
      'an odd point list',
      dump(
        ROOT,
        '#O|1|0|N|0|0|9|9|0|0|000000|255|ffffff|0|255|m14|212121|0|0|4,2,00ffcc,1,255|',
        '#P|1,1,1,2',
      ),
      'bad-points',
    ],
    ['a malformed record', dump(ROOT, '#O|1|0|L|nope'), 'bad-record'],
    [
      'an endless line',
      `#TREE\n${ROOT}\n${'#O|'.padEnd(9000, '9')}\n#ENDTREE 2\n`,
      'line-too-long',
    ],
  ])('drops a dump with %s', (_name, text, reason) => {
    const events = new TreeReader().push(text)
    expect(trees(events)).toHaveLength(0)
    expect(rejected(events)).toEqual([reason])
  })

  it('drops a dump that never ends its line, then reads the next one', () => {
    const reader = new TreeReader()
    expect(rejected(reader.push(`#TREE\n${ROOT}\n${'x'.repeat(5000)}`))).toEqual([])
    expect(rejected(reader.push('\n#ENDTREE 1\n'))).toEqual(['line-too-long'])
    expect(trees(reader.push(dump(ROOT, LABEL)))).toHaveLength(1)
  })

  it('drops the rest of an overlong line when it ends', () => {
    const reader = new TreeReader()
    expect(reader.push('y'.repeat(5000))).toEqual([])
    expect(reader.push('tail\nI (1) SYNTH: next\n')).toEqual([
      { type: 'log', line: 'I (1) SYNTH: next' },
    ])
  })

  it('refuses more objects than a screen holds', () => {
    const records = [ROOT]
    for (let i = 1; i <= 2001; i++) records.push(LABEL.replace('#O|1|0|', `#O|${i}|0|`))
    expect(rejected(new TreeReader().push(dump(...records)))).toEqual(['too-large'])
  })

  it('starts over when a new dump begins inside an unfinished one', () => {
    const events = new TreeReader().push(`#TREE\n${ROOT}\n${dump(ROOT, LABEL)}`)
    expect(trees(events)).toHaveLength(1)
  })
})
