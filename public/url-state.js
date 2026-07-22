import { normalizeRefreshSeconds } from "./refresh-interval.js";

const booleanSettings = [
  ["local", "includeLocalChanges"],
  ["whitespace", "ignoreWhitespace"],
  ["lineEndings", "ignoreLineEndings"],
  ["blankLines", "ignoreBlankLines"],
  ["swap", "swapDiffSides"],
  ["refresh", "autoRefresh"],
  ["autoHide", "autoHideUnchanged"],
  ["gitMeta", "showGitMeta"]
];

export function selectUrlState(state) {
  const settings = state.settings || {};
  return {
    settings: {
      repoPath: settings.repoPath,
      compareBranch: settings.compareBranch,
      comparisonFrom: settings.comparisonFrom || "diff-head",
      comparisonTo: settings.comparisonTo || "current",
      fileView: settings.fileView,
      includeLocalChanges: settings.includeLocalChanges !== false,
      ignoreWhitespace: Boolean(settings.ignoreWhitespace),
      ignoreLineEndings: Boolean(settings.ignoreLineEndings),
      ignoreBlankLines: Boolean(settings.ignoreBlankLines),
      swapDiffSides: Boolean(settings.swapDiffSides),
      autoRefresh: Boolean(settings.autoRefresh),
      autoRefreshSeconds: normalizeRefreshSeconds(settings.autoRefreshSeconds),
      autoHideUnchanged: Boolean(settings.autoHideUnchanged),
      showGitMeta: Boolean(settings.showGitMeta),
      expandedPaths: Array.isArray(settings.expandedPaths) ? settings.expandedPaths : null
    },
    currentBranch: state.repo?.currentBranch || null,
    selectedPath: state.selectedPath,
    selectedFilePaths: state.selectedFilePaths,
    currentChangeIndex: state.currentChangeIndex,
    diffScrollTop: state.diffScrollTop,
    expandedContextBlocks: state.expandedContextBlocks,
    forceLoadedPaths: state.forceLoadedPaths,
    commitGraphOpen: Boolean(state.commitGraphOpen)
  };
}

export function serializeUrlState(snapshot) {
  const params = new URLSearchParams();
  const settings = snapshot.settings || {};
  setString(params, "repo", settings.repoPath);
  setString(params, "head", snapshot.currentBranch);
  setString(params, "base", settings.compareBranch);
  setString(params, "from", settings.comparisonFrom);
  setString(params, "to", settings.comparisonTo);
  setString(params, "file", snapshot.selectedPath);
  setString(params, "view", settings.fileView);
  params.set("refreshEvery", String(normalizeRefreshSeconds(settings.autoRefreshSeconds)));
  for (const [param, setting] of booleanSettings) {
    if (typeof settings[setting] === "boolean") params.set(param, settings[setting] ? "1" : "0");
  }
  for (const path of snapshot.selectedFilePaths || []) params.append("selected", path);
  if (Array.isArray(settings.expandedPaths)) {
    params.set("folders", "1");
    for (const path of settings.expandedPaths) params.append("folder", path);
  }
  if (Number.isInteger(snapshot.currentChangeIndex) && snapshot.currentChangeIndex >= 0) {
    params.set("change", String(snapshot.currentChangeIndex));
  }
  if (Number.isFinite(snapshot.diffScrollTop) && snapshot.diffScrollTop > 0) {
    params.set("scroll", String(Math.round(snapshot.diffScrollTop)));
  }
  if (snapshot.expandedContextBlocks && Object.keys(snapshot.expandedContextBlocks).length) {
    params.set("context", JSON.stringify(snapshot.expandedContextBlocks));
  }
  for (const [path, loaded] of Object.entries(snapshot.forceLoadedPaths || {})) {
    if (loaded) params.append("force", path);
  }
  if (snapshot.commitGraphOpen) params.set("graph", "1");
  const query = params.toString();
  return query ? `?${query}` : "";
}

