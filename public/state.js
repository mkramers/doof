export function createInitialState(overrides = {}) {
  return {
    settings: null,
    repo: null,
    repos: [],
    worktrees: [],
    files: [],
    filesSignature: "",
    visibleFiles: [],
    selectedPath: null,
    selectedFilePaths: [],
    diffRows: [],
    diffSignature: "",
    diffChangeBlocks: [],
    expandedContextBlocks: {},
    forceLoadedPaths: {},
    currentChangeIndex: -1,
    diffScrollTop: 0,
    commitGraph: null,
    commitGraphOpen: false,
    commitGraphMaximized: false,
    selectedCommitHashes: [],
    commitSelectionAnchor: null,
    commitGraphSearchOpen: false,
    commitGraphSearchQuery: "",
    selectedBranchIndex: 0,
    selectedPaletteAction: "diff",
    paletteMode: "diff",
    paletteQuery: "",
    paletteSyncLoading: false,
    ...overrides
  };
}

export function reduceState(current, action) {
  switch (action.type) {
    case "app/hydrated": {
      const settings = { expandedPaths: null, ...action.repo.settings };
      const selectedPath = settings.selectedPath || null;
      return {
        ...current,
        repo: action.repo,
        settings,
        selectedPath,
        selectedFilePaths: selectedPath ? [selectedPath] : []
      };
    }
    case "settings/patched":
      return { ...current, settings: { ...current.settings, ...action.patch } };
    case "repo/branch-sync-loaded": {
      if (!current.repo || action.root !== current.repo.root) return current;
      const syncByName = new Map(action.branches.map((branch) => [branch.name, branch.originSync]));
      return {
        ...current,
        repo: {
          ...current.repo,
          branchDetails: current.repo.branchDetails.map((branch) => ({
            ...branch,
            originSync: syncByName.get(branch.name) || branch.originSync
          }))
        }
      };
    }
    case "repos/loaded":
      return { ...current, repos: action.repos };
    case "files/loaded":
      return { ...current, files: action.files, filesSignature: action.signature };
    case "files/visible-set":
      return { ...current, visibleFiles: action.files };
    case "selection/set":
      return {
        ...current,
        selectedPath: action.path === undefined ? current.selectedPath : action.path,
        selectedFilePaths: action.paths === undefined ? current.selectedFilePaths : action.paths
      };
    case "diff/rendered":
      return {
        ...current,
        diffRows: action.rows,
        diffChangeBlocks: action.changeBlocks,
        diffSignature: action.signature === undefined ? current.diffSignature : action.signature
      };
    case "diff/signature-set":
      return { ...current, diffSignature: action.signature };
    case "diff/cleared":
      return {
        ...current,
        ...(action.clearSelection ? { selectedPath: null, selectedFilePaths: [] } : {}),
        diffRows: [],
        diffSignature: "",
        diffChangeBlocks: [],
        currentChangeIndex: -1
      };
    case "diff/current-change-set":
      return { ...current, currentChangeIndex: action.index };
    case "navigation/patched":
      return { ...current, ...action.patch };
    case "diff/context-set":
      return { ...current, expandedContextBlocks: action.blocks };
    case "diff/force-path":
      return {
        ...current,
        forceLoadedPaths: { ...current.forceLoadedPaths, [action.path]: true }
      };
    case "diff/force-paths-set":
      return { ...current, forceLoadedPaths: action.paths };
    case "palette/patched":
      return { ...current, ...action.patch };
    case "commit-graph/loaded":
      return { ...current, commitGraph: action.graph };
    case "commit-graph/toggled":
      return { ...current, commitGraphOpen: action.open };
    case "commit-graph/maximized":
      return { ...current, commitGraphMaximized: action.maximized };
    case "commit-graph/selection-set":
      return {
        ...current,
        selectedCommitHashes: action.hashes,
        commitSelectionAnchor: action.anchor
      };
    case "commit-graph/search-set":
      return {
        ...current,
        commitGraphSearchOpen: action.open,
        commitGraphSearchQuery: action.query
      };
    case "test/reset":
      return createInitialState(action.state);
    default:
      return current;
  }
}

export function createStore(reducer, initialState) {
  let current = initialState;
  const listeners = new Set();
  return {
    getState: () => current,
    dispatch(action) {
      const previous = current;
      current = reducer(current, action);
      if (current !== previous) listeners.forEach((listener) => listener(current, previous, action));
      return action;
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    }
  };
}

export const store = createStore(reduceState, createInitialState());

export const actions = {
  hydrate: (repo) => store.dispatch({ type: "app/hydrated", repo }),
  patchSettings: (patch) => store.dispatch({ type: "settings/patched", patch }),
  loadBranchSync: (root, branches) => store.dispatch({ type: "repo/branch-sync-loaded", root, branches }),
  setRepos: (repos) => store.dispatch({ type: "repos/loaded", repos }),
  setFiles: (files, signature) => store.dispatch({ type: "files/loaded", files, signature }),
  setVisibleFiles: (files) => store.dispatch({ type: "files/visible-set", files }),
  setSelection: ({ path, paths } = {}) => store.dispatch({ type: "selection/set", path, paths }),
  setRenderedDiff: (rows, changeBlocks, signature) => store.dispatch({ type: "diff/rendered", rows, changeBlocks, signature }),
  setDiffSignature: (signature) => store.dispatch({ type: "diff/signature-set", signature }),
  clearDiff: (clearSelection = false) => store.dispatch({ type: "diff/cleared", clearSelection }),
  setCurrentChange: (index) => store.dispatch({ type: "diff/current-change-set", index }),
  patchNavigation: (patch) => store.dispatch({ type: "navigation/patched", patch }),
  setContextBlocks: (blocks) => store.dispatch({ type: "diff/context-set", blocks }),
  forceLoadPath: (path) => store.dispatch({ type: "diff/force-path", path }),
  setForceLoadedPaths: (paths) => store.dispatch({ type: "diff/force-paths-set", paths }),
  patchPalette: (patch) => store.dispatch({ type: "palette/patched", patch }),
  setCommitGraph: (graph) => store.dispatch({ type: "commit-graph/loaded", graph }),
  setCommitGraphOpen: (open) => store.dispatch({ type: "commit-graph/toggled", open }),
  setCommitGraphMaximized: (maximized) => store.dispatch({ type: "commit-graph/maximized", maximized }),
  setCommitSelection: (hashes, anchor) => store.dispatch({ type: "commit-graph/selection-set", hashes, anchor }),
  setCommitGraphSearch: (open, query = "") => store.dispatch({ type: "commit-graph/search-set", open, query })
};

export const selectors = {
  selectedFile: (current = store.getState()) => current.files.find((file) => file.path === current.selectedPath) || null,
  selectedPaths: (current = store.getState()) => current.selectedFilePaths.length
    ? current.selectedFilePaths
    : current.selectedPath ? [current.selectedPath] : [],
  branch: (name, current = store.getState()) => current.repo?.branchDetails?.find((branch) => branch.name === name) || null
};

export const state = new Proxy({}, {
  get: (_target, property) => store.getState()[property],
  set: () => {
    throw new TypeError("Application state is read-only; dispatch a store action instead");
  },
  ownKeys: () => Reflect.ownKeys(store.getState()),
  getOwnPropertyDescriptor: () => ({ enumerable: true, configurable: true })
});
