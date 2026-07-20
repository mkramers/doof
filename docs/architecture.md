# Client architecture

The browser remains dependency-free and uses native ES modules. Its boundaries
are designed so URL-driven navigation and local diff reviews can be added
without moving domain state into DOM elements or framework components.

## State flow

```text
DOM event / async result
  -> application command (public/app.js or a focused view module)
  -> store action (public/state.js)
  -> reducer transition
  -> explicit render call
```

`public/state.js` owns the client state, reducer, actions, and selectors. The
exported `state` object is a read-only compatibility facade backed by the store;
all writes must go through `actions`. Reducer transitions replace the affected
objects rather than mutating them, which makes transitions independently
testable and gives a future renderer stable change boundaries.

The store supports subscriptions, but the current DOM views are still rendered
explicitly by application commands. This keeps the refactor behavior-preserving
and does not force a framework or a full reactive rendering system.

State categories are intentionally separated by convention:

- Domain data: repository metadata, branches, files, and diff rows.
- Navigation: selected files, selected change, and diff scroll position.
- Persisted preferences: the `settings` object returned by the server.
- Ephemeral UI: palette query/action/index and loading flags.

## External effects

`public/services.js` is the browser's backend boundary. It groups calls by
repository, diff, and settings behavior; UI modules do not construct API
requests directly. `public/api.js` remains the transport and JSON error layer.

Git, filesystem access, and persistence remain behind `server.mjs`. That keeps
the client boundary suitable for a future Tauri command adapter.

## URL state

`public/url-state.js` defines the active URL contract. It provides:

- selection of URL-owned state from the store;
- deterministic serialization and parsing;
- a browser history controller with push, replace, and popstate support.

Application startup and `popstate` restore that state through the same services
and store actions used by direct interaction. Repository, current branch,
compare branch, and file navigation create history entries. Options, expanded
folders/context, multi-selection, selected changes, and high-frequency scrolling
replace the current entry; scrolling is throttled. Restoration suppresses
outbound writes and cancels pending scroll updates to avoid feedback loops.

The URL codec covers repository, current and compare branches, selected files,
view and diff options, expanded folders and context blocks, force-loaded large
files, selected change, and diff scroll position. Theme, sidebar size, open
menus, and loading state remain preferences or ephemeral UI rather than
navigation state.

## Diff review boundary

Review state should be a new domain slice, not additional settings and not a
large URL payload. The URL should carry only a review identifier. A review will
need persisted identities for its repository, base/head commits, observed diff
snapshot, reviewed files/hunks, and stable hunk fingerprints. That model can be
implemented in the reducer and service layers without changing the rendering
architecture established here.

## Testing

`npm test` runs Node's built-in test runner. Store reducer and URL codec tests do
not require a browser or live server. `npm run smoke` remains the live API test
against the generated fixture.
