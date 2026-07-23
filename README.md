# Branch Diff

A dependency-free, JetBrains-inspired Git branch diff viewer. It currently runs
as a local Node.js web app. The Git and settings boundary is isolated in
`server.mjs` so the browser UI can later be kept while the backend moves to
Tauri commands.

## Agent quick start

This is the primary handoff document. A new agent should be able to resume with:

```sh
git status --short --branch
npm run test-repo
npm run dev
```

Then open <http://127.0.0.1:5173>. In another terminal, run:

```sh
npm test
npm run smoke
```

Requirements are Node.js 22+ and Git. There are no npm dependencies and no
install/build step. `just test-repo`, `just dev`, and `just smoke` are equivalent
shortcuts.

Important restart facts:

- `npm run test-repo` is destructive only to the ignored `test-fixtures/`
  directory. It recreates the fixture repositories, worktrees, and
  `config/settings.json`.
- The dev server is intentionally stateful: UI changes are written immediately
  to the ignored `config/settings.json`.
- `config/settings.json` and `test-fixtures/` are local/generated and must not be
  committed.
- The default fixture is the `feature/ui-diff` worktree compared with `main`.
  It includes a tracked working-tree edit and an untracked file.
- `server.mjs` still contains a machine-specific optional repository choice
  (`/Users/mk/altis/ml-serve`). It appears unavailable on other machines but does
  not prevent the fixture from working.
- The repository is currently a browser prototype because a Rust toolchain was
  not available when it was started. There is no Tauri project yet.

## Architecture

There is no framework, bundler, component library, or test runner. The server
serves the files in `public/` directly as native ES modules and shells out to the
local `git` executable.

```text
browser UI (public/)
  -> fetch JSON API
Node HTTP server (server.mjs)
  -> spawn git / read and write settings
selected Git repository + config/settings.json
```

Key files:

- `server.mjs` — HTTP/static server, persisted defaults, Git execution, diff
  parsing, repository/worktree switching, and all mutating backend operations.
- `public/app.js` — application orchestration, loading/refresh, event handlers,
  keyboard shortcuts, menus, selection, and auto-refresh.
- `public/services.js` — repository, diff, and settings service boundary over
  the JSON transport.
- `public/diff-viewer.js` — side-by-side row rendering, syntax and character
  highlights, context folding, change navigation, hunk controls, and overview
  gutter.
- `public/file-list.js` — flat/tree file lists, expansion, ordering, selection,
  and file navigation.
- `public/palette.js` — fuzzy branch/command palette and branch actions.
- `public/state.js` — centralized store, reducer, actions, selectors, and a
  read-only state facade.
- `public/url-state.js` — URL codec, browser history controller, and throttled
  replacement for high-frequency navigation state.
- `public/settings.js` — applies settings to the DOM and persists patches.
- `public/dom.js` — central DOM element lookup table.
- `public/path-utils.js` and `public/icons.js` — presentation helpers.
- `public/index.html` and `public/styles.css` — static DOM structure and all
  styling/themes.
- `scripts/create-test-repo.mjs` — deterministic fixture generator.
- `scripts/smoke.mjs` — live-server API smoke test.

The main startup and refresh flow is:

1. The browser loads settings, repository metadata, repository choices, and
   worktrees.
2. `/api/diff` compares the configured target with `HEAD`, or with the working
   tree when local changes are enabled.
3. Selecting a file calls `/api/file-diff`; the server turns unified Git output
   into paired rows for the renderer.
4. UI state changes patch `/api/settings`. Refresh tries to preserve selected
   files, scroll position, expanded folders, and current change.

## Behavior and Git semantics

- The left side of the diff is `HEAD` plus working-tree changes; the right side
  is the configured compare branch by default.
- Disabling local changes changes the comparison to `target..HEAD`.
- “Swap sides” is visual only. It does not reverse the branches or Git command.
- Opening a stateful URL can switch repositories and check out its encoded
  current branch. Back/Forward uses the same restoration path.
- Ignore toggles map to `git diff --ignore-all-space`, `--ignore-cr-at-eol`, and
  `--ignore-blank-lines`.
- Rename detection uses `-M`/`--find-renames`.
- Files above 2,500 lines return a “too large” notice until explicitly loaded.
- Binary files are detected and reported without attempting row rendering.
- Checking out a branch already open in another worktree switches the app to
  that worktree. Otherwise the server runs `git checkout` in the active repo.
- “Get From Branch” restores selected whole files from the compare branch and
  stages the result. If a path does not exist there, it is removed.
- A hunk restore rewrites the relevant working-tree lines from the compare
  branch and stages the path.

