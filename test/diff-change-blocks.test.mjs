import test from "node:test";
import assert from "node:assert/strict";
import { startsChangeBlock } from "../public/diff-change-blocks.js";

test("contiguous changes remain one block when their row types differ", () => {
  const activeBlock = {
    type: "modify",
    firstRowIndex: 10,
    lastRowIndex: 10
  };

  assert.equal(startsChangeBlock(activeBlock, 11), false);
});

test("changes separated by another row start a new block", () => {
  const activeBlock = {
    type: "modify",
    firstRowIndex: 10,
    lastRowIndex: 10
  };

  assert.equal(startsChangeBlock(activeBlock, 12), true);
});
