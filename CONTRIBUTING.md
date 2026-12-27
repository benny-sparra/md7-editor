# Contributing

This page covers setting up the project, the checks expected before a pull request, and how the
source is organised. Repository conventions, including the security, licensing and accessibility
rules every change follows, are in [AGENTS.md](AGENTS.md).

Code and documentation contributions are accepted under the project's [MIT License](LICENSE).
Report security problems privately, as [SECURITY.md](SECURITY.md) describes, not in an issue.

## Before you start

Report a bug, an accessibility barrier or an idea through the
[issue forms](https://github.com/benny-sparra/md7-editor/issues/new/choose). For anything bigger
than a small fix, open an issue first to say what you'd like to change, so we can agree on the
approach before you spend time on it.

The editor does only what the MD-7's current firmware allows. Released firmware's MIDI is output-only, and it reads
the SD card only at boot, so features such as live sound editing or sending patches to the device
wait on a firmware update ([moriarty486/md7_sound_engine_amy#1](https://github.com/moriarty486/md7_sound_engine_amy/issues/1)).
Please don't add workarounds that pretend otherwise. `docs/reference/09-editor-feasibility.md`
says what is possible today.

## Local development

Use Node.js 24.18.0 and npm 11.16.0, as pinned by `.node-version` and `package.json`. Then run:

```bash
npm install
```

Web MIDI only works in a secure context, so the dev server runs over HTTPS with a local
certificate. Create it once with [mkcert](https://github.com/FiloSottile/mkcert) (on macOS,
`brew install mkcert` first):

```bash
npm run setup:https
```

Then start the dev server and open the HTTPS address Vite prints:

```bash
npm run dev
```

`npm run dev:http` skips HTTPS, which is enough for the emulator. You don't need an MD-7: add
`?emulator=1` to the address for a virtual MD-7 and a demo card.

Use Chrome, Edge or another Chromium browser. The card editor needs the File System Access
directory picker, which only Chromium has.

## Quality checks

Before opening a pull request, run:

```bash
npm run check
```

This checks formatting, lints the code and CSS, typechecks, looks for unused files, exports and
dependencies with Knip, runs the unit and rendered accessibility tests, and builds the app. GitHub
Actions runs the same checks on every pull request.

The browser journeys use Playwright against a production build. Every journey runs in Chromium;
Firefox runs only the ones tagged `@smoke`. Install the browsers once, then run them:

```bash
npx playwright install chromium firefox
```

```bash
npm run test:e2e
```

If you change how the card or WAV files are read or written, also run the firmware conformance
harness, which compiles the MD-7 firmware's own C code and checks the editor against it. It needs
`git`, `make` and a C compiler; [conformance/README.md](conformance/README.md) has the steps. CI
runs it on pull requests that touch those files.

Use `npm run format` for formatting and Tailwind class order, and `npm run lint:fix` for safe lint
fixes. Review both diffs before committing. Don't run `npm audit fix --force`.

## Tests

Add or update tests whenever behaviour changes or a bug is fixed.

- Unit tests sit beside the code as `*.test.ts(x)` and run in Vitest. Keep card, WAV and MIDI rules
  in `src/lib/` so they can be tested without the UI.
- Fixtures are built in code in `src/test/fixtures/`, never committed as binary files. Use
  `MemoryCardStore` with the card fixtures in unit tests.
- Add a Playwright journey in `e2e/` when the behaviour depends on a real browser: storage,
  downloads, dialogs, drag and drop or layout. `seedCard` from `e2e/support/card.ts` gives a page a
  card behind the folder picker, and the virtual MD-7 stands in for hardware, so no journey needs a
  device.
- Anything that reads a file the user chose gets a test with a broken or hostile file as well as a
  good one.
- A new screen, dialog or interaction gets a rendered test of its accessible names and keyboard
  route, and a state in `src/test/accessibility.a11y.test.tsx` (`npm run test:a11y`). The app
  targets WCAG 2.2 AA; see [ACCESSIBILITY.md](ACCESSIBILITY.md).

## Text and translations

Every user-facing string goes through `t()`. `src/i18n/locales/en-GB.ts` is the complete resource
and the one to start from. `en-US.ts` holds only the strings American English spells differently.
Every other locale is complete, so a new or changed string goes into all of them;
`src/i18n/resources.test.ts` checks the keys, plural forms and placeholders. Corrections from fluent
speakers are welcome, in a pull request or an issue.

- Keep the MD-7's own names in English in every language: its modes (Free Play, Drum Looper), keys
  and discs (AUX1, Fn, M0) and what its screen shows (EMPTY, NO WAV FILES).
- Use one word for one idea, the one the locale already uses. Ukrainian keeps synth parameters in
  English (Cutoff, Attack), without Ukrainian endings.
- Word a sentence so an interpolated name or value fits without changing its ending.
- Translations run longer than English. `e2e/i18n-layout.e2e.ts` checks each language for cut-off
  text and sideways scrolling.

## Pull requests

- Keep each pull request to one change, with a description of what it does and why.
- Include screenshots for visual changes.
- Don't add a dependency without saying why it's needed. Prefer what the browser already provides.
- Code or data from another project needs a licence compatible with MIT and an entry in
  [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). Don't copy or translate code from the MD-7
  firmware repositories, which are GPL-3.0 or unlicensed.

## Available scripts

| Command                   | What it does                                                        |
| ------------------------- | ------------------------------------------------------------------- |
| `npm run dev`             | HTTPS dev server on `127.0.0.1`, for use with real hardware         |
| `npm run dev:http`        | Plain HTTP dev server                                               |
| `npm run setup:https`     | Create and trust the local HTTPS certificate                        |
| `npm run check`           | Format check, lint, typecheck, unused-code check, unit tests, build |
| `npm test`                | Unit and rendered accessibility tests (Vitest)                      |
| `npm run test:a11y`       | The rendered axe accessibility suite on its own                     |
| `npm run test:coverage`   | Unit tests with a coverage report in `coverage/`                    |
| `npm run test:e2e`        | Builds, then runs the browser journeys (Playwright)                 |
| `npm run lint`            | Oxlint and Stylelint                                                |
| `npm run lint:fix`        | Apply safe Oxlint and Stylelint fixes                               |
| `npm run typecheck`       | Check TypeScript without emitting files                             |
| `npm run deps:check`      | Find unused dependencies, files and exports with Knip               |
| `npm run deps:audit:prod` | Audit production dependencies (needs registry access)               |
| `npm run format`          | Format everything with Prettier                                     |
| `npm run build`           | Production build into `dist/`                                       |
| `npm run preview`         | Serve the production build                                          |

## Tech stack

React 19, TypeScript and Vite, styled with Tailwind CSS 4. `webmidi` for MIDI, IndexedDB and OPFS
for the local sample library, `fflate` for zips, and `i18next` for text. Unit tests use Vitest and
Testing Library; browser journeys use Playwright.

## Project structure

| Path              | Contents                                                                 |
| ----------------- | ------------------------------------------------------------------------ |
| `src/components/` | Screens and UI                                                           |
| `src/hooks/`      | React hooks                                                              |
| `src/lib/`        | Card, WAV, MIDI and workspace logic, kept free of UI so it can be tested |
| `src/i18n/`       | Locales; every user-facing string goes through `t()`                     |
| `e2e/`            | Playwright journeys                                                      |
| `conformance/`    | Checks the card reader and writer against the firmware's own C code      |
| `docs/reference/` | Hardware and firmware notes; start with `09-editor-feasibility.md`       |
| `docs/plan/`      | Design notes and plans for features, built and to come                   |
| `docs/v1-spec.md` | What version 1 covers and why                                            |
