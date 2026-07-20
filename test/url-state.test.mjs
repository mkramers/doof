import test from "node:test";
import assert from "node:assert/strict";
import { parseUrlState, selectUrlState, serializeUrlState } from "../public/url-state.js";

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