export function parseUrlState(input) {
  const params = toSearchParams(input);
  const settings = {};
  readString(params, "repo", settings, "repoPath");
  readString(params, "base", settings, "compareBranch");
  readString(params, "from", settings, "comparisonFrom");
  readString(params, "to", settings, "comparisonTo");
  readString(params, "view", settings, "fileView");
  for (const [param, setting] of booleanSettings) {
    if (params.has(param)) settings[setting] = params.get(param) === "1";
  }
  if (params.has("refreshEvery")) settings.autoRefreshSeconds = normalizeRefreshSeconds(params.get("refreshEvery"));
  if (params.has("folders") || params.has("folder")) settings.expandedPaths = params.getAll("folder");
  const currentBranch = params.get("head") || null;
  const selectedPath = params.get("file") || null;
  const selectedFilePaths = params.getAll("selected");
  const currentChangeIndex = nonNegativeInteger(params.get("change"), -1);
  const diffScrollTop = nonNegativeNumber(params.get("scroll"), 0);
  const expandedContextBlocks = parseObject(params.get("context"));
  const forceLoadedPaths = Object.fromEntries(params.getAll("force").map((path) => [path, true]));
  return {
    settings,
    currentBranch,
    selectedPath,
    selectedFilePaths: selectedFilePaths.length ? selectedFilePaths : selectedPath ? [selectedPath] : [],
    currentChangeIndex,
    diffScrollTop,
    expandedContextBlocks,
    forceLoadedPaths,
    commitGraphOpen: params.get("graph") === "1"
  };
}

export function settingsPatchFromUrl(snapshot, currentSettings = {}) {
  const desired = { ...(snapshot.settings || {}), selectedPath: snapshot.selectedPath };
  return Object.fromEntries(Object.entries(desired).filter(([key, value]) => (
    value !== undefined && !valuesEqual(value, currentSettings[key])
  )));
}

export function createUrlHistoryController({ windowObject, onNavigate }) {
  let listening = false;
  const handlePopState = () => onNavigate(parseUrlState(windowObject.location.href));
  function write(method, snapshot) {
    const url = new URL(windowObject.location.href);
    url.search = serializeUrlState(snapshot);
    windowObject.history[method]({ ...(windowObject.history.state || {}), diffTool: true }, "", url);
  }
  return {
    start() {
      if (listening) return;
      listening = true;
      windowObject.addEventListener("popstate", handlePopState);
    },
    stop() {
      if (!listening) return;
      listening = false;
      windowObject.removeEventListener("popstate", handlePopState);
    },
    replace: (snapshot) => write("replaceState", snapshot),
    push: (snapshot) => write("pushState", snapshot),
    read: () => parseUrlState(windowObject.location.href)
  };
}

export function createUrlReplaceScheduler({ replace, delay = 120, setTimer = setTimeout, clearTimer = clearTimeout }) {
  let timer = null;
  let pending = null;
  function flush() {
    if (timer != null) clearTimer(timer);
    timer = null;
    if (pending == null) return;
    const snapshot = pending;
    pending = null;
    replace(snapshot);
  }
  return {
    schedule(snapshot) {
      pending = snapshot;
      if (timer != null) clearTimer(timer);
      timer = setTimer(flush, delay);
    },
    flush,
    cancel() {
      if (timer != null) clearTimer(timer);
      timer = null;
      pending = null;
    }
  };
}

function setString(params, key, value) {
  if (typeof value === "string" && value) params.set(key, value);
}

function readString(params, param, target, key) {
  const value = params.get(param);
  if (value) target[key] = value;
}

function toSearchParams(input) {
  if (input instanceof URLSearchParams) return new URLSearchParams(input);
  const text = String(input || "");
  if (text.startsWith("?")) return new URLSearchParams(text);
  return new URL(text || "http://local/", "http://local/").searchParams;
}

function nonNegativeInteger(value, fallback) {
  if (value == null || value === "") return fallback;
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed >= 0 ? parsed : fallback;
}

function nonNegativeNumber(value, fallback) {
  if (value == null || value === "") return fallback;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
}

function parseObject(value) {
  if (!value) return {};
  try {
    const parsed = JSON.parse(value);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function valuesEqual(left, right) {
  if (Array.isArray(left) || Array.isArray(right)) return JSON.stringify(left) === JSON.stringify(right);
  return left === right;
}