The last three actions mutate the selected repository. Use the generated
fixture when developing or testing them.

## API

Read-only routes:

- `GET /api/settings`
- `GET /api/repo`
- `GET /api/branch-sync`
- `GET /api/repos`
- `GET /api/worktrees`
- `GET /api/commit-graph?target=<branch>`
- `GET /api/diff?target=<branch>&from=<endpoint>&to=<endpoint>`
- `GET /api/file-diff?target=<branch>&from=<endpoint>&to=<endpoint>&path=<path>&oldPath=<path>&force=1`

State-changing routes:

- `PATCH /api/settings`
- `POST /api/checkout` with `{ "branch": "..." }`
- `POST /api/get-from-branch` with `{ "paths": ["..."], "source": "<endpoint>" }`
- `POST /api/get-hunk-from-branch` with `{ "path": "...", "rows": [...], "source": "<endpoint>" }`

Errors are JSON in the form `{ "error": "message" }`. The server binds to
`127.0.0.1:5173` by default; override it with `HOST` and `PORT`. Point smoke
tests at a non-default server with `BASE_URL`.

## Verification

For backend or fixture changes:

```sh
npm run test-repo
npm run dev
# in another terminal
npm run smoke
```

The smoke script checks branch metadata, local-change inclusion/exclusion,
normal full-context diffs, binary handling, and the oversized-file opt-in path.
It expects the generated fixture and a running server. It briefly changes the
`includeLocalChanges` setting and restores it.

`npm test` covers reducer transitions and URL-state serialization. There are no
automated browser tests yet. For UI changes, also manually verify the affected
behavior in both tree and flat modes, plus
keyboard navigation where relevant. The generated fixture deliberately covers
adds, deletes, modifications, a rename-like move, binary content, large files,
multiple worktrees, tracked local edits, and an untracked file.

Useful long-diff cases when comparing `feature/ui-diff` against `main`:

- `src/generated/long_workflow.py` — several edits spread through a long Python
  file.
- `web/long_scheduler.ts` — a top-level config edit and a deeper function edit.
- `src/generated/oversized_report.py` — exercises the 2,500-line load guard.

## Current feature set

- Fuzzy branch and command palette via `Cmd+K` / `Ctrl+K`.
- URL-driven repository, branch, file, option, context, selected-change, and
  diff-scroll state with Back/Forward restoration.
- Origin sync status for visible branches and branch palette entries.
- Repository, current branch, and compare branch selectors.
- Resizable CURRENT/DIFF commit topology below the file tree, with first-parent
  single-commit and contiguous multi-commit selection, combined height/width
  resizing from its corner, fuzzy search via `Cmd+F` / `Ctrl+F`, and common
  range shortcuts.
- Branch checkout with Git worktree awareness.
- Tree and flat changed-file views with persisted folder expansion.
- Multi-select and whole-file restore from the compare branch.
- Working-tree changes included by default, with local/local-only markers.
- Add, delete, modify, copy, and rename status presentation.
- Side-by-side full-file diffs with paired modified rows, character-level
  highlights, lightweight syntax highlighting, independent horizontal pane
  scrolling, and optional Git metadata.
- Difference and file navigation, including arrow keys and toolbar controls.
- Relative and absolute path copy shortcuts (`Cmd+.` and `Cmd+Shift+.`).
- Per-hunk restore from the compare branch.
- Optional unchanged-context auto-hide with per-section expansion.
- Whitespace, line-ending, and blank-line ignore options.
- Optional full auto-refresh with a configurable 1–300 second frequency that
  attempts to preserve selection and scroll.
- Bounded in-memory comparison and file-diff caches with prioritized background
  prefetch for fast file and commit-range navigation.
- Right-side diff overview gutter.
- Resizable sidebar and ten persisted dark themes.
- Settings dialog via `Cmd+,` / `Ctrl+,`.

## Development conventions and caveats

- Keep the browser dependency-free unless the project direction explicitly
  changes; code should continue to run as native ES modules.
- Send client-state changes through actions in `public/state.js`; UI modules
  should treat the exported `state` facade as read-only.
- Keep Git/filesystem behavior behind the server API so a future Tauri boundary
  remains straightforward.
- Treat paths received by mutating endpoints as untrusted. `safeRepoPath`
  currently guards repository escape for file and hunk restore operations.
- Settings patches are shallow merges and are not schema-validated.
- Diff parsing is intentionally lightweight, not a complete Git patch parser.
- Hunk restoration is line-based and stages the result; test edge cases against
  the fixture before using it on valuable work.
- Static files are served only from `public/`.

When handing off future work, update this README if commands, architecture,
generated state, route contracts, Git semantics, or known limitations change.
