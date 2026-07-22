import test from "node:test";
import assert from "node:assert/strict";
import { normalizeRefreshSeconds } from "../public/refresh-interval.js";

test("auto-refresh frequency is rounded and bounded", () => {
  assert.equal(normalizeRefreshSeconds(2.6), 3);
  assert.equal(normalizeRefreshSeconds(0), 1);
  assert.equal(normalizeRefreshSeconds(999), 300);
  assert.equal(normalizeRefreshSeconds("invalid"), 4);
});
