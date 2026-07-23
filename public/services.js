import { api } from "./api.js";
import { createRequestCache } from "./request-cache.js";

const comparisonCache = createRequestCache(300);
const fileDiffCache = createRequestCache(500);

function comparisonPath(target, from, to) {
  const query = new URLSearchParams({ target });
  if (from) query.set("from", from);
  if (to) query.set("to", to);
  return `/api/diff?${query}`;
}

export const settingsService = {
  patch: (patch) => api("/api/settings", {
    method: "PATCH",
    body: JSON.stringify(patch)
  })
};

export const repositoryService = {
  current: () => api("/api/repo"),
  list: () => api("/api/repos"),
  branchSync(branches = []) {
    const query = new URLSearchParams();
    branches.forEach((branch) => query.append("branch", branch));
    return api(`/api/branch-sync${query.size ? `?${query}` : ""}`);
  },
  checkout: (branch) => api("/api/checkout", {
    method: "POST",
    body: JSON.stringify({ branch })
  })
};

export const diffService = {
  list(target, from, to, options = {}) {
    const path = comparisonPath(target, from, to);
    if (options.refresh) comparisonCache.delete(path);
    return comparisonCache.get(path, () => api(path));
  },
  graph: (target) => api(`/api/commit-graph?target=${encodeURIComponent(target)}`),
  warmComparisons(target, comparisons) {
    const batch = api("/api/commit-diffs", {
      method: "POST",
      body: JSON.stringify({ target, comparisons })
    }).then((payload) => new Map(
      payload.comparisons.map((comparison) => [
        comparisonPath(target, comparison.from, comparison.to),
        comparison.diff
      ])
    ));
    comparisons.forEach(({ from, to }) => {
      const path = comparisonPath(target, from, to);
      comparisonCache.get(path, async () => (await batch).get(path));
    });
    return batch;
  },
  file({ target, from, to, path, oldPath, force = false, refresh = false }) {
    const query = new URLSearchParams({ target, path });
    if (from) query.set("from", from);
    if (to) query.set("to", to);
    if (oldPath) query.set("oldPath", oldPath);
    if (force) query.set("force", "1");
    const requestPath = `/api/file-diff?${query}`;
    if (refresh) fileDiffCache.delete(requestPath);
    return fileDiffCache.get(requestPath, () => api(requestPath));
  },
  clearComparisonCache() {
    comparisonCache.clear();
  },
  clearFileCache() {
    fileDiffCache.clear();
  },
  clearCache() {
    comparisonCache.clear();
    fileDiffCache.clear();
  },
  restoreFiles: (paths, source) => api("/api/get-from-branch", {
    method: "POST",
    body: JSON.stringify({ paths, source })
  }),
  restoreHunk: ({ path, oldPath, rows, source }) => api("/api/get-hunk-from-branch", {
    method: "POST",
    body: JSON.stringify({ path, oldPath, rows, source })
  })
};
