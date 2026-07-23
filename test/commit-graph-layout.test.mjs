import test from "node:test";
import assert from "node:assert/strict";
import {
  commitParentComparisons,
  commitsBetweenHeadAndBase,
  layoutCommitGraph,
  updateCommitSelection
} from "../public/commit-graph-layout.js";

test("commit comparisons pair each selectable commit with its first parent", () => {
  assert.deepEqual(commitParentComparisons([
    { hash: "merge", parents: ["first", "second"] },
    { hash: "first", parents: ["root"] },
    { hash: "root", parents: [] }
  ]), [
    { from: "first", to: "merge" },
    { from: "root", to: "first" }
  ]);
});

test("commit graph layout keeps diverged histories in separate lanes", () => {
  const graph = layoutCommitGraph([
    { hash: "current", parents: ["base"] },
    { hash: "diff", parents: ["base"] },
    { hash: "base", parents: ["older"] },
    { hash: "older", parents: [] }
  ]);
  assert.equal(graph.rows[0].lane, 0);
  assert.equal(graph.rows[1].lane, 1);
  assert.equal(graph.rows[2].lane, 0);
  assert.equal(graph.maxLanes, 2);
  assert.equal(graph.edges.length, 3);
});

test("commit graph identifies commits exclusive to a branch head", () => {
  const commits = [
    { hash: "diff", parents: ["diff-parent"] },
    { hash: "diff-parent", parents: ["base"] },
    { hash: "current", parents: ["base"] },
    { hash: "base", parents: ["older"] },
    { hash: "older", parents: [] }
  ];

  assert.deepEqual([...commitsBetweenHeadAndBase(commits, "diff", "base")], ["diff", "diff-parent"]);
  assert.deepEqual([...commitsBetweenHeadAndBase(commits, "current", "base")], ["current"]);
});

test("commit selection uses first-parent ranges and rejects gaps", () => {
  const commits = [
    { hash: "newest", parents: ["middle"] },
    { hash: "middle", parents: ["oldest"] },
    { hash: "oldest", parents: ["base"] },
    { hash: "base", parents: [] }
  ];

  const single = updateCommitSelection(commits, [], null, "middle");
  assert.deepEqual(single, {
    hashes: ["middle"],
    from: "oldest",
    to: "middle",
    anchor: "middle",
    changed: true
  });

  const range = updateCommitSelection(commits, single.hashes, single.anchor, "newest", "range");
  assert.deepEqual(range.hashes, ["newest", "middle"]);
  assert.equal(range.from, "oldest");
  assert.equal(range.to, "newest");

  const oldest = updateCommitSelection(commits, [], null, "oldest");
  const rejectedGap = updateCommitSelection(commits, oldest.hashes, oldest.anchor, "newest", "toggle");
  assert.deepEqual(rejectedGap.hashes, ["oldest"]);
  assert.equal(rejectedGap.changed, false);
});

test("commit selection toggles contiguous boundaries", () => {
  const commits = [
    { hash: "newest", parents: ["middle"] },
    { hash: "middle", parents: ["oldest"] },
    { hash: "oldest", parents: ["base"] },
    { hash: "base", parents: [] }
  ];
  const selected = {
    hashes: ["newest", "middle"],
    anchor: "newest"
  };

  const removed = updateCommitSelection(commits, selected.hashes, selected.anchor, "newest", "toggle");
  assert.deepEqual(removed.hashes, ["middle"]);
  assert.equal(removed.from, "oldest");

  const added = updateCommitSelection(commits, removed.hashes, removed.anchor, "newest", "toggle");
  assert.deepEqual(added.hashes, ["newest", "middle"]);

  const cleared = updateCommitSelection(commits, ["middle"], "middle", "middle", "toggle");
  assert.deepEqual(cleared.hashes, []);
});

test("commit range selection resets when branches diverge", () => {
  const commits = [
    { hash: "current", parents: ["base"] },
    { hash: "diff", parents: ["base"] },
    { hash: "base", parents: ["older"] },
    { hash: "older", parents: ["root"] },
    { hash: "root", parents: [] }
  ];

  const selection = updateCommitSelection(commits, ["current"], "current", "diff", "range");
  assert.deepEqual(selection.hashes, ["diff"]);
  assert.equal(selection.from, "base");
  assert.equal(selection.to, "diff");
});
