# Handoff prompts

One prompt per work package. Each is written to be pasted as-is into a new session (or passed as
its brief) once **WP0 is merged into `main`**. Start each session in its own worktree on a new
branch cut from `main`.

Every prompt assumes the session will first read:

- `AGENTS.md` (repo conventions and commands)
- `docs/plan/work-packages.md` ("Rules for every package")
- `docs/plan/architecture.md` (the interfaces it builds against)

| Prompt                                         | Package                            |
| ---------------------------------------------- | ---------------------------------- |
| [wp1-card-model.md](wp1-card-model.md)         | Card model and validation          |
| [wp2-card-adapters.md](wp2-card-adapters.md)   | Card I/O adapters                  |
| [wp3-wav.md](wp3-wav.md)                       | WAV codec and conversion           |
| [wp4-midi.md](wp4-midi.md)                     | MIDI parsing and virtual MD-7      |
| [wp5-patches-params.md](wp5-patches-params.md) | Patch and parameter data           |
| [wp6-workspace.md](wp6-workspace.md)           | Workspace store                    |
| [wp7-conformance.md](wp7-conformance.md)       | Firmware conformance harness       |
| [wp8-hooks.md](wp8-hooks.md)                   | Headless hooks (after WP1–WP6)     |
| [wp9-ui.md](wp9-ui.md)                         | First-pass UI (after WP8)          |
| [set0-types.md](set0-types.md)                 | Sets: shared types and fakes       |
| [set1-store.md](set1-store.md)                 | Sets: IndexedDB store (after SET0) |
| [set2-sync.md](set2-sync.md)                   | Sets: sync and import (after SET0) |
| [set3-hooks.md](set3-hooks.md)                 | Sets: hooks (after SET1, SET2)     |
| [set4-ui.md](set4-ui.md)                       | Sets: UI (after SET3)              |

Each prompt says what the session should build, which files it owns, what "done" means, and what it
must not touch.
