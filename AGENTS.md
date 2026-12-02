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
- `idb` (IndexedDB) and OPFS for the local workspace; `fflate` for zips.
- Vitest with Testing Library for unit tests (`*.test.ts(x)` beside the code); Playwright for
  browser journeys in `e2e/*.e2e.ts`.

## Browser support

Chromium first: the card editor needs the File System Access directory picker, which only
Chromium browsers have. Every Playwright journey runs in Chromium; Firefox runs only tests tagged
`@smoke`. Don't spend time on Firefox or Safari workarounds unless a task asks for them.

This project's Baseline target is Baseline 2024. Chromium-only APIs (Web MIDI, File System
Access) are allowed where the feature needs them.

## Layout

- `src/components/` UI, `src/hooks/` React hooks, `src/lib/` domain logic, `src/test/` test setup.
- `scripts/` repository scripts; `public/` static files.
- Use the `@/` alias for cross-directory imports. Files that Playwright also loads
  (`src/test/fixtures/`, `e2e/`) use relative imports with a `.ts` extension instead.
- `src/lib/` returns codes (such as `IssueCode` and typed error codes), never user-facing
  sentences. Components turn codes into text with `t()`.
- Test fixtures are built in code (`src/test/fixtures/`): no binary files in the repo. Use
  `MemoryCardStore` with the card fixtures in unit tests, and `seedCard` from `e2e/support/card.ts`
  to give a Playwright page a card behind `showDirectoryPicker`.

## Work packages

Work is split into packages that run in separate sessions (`docs/plan/work-packages.md`, prompts
in `docs/plan/handoff/`). Each package edits only the folders it owns (`docs/plan/architecture.md`
§5). Shared types and interfaces belong to WP0: to change one, stop and describe the change
instead. Only WP0 edits `package.json` and the lockfile; if you need another package, say so in
your final report rather than installing it.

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
