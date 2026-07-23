import test from "node:test";
import assert from "node:assert/strict";
import { compareTreeChildren } from "../public/tree-order.js";

test("tree entries group folders before files and sort each group alphabetically", () => {
  const entries = [
    { type: "file", name: "alpha.js" },
    { type: "folder", name: "Zulu" },
    { type: "file", name: "Beta.js" },
    { type: "folder", name: "bravo" }
  ];

  assert.deepEqual(entries.sort(compareTreeChildren), [
    { type: "folder", name: "bravo" },
    { type: "folder", name: "Zulu" },
    { type: "file", name: "alpha.js" },
    { type: "file", name: "Beta.js" }
  ]);
});
