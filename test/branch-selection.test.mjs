import test from "node:test";
import assert from "node:assert/strict";
import { normalizeBranchSnapshot, selectCompareBranch } from "../public/branch-selection.js";

test("compare branch falls back to main when the saved branch was deleted", () => {
  assert.equal(selectCompareBranch(["feature", "main"], "feature", "deleted"), "main");
});

test("compare branch uses another available branch when main is current", () => {
  assert.equal(selectCompareBranch(["main", "feature"], "main", "deleted"), "feature");
});

test("stale URL branches recover to the repository's current comparison", () => {
  const snapshot = {
    currentBranch: "deleted-head",
    settings: { compareBranch: "deleted-base", fileView: "tree" }
  };
  const repo = {
    currentBranch: "feature",
    branches: ["feature", "main"],
    settings: { compareBranch: "main" }
  };

  assert.deepEqual(normalizeBranchSnapshot(snapshot, repo), {
    currentBranch: "feature",
    settings: { compareBranch: "main", fileView: "tree" }
  });
});
