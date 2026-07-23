import { api } from "./api.js";
import { createRequestCache } from "./request-cache.js";

const comparisonCache = createRequestCache(300);
const fileDiffCache = createRequestCache(500);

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
    const query = new URLSearchParams({ target });
    if (from) query.set("from", from);
    if (to) query.set("to", to);
    const path = `/api/diff?${query}`;
    if (options.refresh) comparisonCache.delete(path);
    return comparisonCache.get(path, () => api(path));
  },
  graph: (target) => api(`/api/commit-graph?target=${encodeURIComponent(target)}`),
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
