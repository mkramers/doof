# Review mode design notes

## Purpose

Review mode is an evolving acknowledgment layer over a live branch diff. It is
not merely a frozen comparison between two commits.

The intended workflow is:

1. Open a branch diff.
2. Create or resume a named review.
3. Acknowledge individual hunks or all current hunks in a file.
4. Continue changing or committing the branch.
5. Return to the review and focus only on new or modified diff content.

Reviews are local and single-user. They survive refreshes, can be revisited,
renamed, completed, reopened, duplicated, or deleted, and can coexist for the
same branch comparison.

## Core principle

Acknowledgments attach to the exact diff content that was reviewed, not line
numbers and not an unconditional file-level boolean.

This permits unchanged work to remain reviewed while new or modified work
returns for attention.

## Review identity and snapshot

A review should record:

- Repository identity.
- Current branch and comparison branch.
- Base and head commit OIDs at creation.
- Most recently observed base and head commit OIDs.
- Whether working-tree changes are included.
- Diff configuration, including whitespace and line-ending options.
- The latest observed file and hunk snapshot.
- Hunk and file acknowledgments.
- Undo/redo journal.
- Created, updated, completed, and archived timestamps as applicable.

The review follows the logical branch comparison while retaining concrete
commit identities so it can detect rebases, force pushes, or an advancing base.

## Reconciliation rules

Every refresh compares the live diff with the review's last observed snapshot:

- An identical hunk remains reviewed even if its line numbers move.
- A modified hunk becomes unreviewed and is marked `changed since review`.
- A new hunk is unreviewed and marked `new`.
- A removed hunk disappears from the active checklist.
- A renamed file with identical changes should retain review state when the
  match is unambiguous.
- Split, merged, or ambiguously matched hunks become unreviewed.

Hunk identity should use changed content plus normalized surrounding context.
Line numbers are presentation metadata only. Matching should be conservative:
losing an acknowledgment is preferable to incorrectly carrying one forward.

## File acknowledgment semantics

`Acknowledge file` means acknowledging every hunk currently present in that
file as one transaction.

For example, if a reviewed file has four hunks and a fifth hunk is later added:

- The original four hunks remain reviewed.
- The fifth hunk is unreviewed.
- The file reappears as incomplete.

Binary files and other changes without ordinary hunks need a file-content or
patch fingerprint and a genuine file-level acknowledgment.

## Branch and comparison movement

The review has both logical and concrete identities:

- Logical: `feature` compared with `main`.
- Concrete: the resolved commit OIDs and working-tree content at observation.

If either branch moves, show a review-level notice such as:

> Comparison changed since this review was last observed.

Then reconcile the live diff conservatively. Unchanged hunks may remain
reviewed; ambiguous hunks become unreviewed.

Changing the comparison branch entirely should require an explicit review
migration rather than silently carrying acknowledgments across comparisons.

## Working-tree changes

Reviews should support working-tree changes because that matches the holistic
branch workflow. Each review records whether local changes are included.

For uncommitted content:

- Fingerprint actual patch content.
- Reconcile when working files change.
- Mark new or modified hunks immediately.
- Preserve acknowledgment when identical content moves from the working tree
  into a commit.

Acknowledgments should therefore primarily follow patch content, not which
commit currently owns it.

## Checklist UI

Review mode should adapt the existing file list rather than require a separate
full-screen application.

Example entries:

```text
☐ batch_client.py       2 / 5 reviewed   1 new
☑ settings.py           reviewed
◐ renderer.py           3 / 4 reviewed   changed
```

Useful controls:

- Hide reviewed files.
- Show all files.
- Show only new or changed items.
- Optionally hide reviewed hunks.
- Review progress, such as `38 / 51 hunks`.
- Complete review when all current content is acknowledged.

Inside the diff, show:

- Current-hunk review status.
- A hunk-level acknowledgment toggle.
- File-level acknowledgment in the header.
- Distinct presentation for never reviewed, reviewed, new, and changed content.

Acknowledging a hunk should not immediately remove it from the active file
unless hiding reviewed hunks is explicitly enabled; immediate disappearance is
likely to be disorienting.

## Suggested shortcuts

- `A` — toggle current hunk acknowledgment.
- `Shift+A` — toggle current file acknowledgment.
- `Cmd/Ctrl+Z` — undo review action.
- `Cmd/Ctrl+Shift+Z` — redo review action.
- `[` / `]` — previous/next unreviewed hunk.
- `Shift+[` / `Shift+]` — previous/next unreviewed file.
- `H` — toggle reviewed-item visibility.

Single-letter shortcuts must be disabled while typing in the palette, settings,
or another text field.

## Undo and redo

Use an action journal rather than full review snapshots:

```text
ack hunk X
ack hunk Y
ack file Z (hunks A, B, C)
unack hunk B
```

Acknowledging a whole file is one undoable transaction even though it affects
multiple hunks.

The journal should be persisted with the review and capped at roughly 100–250
operations. Creating a new action after undo truncates the redo branch. If an
operation references a hunk that no longer exists, skip it with an explanation
rather than changing unrelated current state.

## Persistence

JSON is sufficient for the initial local, single-user implementation:

```text
config/reviews/
  index.json
  <review-id>.json
```

Use atomic temporary-file writes followed by rename. Keeping one file per
review avoids rewriting one large shared document.

SQLite may become useful if reviews become numerous, searchable, annotated, or
shared, but it is not needed initially.

## Application boundaries

This feature fits the framework-independent store architecture:

- `review-state.js` — review reducer, actions, and selectors.
- `review-service.js` — review CRUD and reconciliation calls.
- `review-fingerprint.js` — deterministic file and hunk identities.
- `review-panel.js` — checklist and review controls.
- Server endpoints for review persistence and reconciliation.
- URL state carries only `review=<id>`.

Review data belongs in a dedicated domain slice, not in general settings and
not as a large URL payload.

## Suggested implementation phases

1. Define snapshot, fingerprint, and reconciliation behavior with extensive
   unit tests.
2. Add review CRUD and atomic local persistence.
3. Add review mode, checklist, hunk/file acknowledgment, and navigation.
4. Add persistent undo/redo.
5. Add new/changed attribution, rename matching, completion, and archival.

## Policy decisions to confirm

Recommended defaults:

1. File acknowledgment approves the current hunks individually.
2. Reviews include working-tree changes by default.
3. Reviews follow branch names while recording commit movement rather than
   remaining permanently frozen to their creation commits.

Additional questions to settle before implementation:

- Should a completed review automatically reopen when new changes appear, or
  remain complete with an `outdated` indicator?
- Should a review be tied to a worktree path or to the repository and branch,
  allowing it to follow the branch between worktrees?
- Should manually unacknowledged content be visually distinct from content that
  has never been reviewed?
- How much fuzzy matching is acceptable before a hunk is considered ambiguous?
