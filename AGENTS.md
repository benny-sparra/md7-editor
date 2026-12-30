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
  `src/i18n/locales/en-GB.ts` is the source; other locales load lazily (see `src/i18n/index.ts`).
  A new or changed string goes into every locale (`en-US.ts` only when its spelling differs),
  following "Text and translations" in `CONTRIBUTING.md`.
- `webmidi` for MIDI I/O. Keep MIDI, SysEx and file-format rules in testable `src/lib/` modules
  rather than UI components.
- `idb` (IndexedDB) and OPFS for the local workspace; `fflate` for zips.
- Vitest with Testing Library for unit tests (`*.test.ts(x)` beside the code); Playwright for
  browser journeys in `e2e/*.e2e.ts`. Tests in `src/lib/` run without a page; one that needs it starts
  with `// @vitest-environment jsdom`. Tests that render `App` import `@/test/all-screens`, and skip
  long waits with `src/test/skip-time.ts`.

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

## Panels

A `Panel` is for a main object on the screen (your sets), not for each feature.

- Put new status, problems and actions inside the panel of the thing they're about: a line on its
  item, a section under an `h3`, or an entry in its menu.
- No panel, and no strip inside one, exists only to hold an empty state or a button.
- Panels on Home span the full content width, one under another. Home is the welcome and Your sets,
  and nothing else, with a card open or not; `sets-screen.test.tsx` checks it.

## Work packages

Work is split into packages that run in separate sessions (`docs/plan/work-packages.md`, prompts
in `docs/plan/handoff/`). Each package edits only the folders it owns (`docs/plan/architecture.md`
§5). Shared types and interfaces belong to WP0: to change one, stop and describe the change
instead. Only WP0 edits `package.json` and the lockfile; if you need another package, say so in
your final report rather than installing it.

## Accessibility

The app targets WCAG 2.2 AA, the same bar as the FM1 Editor & Librarian. `ACCESSIBILITY.md` is
the public statement; update it when a feature changes how the app is used.

- Prefer semantic HTML, the native `<dialog>` and `popover`, so Escape, modality and focus return
  come from the browser.
- Every interaction works from the keyboard. A group of like controls (pads, keys, mode switches)
  is one tab stop moved with the arrow keys, `Home` and `End`.
- Accessible names and descriptions come from the locale files. A disabled control says why in
  its accessible description.
- Progress is `role="status"`, errors `role="alert"`. Decoration is `aria-hidden` and takes no
  focus.
- Animations play only under `motion-safe:`; transitions of position or size add
  `motion-reduce:transition-none`. `src/test/reduced-motion.test.ts` enforces both.
- Use the theme tokens. Text needs 4.5:1 and icons, control edges, focus rings and state markers
  3:1 on every surface they sit on. Text fields and selects use `inputClass` (the `field` edge).
  A token on a new surface adds its pairing to `src/test/colour-contrast.test.ts`.
- Content doesn't shift. Text that appears or disappears (hints, reasons a control is locked, status
  lines) goes in an `InfoTip` or in space reserved for it (`invisible`, a fixed height), not in
  flow that pushes neighbouring controls down or sideways. Controls keep their place while values
  change, load or lock.
- Each new interaction gets a rendered test of its names and keyboard route. A new screen, dialog
  or window adds a rendered state to `src/test/accessibility.a11y.test.tsx`, which runs axe
  (`npm run test:a11y`).

## Security and privacy

The repository is public. Anything committed is published, history included, and a later
deletion doesn't take it back.

- Never commit secrets, tokens, `.env` files, certificates (`.cert/`), local paths, email
  addresses or anyone's real samples and cards. Everything in the built bundle is public too.
- Treat everything the user opens as untrusted: card folders, `load_info.json`, zips, WAV and AIFF
  files, and MIDI input. Parse it in `src/lib/`, check lengths and offsets before reading, and
  check sizes and entry counts before inflating or allocating. Refuse paths that are absolute,
  contain `..`, a drive letter or NUL (`safePath` in `src/lib/sets/read-set-zip.ts`, and the
  `invalid-path` cases in `src/lib/card/adapters/card-store-contract.ts`). Each parser gets a test with hostile input
  as well as good input.
- Render names from files as React text. No `dangerouslySetInnerHTML`, `innerHTML`, `eval` or
  `new Function`. Links that open a new tab set `rel="noreferrer"`.
- The app talks only to its own origin, except for Cloudflare Web Analytics
  (`src/lib/device/page-views.ts`, described in `PRIVACY.md`). It counts page views only: don't add
  custom events. It reports paths, and the ids and classes of page elements with their timings, so
  never put user data in any of them. User data stays in this origin's IndexedDB, OPFS and
  `localStorage`. A new remote origin, browser permission or header changes `public/_headers` and
  `src/test/security-headers.test.ts` together, with the reason in the pull request.
- Web MIDI is enabled with `sysex: true`, requested only when the user connects, never on load.
  Parse every incoming SysEx message in `src/lib/` as untrusted input.
- Workflows keep `permissions: contents: read` and `persist-credentials: false`, pin actions to a
  full commit SHA with the version in a comment, and run on `pull_request`, never
  `pull_request_target`. A job that runs on pull requests gets no secrets.
- Prefer the platform or code in `src/lib/` to a new dependency. When one is needed, say why, and
  check it with `npm run deps:audit:prod`.

## Licensing and third-party material

The project is MIT licensed. Code or data from elsewhere needs a compatible licence and an entry
in `THIRD_PARTY_NOTICES.md`, and generated files (such as `src/lib/patches/factory-sources.ts`)
name their source.

- The MD-7 firmware repositories are GPL-3.0 (sound engine) or carry no licence (display,
  protocol). Read them to learn formats and behaviour, and cite them as `file:line`, but don't
  copy or translate their code into this repository. `conformance/fetch.sh` fetches the parts the
  harness needs into the git-ignored `conformance/vendor/` at test time. That code is never
  committed.
- Reference docs summarise in their own words. Don't paste long passages of firmware source, the
  manual or Mach Devices' site.
- This is an unofficial editor. Don't use Mach Devices' logos or wording that suggests they
  endorse it.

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
