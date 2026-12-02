import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { OUTPUT, parsePatchNames, render } from './gen-patches.ts'

const committed = readFileSync(OUTPUT, 'utf8')
const committedNames = [...committed.matchAll(/name: (['"])(.*)\1 \},$/gm)].map((m) =>
  m[2].replace(/\\(.)/g, '$1'),
)

describe('gen-patches', () => {
  it('reads the s_patch_names table, collapsing padded spaces', () => {
    const rows = Array.from({ length: 258 }, (_, i) => `    /* ${i} */ "Patch ${i}",`)
    rows[128] = '    /* 128 */ "DX7 BRASS   1",'
    rows[110] = `    /* 110 */ "Juno B67 Surf's Up",`
    const header = `static const char * const s_patch_names[258] = {\n${rows.join('\n')}\n};\n`
    const names = parsePatchNames(header)
    expect(names).toHaveLength(258)
    expect(names[128]).toBe('DX7 BRASS 1')
    expect(names[110]).toBe("Juno B67 Surf's Up")
  })

  it('rejects a table of the wrong length', () => {
    expect(() => parsePatchNames('s_patch_names[1] = { "only" };')).toThrow(
      'expected 258 patch names, found 1',
    )
  })

  it('produced the committed factory.ts', () => {
    expect(committedNames).toHaveLength(258)
    expect(render(committedNames)).toBe(committed)
  })
})
