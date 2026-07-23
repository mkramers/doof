import test from "node:test";
import assert from "node:assert/strict";
import { createLatestTaskRunner } from "../public/latest-task-runner.js";

function deferred() {
  let resolve;
  const promise = new Promise((next) => {
    resolve = next;
  });
  return { promise, resolve };
}

test("latest task runner coalesces pending work", async () => {
  const completed = [];
  const runner = createLatestTaskRunner(async (value) => completed.push(value), 60_000);

  runner.schedule("first");
  runner.schedule("latest");
  await runner.flush();

  assert.deepEqual(completed, ["latest"]);
});

test("latest task runner is single-flight and keeps only the newest queued task", async () => {
  const gate = deferred();
  const started = [];
  let active = 0;
  let maximumActive = 0;
  const runner = createLatestTaskRunner(async (value) => {
    started.push(value);
    active += 1;
    maximumActive = Math.max(maximumActive, active);
    if (value === "first") await gate.promise;
    active -= 1;
  }, 60_000);

  runner.schedule("first");
  const running = runner.flush();
  await Promise.resolve();
  runner.schedule("second");
  runner.schedule("latest");
  gate.resolve();
  await running;
  runner.cancel();

  assert.deepEqual(started, ["first", "latest"]);
  assert.equal(maximumActive, 1);
});
