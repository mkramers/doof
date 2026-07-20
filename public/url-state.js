const booleanSettings = [
  ["local", "includeLocalChanges"],
  ["whitespace", "ignoreWhitespace"],
  ["lineEndings", "ignoreLineEndings"],
  ["blankLines", "ignoreBlankLines"],
  ["swap", "swapDiffSides"],
  ["autoHide", "autoHideUnchanged"],
  ["gitMeta", "showGitMeta"]
];

export function selectUrlState(state) {
  const settings = state.settings || {};
  return {
    settings: {
      repoPath: settings.repoPath,
      compareBranch: settings.compareBranch,
      fileView: settings.fileView,
      includeLocalChanges: settings.includeLocalChanges !== false,
      ignoreWhitespace: Boolean(settings.ignoreWhitespace),
      ignoreLineEndings: Boolean(settings.ignoreLineEndings),
      ignoreBlankLines: Boolean(settings.ignoreBlankLines),
      swapDiffSides: Boolean(settings.swapDiffSides),
      autoHideUnchanged: Boolean(settings.autoHideUnchanged),
      showGitMeta: Boolean(settings.showGitMeta),
      expandedPaths: Array.isArray(settings.expandedPaths) ? settings.expandedPaths : null
    },
    currentBranch: state.repo?.currentBranch || null,
    selectedPath: state.selectedPath,
    selectedFilePaths: state.selectedFilePaths,
    currentChangeIndex: state.currentChangeIndex,
    diffScrollTop: state.diffScrollTop
  };
}

export function serializeUrlState(snapshot) {
  const params = new URLSearchParams();
  const settings = snapshot.settings || {};
  setString(params, "repo", settings.repoPath);
  setString(params, "head", snapshot.currentBranch);
  setString(params, "base", settings.compareBranch);
  setString(params, "file", snapshot.selectedPath);
  setString(params, "view", settings.fileView);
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
  const query = params.toString();
  return query ? `?${query}` : "";
}

export function parseUrlState(input) {
  const params = toSearchParams(input);
  const settings = {};
  readString(params, "repo", settings, "repoPath");
  readString(params, "base", settings, "compareBranch");
  readString(params, "view", settings, "fileView");
  for (const [param, setting] of booleanSettings) {
    if (params.has(param)) settings[setting] = params.get(param) === "1";
  }
  if (params.has("folders") || params.has("folder")) settings.expandedPaths = params.getAll("folder");
  const currentBranch = params.get("head") || null;
  const selectedPath = params.get("file") || null;
  const selectedFilePaths = params.getAll("selected");
  const currentChangeIndex = nonNegativeInteger(params.get("change"), -1);
  const diffScrollTop = nonNegativeNumber(params.get("scroll"), 0);
  return {
    settings,
    currentBranch,
    selectedPath,
    selectedFilePaths: selectedFilePaths.length ? selectedFilePaths : selectedPath ? [selectedPath] : [],
    currentChangeIndex,
    diffScrollTop
  };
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
