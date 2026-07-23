import test from "node:test";
import assert from "node:assert/strict";
import { createRequestCache } from "../public/request-cache.js";

test("request cache deduplicates in-flight loads and evicts least-recent entries", async () => {
  const cache = createRequestCache(2);
  let loads = 0;
  const load = async (value) => {
    loads += 1;
    return value;
  };

  const first = cache.get("first", () => load(1));
  const duplicate = cache.get("first", () => load(2));
  assert.equal(first, duplicate);
  assert.equal(await duplicate, 1);
  assert.equal(loads, 1);

  await cache.get("second", () => load(2));
  await cache.get("first", () => load(3));
  cache.delete("first");
  assert.equal(await cache.get("first", () => load(3)), 3);
  await cache.get("third", () => load(3));
  assert.equal(cache.size, 2);

  assert.equal(await cache.get("second", () => load(4)), 4);
  assert.equal(loads, 5);
});

test("request cache retries rejected loads", async () => {
  const cache = createRequestCache(2);
  await assert.rejects(cache.get("failure", async () => {
    throw new Error("failed");
  }));
  assert.equal(cache.size, 0);
  assert.equal(await cache.get("failure", async () => "recovered"), "recovered");
});
