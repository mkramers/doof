# Branch Diff Skeleton

A dependency-free skeleton for a JetBrains-style branch diff tool. It runs as a local web app for now, with the Git/settings boundary kept in `server.mjs` so it can later move behind a Tauri command layer.

## Run

```sh
npm run test-repo
npm run dev
```

Or with `just`:

```sh
just test-repo
just dev
```

Open `http://localhost:5173`.

## Current Features

- `Cmd+K` / `Ctrl+K` opens a fuzzy command and branch prompt.
- The left panel shows two branch rows: `CURRENT:` and `DIFF:`.
- The left panel also has a `REPO:` row for switching between configured repositories.
- Clicking `CURRENT:` opens the branch palette in checkout mode.
- Clicking `DIFF:` or pressing `Cmd+K` / `Ctrl+K` opens the branch palette in diff mode.
- The current branch is disabled in the palette.
- Selecting a branch shows an inline action pill; `Enter` runs it.
- Toolbar actions are also available as searchable palette commands.
- `Cmd+,` / `Ctrl+,` opens the settings dialog.
- Changed files can be shown as a tree or flat list.
- Local working-tree changes are included by default, marked in the file list, and can be toggled off.
- The left toolbar can visually swap diff direction without changing the selected branches.
- File rows support multi-select and a right-click `Get From Branch` action that restores selected files from the diff branch into the working tree.
- Tree mode has expandable folders with persisted expansion state and file counts.
- Tree mode has expand-all and collapse-all controls.
- Flat mode shows filename plus parent path, similar to JetBrains' compact list.
- Add, delete, modify, copy, and rename statuses are colored in the file panel.
- Side-by-side diff view for a selected file with paired modified rows and character-level highlights.
- Optional Git patch metadata can be enabled from Settings.
- Settings includes 10 persisted dark themes inspired by popular IDE/editor palettes.
- Toolbar ignore options can hide whitespace/formatting, line-ending, and blank-line-only changes.
- Per-change gutter actions can restore a hunk from the diff branch.
- Optional persisted auto-hide mode collapses unchanged context with subtle per-section expansion controls.
- Optional auto-refresh updates the current diff quietly while preserving selection and scroll when possible.
- Right-side diff overview gutter shows change locations relative to the scrollable file.
- Keyboard navigation:
  - `ArrowDown` / `ArrowUp` jumps between differences and wraps across files.
  - `ArrowRight` / `ArrowLeft` moves through changed files in the visible list/tree.
  - `Cmd+C` copies the selected file path relative to the repo root.
  - `Cmd+Shift+C` copies the selected file's absolute path.
- Sidebar resizing.
- Settings are persisted on every change in local `config/settings.json`.
- Synthetic Git fixture with branches, worktrees, added/deleted/modified files, and a rename-like move lives under `test-fixtures/`.

## Long Diff Fixtures

Run `npm run test-repo`, then diff `feature/ui-diff` against `main`.

- `src/generated/long_workflow.py` has several small edits spread across a large generated Python file.
- `web/long_scheduler.ts` has a small config edit plus a deeper function edit in a long TypeScript file.

## Notes

This starts as a local browser app because this machine does not currently have a Rust toolchain, so Tauri cannot build yet. The server API is intentionally small:

- `GET /api/repo`
- `GET /api/diff?target=branch`
- `GET /api/file-diff?target=branch&path=file`
- `GET /api/worktrees`
- `POST /api/get-from-branch`
- `POST /api/get-hunk-from-branch`
- `PATCH /api/settings`
- `POST /api/checkout`

When Rust/Tauri is available, those endpoints can become Tauri commands without changing most UI code.
