import test from "node:test";
import assert from "node:assert/strict";

test("batched commit warming seeds individual comparison requests", async () => {
  const originalFetch = globalThis.fetch;
  const requests = [];
  globalThis.fetch = async (path) => {
    requests.push(path);
    return new Response(JSON.stringify({
      comparisons: [{
        from: "parent",
        to: "commit",
        diff: { files: [{ path: "changed.js", status: "M" }] }
      }]
    }), {
      status: 200,
      headers: { "content-type": "application/json" }
    });
  };

  try {
    const { diffService } = await import("../public/services.js?batched-warming");
    await diffService.warmComparisons("main", [{ from: "parent", to: "commit" }]);
    const diff = await diffService.list("main", "parent", "commit");

    assert.deepEqual(diff.files, [{ path: "changed.js", status: "M" }]);
    assert.deepEqual(requests, ["/api/commit-diffs"]);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
