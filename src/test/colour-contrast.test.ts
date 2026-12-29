import { describe, expect, it } from 'vitest'

import { PAD_COLOURS, SPREAD_LEVEL } from '@/lib/md7-stage'

// Vitest empties CSS, even `?raw` imports, so the stylesheet is read from disk (Vitest runs from
// the repository root). The app's tsconfig has no Node types, hence the declaration.
declare const process: {
  getBuiltinModule(id: 'node:fs'): { readFileSync(path: string, encoding: 'utf8'): string }
}
const read = (path: string) => process.getBuiltinModule('node:fs').readFileSync(path, 'utf8')
const stylesheet = read('src/index.css')

/*
 * WCAG 2.2 AA contrast for the theme, checked against the tokens in `src/index.css` rather than
 * rendered pixels: jsdom has no layout, so axe cannot judge colour here.
 *
 * Each pairing below is one the UI renders. When a component puts a token on a new surface, add
 * the pairing here.
 */

const TEXT = 4.5 // 1.4.3, normal-size text
const NON_TEXT = 3 // 1.4.11, icons, control boundaries, focus rings and state indicators

const tokens = new Map(
  [...stylesheet.matchAll(/--color-([\w-]+):\s*(#[0-9a-f]{6});/gi)].map(([, name, value]) => [
    name,
    value,
  ]),
)

function colour(name: string): string {
  const value = tokens.get(name)
  if (!value) throw new Error(`--color-${name} is not a hex colour in src/index.css`)
  return value
}

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = Number.parseInt(hex.slice(i, i + 2), 16) / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

function contrast(a: string, b: string): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (light + 0.05) / (dark + 0.05)
}

/** Where the app's ink and controls sit. */
const surfaces = [
  'background',
  'surface',
  'raised',
  'raised-hover',
  'well',
  'chrome',
  'tone-samples-wash',
  'tone-patches-wash',
]

const OCTAVES = ['octave-down-2', 'octave-down-1', 'octave-0', 'octave-up-1', 'octave-up-2']

const DIALS = [
  'dial-bend',
  'dial-mod',
  'dial-filter',
  'dial-resonance',
  'dial-envelope',
  'dial-keyboard',
  'dial-type',
  'dial-vibrato',
  'dial-attack',
  'dial-decay',
  'dial-sustain',
  'dial-release',
]

type Pairing = { foreground: string; background: string; minimum: number }

const pairings: Pairing[] = [
  // The edge around the chosen row of the guide's mode menu.
  { foreground: 'device-menu', background: 'well', minimum: NON_TEXT },
  // Body text, headings, hints, links and the severities, on every surface.
  ...[
    'foreground',
    'heading',
    'surface-foreground',
    'muted-foreground',
    'glow',
    'accent',
    'error',
    'warning',
    'info',
    // The nav's screen tones (track number and current-screen bar).
    'tone-card',
    'tone-samples',
    'tone-kit',
    'tone-patches',
  ].flatMap((foreground) =>
    surfaces.map((background) => ({ foreground, background, minimum: TEXT })),
  ),
  // The header, footer, nav and title bars, and the header's Set switcher on its well.
  ...['chrome-ink', 'chrome-ink-muted'].flatMap((foreground) =>
    ['chrome', 'chrome-groove', 'well'].map((background) => ({
      foreground,
      background,
      minimum: TEXT,
    })),
  ),
  // The primary action's label in each of its states, in signal orange and each screen tone, and an
  // orange title bar's.
  ...[
    'signal',
    'accent',
    'accent-hover',
    'accent-active',
    ...['samples', 'kit', 'patches'].flatMap((tone) =>
      ['', '-hover', '-active'].map((state) => `tone-${tone}${state}`),
    ),
  ].map((background) => ({
    foreground: 'on-accent',
    background,
    minimum: TEXT,
  })),
  // Key cap legends on the virtual MD-7, and a patch switch's selected position.
  { foreground: 'key-ink', background: 'key', minimum: TEXT },
  { foreground: 'key-ink-muted', background: 'key', minimum: TEXT },
  // A lit key: its legend on the octave's colour, and the lit cap against the page.
  ...OCTAVES.flatMap((octave) => [
    { foreground: 'on-accent', background: octave, minimum: TEXT },
    ...surfaces.map((background) => ({ foreground: octave, background, minimum: NON_TEXT })),
  ]),
  // A patch editor's sections: its outline, values and lit controls, and what is lit in a
  // slot or a switch's well.
  ...DIALS.flatMap((dial) => [
    { foreground: dial, background: 'background', minimum: TEXT },
    { foreground: dial, background: 'well', minimum: TEXT },
    // The chosen option of a switch in the Sound design window.
    { foreground: 'on-accent', background: dial, minimum: TEXT },
  ]),
  // The key cap marking a patch switch's position, in its well.
  { foreground: 'key', background: 'well', minimum: NON_TEXT },
  // A patch's lit lamp: its lens and rim against the panel it sits on.
  { foreground: 'lamp', background: 'background', minimum: NON_TEXT },
  { foreground: 'lamp-rim', background: 'background', minimum: NON_TEXT },
  // The focus ring, and the edge that marks a text field or select, wherever one sits.
  ...surfaces.map((background) => ({ foreground: 'glow', background, minimum: NON_TEXT })),
  ...['background', 'surface', 'raised', 'well', 'chrome'].map((background) => ({
    foreground: 'field-edge',
    background,
    minimum: NON_TEXT,
  })),
  // A pressed or selected control is marked by an accent edge.
  ...surfaces.map((background) => ({ foreground: 'accent', background, minimum: NON_TEXT })),
  // The footer meter's lit slots.
  { foreground: 'accent', background: 'chrome', minimum: NON_TEXT },
  // A loading screen's text and knob, over the platter grooves.
  { foreground: 'heading', background: 'chrome-groove', minimum: TEXT },
  { foreground: 'tone-card', background: 'chrome-groove', minimum: NON_TEXT },
]

