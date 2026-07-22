import test from "node:test";
import assert from "node:assert/strict";
import { commitsBetweenHeadAndBase, layoutCommitGraph } from "../public/commit-graph-layout.js";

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
