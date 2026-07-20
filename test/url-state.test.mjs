import test from "node:test";
import assert from "node:assert/strict";
import { createUrlHistoryController, parseUrlState, selectUrlState, serializeUrlState } from "../public/url-state.js";

test("URL state round-trips navigation, options, folders, and scroll", () => {
  const snapshot = selectUrlState({
    repo: { currentBranch: "feature/work" },
    settings: {
      repoPath: "/repo with spaces",
      compareBranch: "feature/ui",
      fileView: "tree",
      includeLocalChanges: true,
      ignoreWhitespace: false,
      ignoreLineEndings: true,
      ignoreBlankLines: false,
      swapDiffSides: false,
      autoHideUnchanged: true,
      showGitMeta: true,
      expandedPaths: ["src", "src/services"]
    },
    selectedPath: "src/app.py",
    selectedFilePaths: ["src/app.py", "README.md"],
    currentChangeIndex: 3,
    diffScrollTop: 412.4
  });
  const parsed = parseUrlState(serializeUrlState(snapshot));
  assert.deepEqual(parsed, {
    settings: snapshot.settings,
    currentBranch: "feature/work",
    selectedPath: "src/app.py",
    selectedFilePaths: ["src/app.py", "README.md"],
    currentChangeIndex: 3,
    diffScrollTop: 412
  });
});

test("URL parsing rejects invalid numeric navigation values", () => {
  const parsed = parseUrlState("?file=README.md&change=-4&scroll=wat");
  assert.equal(parsed.currentChangeIndex, -1);
  assert.equal(parsed.diffScrollTop, 0);
  assert.deepEqual(parsed.selectedFilePaths, ["README.md"]);
});

test("URL state preserves an explicitly collapsed folder tree", () => {
  const parsed = parseUrlState(serializeUrlState({ settings: { expandedPaths: [] } }));
  assert.deepEqual(parsed.settings.expandedPaths, []);
});

test("history controller writes state and restores it on popstate", () => {
  const listeners = new Map();
  const writes = [];
  const windowObject = {
    location: { href: "http://local/diff#overview" },
    history: {
      state: { retained: true },
      replaceState(state, _title, url) {
        writes.push({ method: "replace", state, url: String(url) });
        windowObject.location.href = String(url);
      },
      pushState(state, _title, url) {
        writes.push({ method: "push", state, url: String(url) });
        windowObject.location.href = String(url);
      }
    },
    addEventListener: (type, listener) => listeners.set(type, listener),
    removeEventListener: (type) => listeners.delete(type)
  };
  let restored = null;
  const controller = createUrlHistoryController({ windowObject, onNavigate: (state) => { restored = state; } });
  controller.start();
  controller.replace({ settings: { compareBranch: "main" }, selectedPath: "README.md" });
  assert.equal(writes[0].method, "replace");
  assert.equal(writes[0].state.retained, true);
  assert.match(writes[0].url, /base=main/);
  assert.match(writes[0].url, /#overview$/);
  listeners.get("popstate")();
  assert.equal(restored.selectedPath, "README.md");
  controller.stop();
  assert.equal(listeners.has("popstate"), false);
});
