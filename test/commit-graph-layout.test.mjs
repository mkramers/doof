import test from "node:test";
import assert from "node:assert/strict";
import { layoutCommitGraph } from "../public/commit-graph-layout.js";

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
