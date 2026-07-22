import test from "node:test";
import assert from "node:assert/strict";
import {
  createUrlHistoryController,
  createUrlReplaceScheduler,
  parseUrlState,
  selectUrlState,
  serializeUrlState,
  settingsPatchFromUrl
} from "../public/url-state.js";

test("URL state round-trips navigation, options, folders, and scroll", () => {
  const snapshot = selectUrlState({
    repo: { currentBranch: "feature/work" },
    settings: {
      repoPath: "/repo with spaces",
      compareBranch: "feature/ui",
      comparisonFrom: "abc1234",
      comparisonTo: "def5678",
      fileView: "tree",
      includeLocalChanges: true,
      ignoreWhitespace: false,
      ignoreLineEndings: true,
      ignoreBlankLines: false,
      swapDiffSides: false,
      autoRefresh: true,
      autoRefreshSeconds: 7,
      autoHideUnchanged: true,
      showGitMeta: true,
      expandedPaths: ["src", "src/services"]
    },
    selectedPath: "src/app.py",
    selectedFilePaths: ["src/app.py", "README.md"],
    currentChangeIndex: 3,
    diffScrollTop: 412.4,
    expandedContextBlocks: { "10-80": { top: 23, bottom: 3 } },
    forceLoadedPaths: { "src/generated/report.py": true },
    commitGraphOpen: true
  });
  const parsed = parseUrlState(serializeUrlState(snapshot));
  assert.deepEqual(parsed, {
    settings: snapshot.settings,
    currentBranch: "feature/work",
    selectedPath: "src/app.py",
    selectedFilePaths: ["src/app.py", "README.md"],
    currentChangeIndex: 3,
    diffScrollTop: 412,
    expandedContextBlocks: { "10-80": { top: 23, bottom: 3 } },
    forceLoadedPaths: { "src/generated/report.py": true },
    commitGraphOpen: true
  });
});

test("URL parsing rejects invalid numeric navigation values", () => {
  const parsed = parseUrlState("?file=README.md&change=-4&scroll=wat&refreshEvery=9999");
  assert.equal(parsed.currentChangeIndex, -1);
  assert.equal(parsed.diffScrollTop, 0);
  assert.deepEqual(parsed.selectedFilePaths, ["README.md"]);
  assert.deepEqual(parsed.expandedContextBlocks, {});
  assert.deepEqual(parsed.forceLoadedPaths, {});
  assert.equal(parsed.commitGraphOpen, false);
  assert.equal(parsed.settings.autoRefreshSeconds, 300);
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

test("replace scheduler coalesces high-frequency state changes", () => {
  let scheduled = null;
  const replacements = [];
  const scheduler = createUrlReplaceScheduler({
    replace: (snapshot) => replacements.push(snapshot),
    setTimer: (callback) => {
      scheduled = callback;
      return 1;
    },
    clearTimer: () => {}
  });
  scheduler.schedule({ diffScrollTop: 10 });
  scheduler.schedule({ diffScrollTop: 20 });
  assert.deepEqual(replacements, []);
  scheduled();
  assert.deepEqual(replacements, [{ diffScrollTop: 20 }]);
});

test("URL restoration patches only settings that actually changed", () => {
  const snapshot = {
    settings: {
      repoPath: "/repo",
      compareBranch: "main",
      expandedPaths: ["src"],
      swapDiffSides: false
    },
    selectedPath: "src/app.py"
  };
  assert.deepEqual(settingsPatchFromUrl(snapshot, {
    repoPath: "/repo",
    compareBranch: "main",
    expandedPaths: ["src"],
    swapDiffSides: false,
    selectedPath: "old.py"
  }), { selectedPath: "src/app.py" });
});
