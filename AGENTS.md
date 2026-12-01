# Repository guidance

This file applies to the entire repository.

## Project overview

A client-only React and TypeScript editor for the Mach Devices MD-7. It talks to the hardware
through Web MIDI. Hardware and protocol reference notes live in `docs/reference/`.

Use Node.js 24.18.0 and npm 11.16.0, as pinned by `.node-version` and `package.json`.

## Technology

- React 19, TypeScript 7 and Vite 8; Tailwind CSS 4 through the Vite plugin, themed in
  `src/index.css`.
- `i18next` and `react-i18next` for localisation: every user-facing string goes through `t()`.
  `src/i18n/locales/en-GB.ts` is the complete resource; other locales load lazily (see
  `src/i18n/index.ts`).
- `webmidi` for MIDI I/O. Keep MIDI, SysEx and file-format rules in testable `src/lib/` modules
  rather than UI components.
- Vitest with Testing Library for unit tests (`*.test.ts(x)` beside the code); Playwright for
  browser journeys in `e2e/*.e2e.ts`, run in Chromium and Firefox.

## Layout

- `src/components/` UI, `src/hooks/` React hooks, `src/lib/` domain logic, `src/test/` test setup.
- `scripts/` repository scripts; `public/` static files.
- Use the `@/` alias for cross-directory imports.

## Code style

- Prettier: two spaces, single quotes, no semicolons, trailing commas, 100 columns, LF.
- Join class names with `cn(...)` from `@/lib/utils`; it does not resolve Tailwind conflicts, so
  give each element one utility per property.
- Keep TypeScript compatible with `verbatimModuleSyntax` and `erasableSyntaxOnly`.
- Use Lucide icons.

## Commands

- `npm run setup:https` once (needs `brew install mkcert`), then `npm run dev` for the HTTPS dev
  server Web MIDI requires. `npm run dev:http` skips HTTPS.
- `npm run check` runs format, lint, typecheck, knip, unit tests and build. Run it before
  committing. `npm run test:e2e` runs the browser journeys.
