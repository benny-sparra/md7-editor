import { describe, expect, it } from 'vitest'

import { demoTree, drumLooperTree, sequencerTree } from './demo'
import { findLooperRows } from './looper'

const looper = (names: string[]) =>
  drumLooperTree({ steps: Array.from({ length: 16 }, () => 0), playing: 0, tempo: 120, names })

describe('findLooperRows', () => {
  it('finds the seven voices and their sixteen steps, whatever the drums are called', () => {
    const names = ['My sample', 'Kick', 'Kick', '- empty -', 'Ride', '12', 'Clap']
    const rows = findLooperRows(looper(names))!
    expect(rows.map((row) => row.name)).toEqual(names)
    expect(rows.map((row) => row.colour).slice(0, 2)).toEqual(['00ffcc', 'ff4466'])
    expect(rows.map((row) => row.steps.length)).toEqual(Array.from({ length: 7 }, () => 16))
    expect(rows[0].voice).toEqual({ x: 0, y: 23, width: 58, height: 17 })
    expect(rows[0].steps[0]).toEqual({ x: 58, y: 23, width: 23, height: 17 })
    expect(rows[6].steps[15]).toEqual({ x: 403, y: 125, width: 23, height: 17 })
  })

  it('finds nothing on another page, or a page laid out some other way', () => {
    expect(findLooperRows(demoTree())).toBeNull()
    expect(findLooperRows(sequencerTree())).toBeNull()
    expect(findLooperRows({ nodes: [] })).toBeNull()
    const tree = drumLooperTree()
    tree.nodes.find((node) => node.x1 === 58 && node.y1 === 23)!.y1 = 24
    expect(findLooperRows(tree)).toBeNull()
  })
})