describe('colour contrast', () => {
  it.each(pairings)(
    '$foreground on $background reaches $minimum:1',
    ({ foreground, background, minimum }) => {
      expect(contrast(colour(foreground), colour(background))).toBeGreaterThanOrEqual(minimum)
    },
  )

  // Text dimmed with an opacity: a window's readout of what is chosen, in each screen's tone, and
  // the counts on the tabs.
  it.each([
    ...['glow', 'tone-samples', 'tone-kit', 'tone-patches'].map((ink) => ({ ink, alpha: 0.8 })),
    { ink: 'muted-foreground', alpha: 0.85 },
  ])('keeps $ink at $alpha readable in a well', ({ ink, alpha }) => {
    const channels = (hex: string) => [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16))
    const well = channels(colour('well'))
    const mixed = channels(colour(ink)).map((value, i) =>
      Math.round(well[i] + (value - well[i]) * alpha)
        .toString(16)
        .padStart(2, '0'),
    )
    expect(contrast(`#${mixed.join('')}`, colour('well'))).toBeGreaterThanOrEqual(TEXT)
  })

  // The key dish runs under the legends, so it may only raise their contrast: it darkens behind
  // light ink, and the lit key, whose ink is dark, swaps every dish colour for a light one.
  it('only lightens the dish behind the dark ink of a lit key', () => {
    const lit = stylesheet.match(/@utility key-cap-lit \{([^}]*)\}/)?.[1] ?? ''
    for (const part of ['shade', 'light', 'hollow']) {
      expect(lit).toMatch(
        new RegExp(`--dish-${part}: (transparent|rgb\\(255 255 255 / [\\d.]+\\));`),
      )
    }
  })

  // A struck pad's light runs over the grooves behind the welcome's heading and steps. Each has a
  // veil of the surface's colour over the light, thick enough for its text at the light's brightest.
  it('keeps the welcome’s text readable over a struck pad’s light', () => {
    const veils = [...read('src/components/sets/sets-hero.tsx').matchAll(/bg-surface\/(\d+)/g)]
    expect(veils).toHaveLength(2)
    const [heading, steps] = veils.map(([, percent]) => Number(percent) / 100)
    const channels = (hex: string) => [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16))
    const under = (veil: number, light: string) => {
      const surface = channels(colour('surface'))
      const mixed = channels(light).map(
        (value, i) => surface[i] + (value - surface[i]) * SPREAD_LEVEL * (1 - veil),
      )
      return `#${mixed.map((value) => Math.round(value).toString(16).padStart(2, '0')).join('')}`
    }
    for (const pad of PAD_COLOURS) {
      const light = colour(pad.replace('--color-', ''))
      expect(contrast(colour('heading'), under(heading, light))).toBeGreaterThanOrEqual(TEXT)
      for (const ink of ['heading', 'foreground', 'glow']) {
        expect(contrast(colour(ink), under(steps, light))).toBeGreaterThanOrEqual(TEXT)
      }
    }
  })

  it('draws text fields and selects with the visible field edge', () => {
    expect(stylesheet).toMatch(/@utility field \{[^}]*border: 1px solid var\(--color-field-edge\)/)
  })
})
