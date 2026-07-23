import { els } from "./dom.js";
import { configureCommitGraph, renderCommitGraph } from "./commit-graph.js";
import { commitParentComparisons } from "./commit-graph-layout.js";
import {
  clearDiff,
  configureDiffViewer,
  renderDiff,
  renderDiffNotice,
  resizeDiffViewer,
  scrollDiffPanelToOverviewPoint,
  setCurrentChange,
  showError,
  updateOverviewViewport
} from "./diff-viewer.js";
import {
  allFolderPaths,
  collapseAllFolders,
  configureFileList,
  expandAllFolders,
  focusSelectedFile,
  orderedFiles,
  renderFiles,
  revealFileInTree,
  selectAdjacentVisibleFile
} from "./file-list.js";
import { mountIcon } from "./icons.js";
import { createLatestTaskRunner } from "./latest-task-runner.js";
import { appendChangeCounts, basename, displaySidesAreReversed, statusGlyph, statusLabel, visualStatus } from "./path-utils.js";
import {
  closePalette,
  configurePalette,
  openPalette,
  paletteEntries,
  renderPalette,
  runPaletteEntryAction
} from "./palette.js";
import { normalizeRefreshSeconds } from "./refresh-interval.js";
import { applySettings, patchSettings } from "./settings.js";
import { diffService, repositoryService, settingsService } from "./services.js";
import { actions, selectors, state } from "./state.js";
import {
  createUrlHistoryController,
  createUrlReplaceScheduler,
  selectUrlState,
  settingsPatchFromUrl
} from "./url-state.js";

configureFileList({
  patchSettings,
  navigationChanged: syncUrlState,
  selectFile,
  toggleFileSelection,
  rangeSelectFile,
  openFileContextMenu,
  showError
});

configurePalette({
  checkoutBranch,
  diffAgainst,
  loadBranchSync: loadPaletteBranchSync,
  commands: {
    refresh: refreshQuietly,
    openSettings: openSettingsDialog,
    openRepoMenu: () => els.repoMenu.classList.remove("hidden"),
    chooseCurrentBranch: () => openPalette("current"),
    chooseDiffBranch: () => openPalette("diff"),
    toggleCommitGraph: openCommitGraph,
    toggleLocalChanges,
    toggleAutoRefresh,
    toggleSwapSides,
    expandAllFolders,
    collapseAllFolders,
    previousDifference: () => navigateDifference(-1),
    nextDifference: () => navigateDifference(1),
    previousFile: () => selectAdjacentVisibleFile(-1),
    nextFile: () => selectAdjacentVisibleFile(1),
    copyRelativePath: () => copySelectedPath(false),
    copyAbsolutePath: () => copySelectedPath(true),
    toggleAutoHide,
    ignoreWhitespace: () => toggleIgnoreOption("ignoreWhitespace"),
    ignoreLineEndings: () => toggleIgnoreOption("ignoreLineEndings"),
    ignoreBlankLines: () => toggleIgnoreOption("ignoreBlankLines"),
    treeView: () => setFileViewMode("tree"),
    flatView: () => setFileViewMode("flat")
  }
});

configureDiffViewer({
  clearChangeBlock,
  currentChangeChanged: scheduleUrlStateReplace,
  contextChanged: scheduleUrlStateReplace
});

configureCommitGraph({
  selectComparison,
  selectCommits,
  showError
});

let autoRefreshTimer = null;
let autoRefreshInFlight = false;
let toastTimer = null;
let applyingUrlState = false;
let urlRestoreGeneration = 0;
let urlStateReady = false;
let fileSelectionGeneration = 0;
let diffPrefetchGeneration = 0;
let comparisonGeneration = 0;
let commitSelectionRevision = 0;
let commitComparisonPrefetchGeneration = 0;
const diffPrefetchConcurrency = 4;
const commitComparisonPrefetchConcurrency = 2;
const commitSelectionRunner = createLatestTaskRunner(applyCommitSelection);

const urlHistory = createUrlHistoryController({
  windowObject: window,
  onNavigate: (snapshot) => restoreUrlState(snapshot)
});
const urlReplaceScheduler = createUrlReplaceScheduler({
  replace: (snapshot) => urlHistory.replace(snapshot)
});

async function initializeApplication() {
  if (window.location.search.length > 1) {
    const snapshot = urlHistory.read();
    renderUrlPreview(snapshot);
    await restoreUrlState(snapshot);
  } else {
    await refreshAll();
    urlHistory.replace(selectUrlState(state));
  }
  urlHistory.start();
  urlStateReady = true;
}

function renderUrlPreview(snapshot) {
  const repoPath = snapshot.settings.repoPath;
  const current = snapshot.currentBranch;
  const base = snapshot.settings.compareBranch;
  if (repoPath) {
    els.repoValue.textContent = basename(repoPath);
    els.repoRow.title = repoPath;
  }
  if (current) {
    els.currentBranchValue.textContent = current;
    setBranchSyncLoading(els.currentBranchSync, current);
  }
  if (base) {
    els.diffBranchValue.textContent = base;
    setBranchSyncLoading(els.diffBranchSync, base);
    els.getFromBranchButton.textContent = `Get From ${base}`;
  }
}

function setBranchSyncLoading(target, branch) {
  target.textContent = "…";
  target.className = "branch-sync branch-sync-loading";
  target.title = `Checking origin status for ${branch}`;
  target.setAttribute("aria-label", target.title);
}

function syncUrlState(method = "replace") {
  if (!urlStateReady || applyingUrlState) return;
  urlReplaceScheduler.cancel();
  urlHistory[method](selectUrlState(state));
}

function scheduleUrlStateReplace() {
  if (!urlStateReady || applyingUrlState) return;
  urlReplaceScheduler.schedule(selectUrlState(state));
}

async function restoreUrlState(snapshot) {
  const generation = ++urlRestoreGeneration;
  urlReplaceScheduler.cancel();
  applyingUrlState = true;
  try {
    let repo = await repositoryService.current();
    const initialPatch = settingsPatchFromUrl(snapshot, repo.settings);
    if (initialPatch.repoPath) {
      invalidateDiffCache();
      await settingsService.patch({ repoPath: initialPatch.repoPath });
      repo = await repositoryService.current();
    }
    if (snapshot.currentBranch && snapshot.currentBranch !== repo.currentBranch) {
      invalidateDiffCache();
      repo = await repositoryService.checkout(snapshot.currentBranch);
    }
    const settingsPatch = settingsPatchFromUrl(snapshot, repo.settings);
    delete settingsPatch.repoPath;
    if (["includeLocalChanges", "ignoreWhitespace", "ignoreLineEndings", "ignoreBlankLines"]
      .some((key) => key in settingsPatch)) {
      invalidateDiffCache();
    }
    if (Object.keys(settingsPatch).length) {
      const settings = await settingsService.patch(settingsPatch);
      repo = { ...repo, settings };
    }
    if (generation !== urlRestoreGeneration) return;
    setCommitGraphVisibility(Boolean(snapshot.commitGraphOpen));
    await refreshAll({ navigationState: snapshot, repo });
  } catch (error) {
    showError(error);
  } finally {
    if (generation === urlRestoreGeneration) applyingUrlState = false;
  }
}

async function loadPaletteBranchSync() {
  if (state.paletteSyncLoading || !state.repo) return;
  actions.patchPalette({ paletteSyncLoading: true });
  try {
    const payload = await repositoryService.branchSync();
    if (payload.root !== state.repo.root) return;
    actions.loadBranchSync(payload.root, payload.branches);
    if (!els.palette.classList.contains("hidden")) renderPalette();
  } catch (error) {
    showError(error);
  } finally {
    actions.patchPalette({ paletteSyncLoading: false });
  }
}

async function loadVisibleBranchSync() {
  if (!state.repo || !state.settings) return;
  const branches = [...new Set([state.repo.currentBranch, state.settings.compareBranch].filter(Boolean))];
  try {
    const payload = await repositoryService.branchSync(branches);
    actions.loadBranchSync(payload.root, payload.branches);
    if (payload.root === state.repo?.root) renderRepoBadges();
  } catch {
    // Repository metadata and diffs remain usable when sync inspection fails.
  }
}

function mountToolbarIcons() {
  mountIcon(els.expandAllButton, "expandAll");
  mountIcon(els.collapseAllButton, "collapseAll");
  mountIcon(els.copyPathButton, "copy");
  mountIcon(els.autoHideButton, "autoHide");
}

function fileListSignature(files) {
  return files.map((file) => [
    file.path,
    file.oldPath || "",
    file.status,
    file.added,
    file.deleted,
    file.localChange ? 1 : 0,
    file.localOnly ? 1 : 0,
    file.localStatus || ""
  ].join("\0")).join("\n");
}

function diffRowsSignature(rows) {
  return rows.map((row) => [
    row.type,
    row.leftNumber,
    row.rightNumber,
    row.leftText,
    row.rightText
  ].join("\0")).join("\n");
}

function selectedAbsolutePath() {
  if (!state.selectedPath || !state.repo?.root) return "";
  return `${state.repo.root.replace(/\/$/, "")}/${state.selectedPath}`;
}

function showToast(message) {
  if (toastTimer) clearTimeout(toastTimer);
  els.toast.textContent = message;
  els.toast.classList.remove("hidden");
  toastTimer = setTimeout(() => {
    els.toast.classList.add("hidden");
  }, 1800);
}

async function copyText(text) {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text);
    return;
  }
  const input = document.createElement("textarea");
  input.value = text;
  input.setAttribute("readonly", "");
  input.style.position = "fixed";
  input.style.opacity = "0";
  document.body.append(input);
  input.select();
  document.execCommand("copy");
  input.remove();
}

async function copySelectedPath(absolute) {
  if (!state.selectedPath) return;
  const text = absolute ? selectedAbsolutePath() : state.selectedPath;
  if (!text) return;
  await copyText(text);
  showToast(`${absolute ? "Absolute" : "Relative"} path copied: ${text}`);
}

function quietRefreshOptions() {
  return {
    quiet: true,
    selectOptions: {
      quiet: true,
      preserveScrollTop: els.diffPanel.scrollTop,
      preserveChange: true
    }
  };
}

async function refreshQuietly() {
  invalidateDiffCache();
  await refreshAll(quietRefreshOptions());
  syncUrlState("replace");
}

async function toggleLocalChanges() {
  const includeLocalChanges = state.settings.includeLocalChanges === false;
  actions.patchSettings({ includeLocalChanges });
  applySettings();
  await patchSettings({ includeLocalChanges });
  invalidateDiffCache();
  await refreshAll();
  syncUrlState("replace");
}

async function toggleSwapSides() {
  const swapDiffSides = !state.settings.swapDiffSides;
  actions.patchSettings({ swapDiffSides });
  applySettings();
  const selectedFile = state.files.find((file) => file.path === state.selectedPath);
  renderFiles();
  if (selectedFile) {
    const displayStatus = visualStatus(selectedFile.status, displaySidesAreReversed(state.settings));
    els.diffStatusIcon.textContent = statusGlyph(displayStatus);
    els.diffStatusIcon.className = `diff-status-icon status-pill-${displayStatus}`;
    els.diffStatusIcon.title = statusLabel(displayStatus);
  }
  renderGlobalDiffCount();
  renderDiff(state.diffRows, selectedFile);
  await patchSettings({ swapDiffSides });
  syncUrlState("replace");
}

async function toggleAutoHide() {
  if (!state.settings) return;
  const autoHideUnchanged = !state.settings.autoHideUnchanged;
  actions.patchSettings({ autoHideUnchanged });
  actions.setContextBlocks({});
  applySettings();
  if (state.selectedPath) renderDiff(state.diffRows, state.files.find((file) => file.path === state.selectedPath));
  await patchSettings({ autoHideUnchanged });
  syncUrlState("replace");
}

async function toggleIgnoreOption(key) {
  const enabled = !state.settings[key];
  actions.patchSettings({ [key]: enabled });
  applySettings();
  await patchSettings({ [key]: enabled });
  invalidateDiffCache();
  await refreshAll();
  syncUrlState("replace");
}

async function setFileViewMode(fileView) {
  if (state.settings.fileView === fileView) return;
  const expandedPaths = fileView === "tree" ? allFolderPaths() : state.settings.expandedPaths;
  actions.patchSettings({ fileView, expandedPaths });
  applySettings();
  renderFiles();
  await patchSettings({
    fileView,
    expandedPaths
  });
  syncUrlState("replace");
}

function syncAutoRefresh() {
  if (autoRefreshTimer) {
    clearInterval(autoRefreshTimer);
    autoRefreshTimer = null;
  }
  if (!state.settings?.autoRefresh) return;
  autoRefreshTimer = setInterval(async () => {
    if (autoRefreshInFlight) return;
    autoRefreshInFlight = true;
    try {
      diffService.clearComparisonCache();
      await refreshAll({
        quiet: true,
        refreshComparison: true,
        refreshChangedFiles: true,
        selectOptions: {
          quiet: true,
          refreshFile: true,
          preserveScrollTop: els.diffPanel.scrollTop,
          preserveChange: true
        }
      });
    } finally {
      autoRefreshInFlight = false;
    }
  }, normalizeRefreshSeconds(state.settings.autoRefreshSeconds) * 1000);
}

async function setAutoRefresh(autoRefresh) {
  actions.patchSettings({ autoRefresh });
  applySettings();
  syncAutoRefresh();
  await patchSettings({ autoRefresh });
  syncUrlState("replace");
}

async function toggleAutoRefresh() {
  await setAutoRefresh(!state.settings.autoRefresh);
}

function branchSync(name) {
  return state.repo?.branchDetails?.find((branch) => branch.name === name)?.originSync || null;
}

function renderBranchSync(target, name) {
  const sync = branchSync(name);
  let text = "…";
  let status = "loading";
  let label = `Checking origin status for ${name}`;
  if (sync?.status === "synced") {
    text = "✓";
    status = sync.status;
    label = `${name} is in sync with ${sync.remote}`;
  } else if (sync?.status === "missing") {
    text = "∅";
    status = sync.status;
    label = `${name} has no ${sync.remote} branch`;
  } else if (sync?.status === "out-of-sync") {
    status = sync.status;
    const parts = [];
    if (sync.ahead) parts.push(`+${sync.ahead}`);
    if (sync.behind) parts.push(`−${sync.behind}`);
    text = parts.join(" ");
    const details = [
      sync.ahead ? `${sync.ahead} ahead` : "",
      sync.behind ? `${sync.behind} behind` : ""
    ].filter(Boolean).join(", ");
    label = `${name} is ${details} relative to ${sync.remote}`;
  }
  target.textContent = text;
  target.className = `branch-sync branch-sync-${status}`;
  target.title = `${label} (based on locally known origin refs)`;
  target.setAttribute("aria-label", label);
  return label;
}

function renderRepoBadges() {
  const base = state.settings?.compareBranch || "base";
  const current = state.repo?.currentBranch || "current";
  const repo = state.repos.find((item) => item.path === state.settings?.repoPath);
  const repoName = repo?.label || basename(state.repo?.root || state.settings?.repoPath || "repository");
  els.repoValue.textContent = repoName;
  els.repoRow.title = state.repo?.root || state.settings?.repoPath || "Choose repository";
  els.currentBranchValue.textContent = current;
  els.diffBranchValue.textContent = base;
  const currentSyncLabel = renderBranchSync(els.currentBranchSync, current);
  const diffSyncLabel = renderBranchSync(els.diffBranchSync, base);
  els.currentBranchRow.title = `Current branch: ${current}. ${currentSyncLabel}.`;
  els.diffBranchRow.title = `Diff branch: ${base}. ${diffSyncLabel}.`;
  const restoreSource = comparisonEndpointLabel(state.settings.comparisonFrom || "diff-head", base);
  els.getFromBranchButton.textContent = `Get From ${restoreSource}`;
  els.getFromBranchButton.title = `Restore selected files from ${restoreSource} into the working tree`;
  els.copyPathButton.disabled = !state.selectedPath;
}

function comparisonEndpointLabel(endpoint, diffBranch) {
  if (endpoint === "diff-head") return diffBranch;
  if (endpoint === "current-head" || endpoint === "current") return "CURRENT HEAD";
  if (endpoint === "merge-base") return "common ancestor";
  return String(endpoint).slice(0, 8);
}

async function refreshAll(options = {}) {
  try {
    const previousRoot = state.repo?.root;
    const repo = options.repo || await repositoryService.current();
    if (previousRoot && previousRoot !== repo.root) invalidateDiffCache();
    actions.hydrate(repo);
    if (options.navigationState) {
      actions.setSelection({
        path: options.navigationState.selectedPath,
        paths: options.navigationState.selectedFilePaths
      });
      actions.patchNavigation({
        currentChangeIndex: options.navigationState.currentChangeIndex,
        diffScrollTop: options.navigationState.diffScrollTop
      });
      actions.setContextBlocks(options.navigationState.expandedContextBlocks);
      actions.setForceLoadedPaths(options.navigationState.forceLoadedPaths);
      options.selectOptions = {
        ...(options.selectOptions || {}),
        keepSelection: true,
        preserveChange: true,
        preserveContext: true,
        changeIndex: options.navigationState.currentChangeIndex,
        preserveScrollTop: options.navigationState.diffScrollTop,
        history: false
      };
    }
    applySettings();
    renderRepoBadges();
    syncAutoRefresh();
    const repoChoicesPromise = options.skipWorktrees
      ? Promise.resolve()
      : refreshWorktrees().then(renderRepoBadges);
    const commitGraphPromise = state.commitGraphOpen ? refreshCommitGraph({ quiet: options.quiet }) : Promise.resolve();
    await Promise.all([repoChoicesPromise, refreshDiff(options), commitGraphPromise]);
    loadVisibleBranchSync();
  } catch (error) {
    showError(error);
  }
}

async function refreshCommitGraph(options = {}) {
  if (!state.commitGraphOpen) return;
  if (!options.quiet) {
    actions.setCommitGraph(null);
    renderCommitGraph();
  }
  try {
    const graph = await diffService.graph(state.settings.compareBranch);
    actions.setCommitGraph(graph);
    renderCommitGraph();
    startCommitComparisonPrefetch(graph);
  } catch (error) {
    actions.setCommitGraph(null);
    renderCommitGraph();
    showToast(error.message);
  }
}

async function openCommitGraph() {
  if (state.commitGraphOpen) {
    minimizeCommitGraph();
    return;
  }
  setCommitGraphVisibility(true);
  renderCommitGraph();
  await refreshCommitGraph();
  syncUrlState("replace");
}

function minimizeCommitGraph() {
  setCommitGraphVisibility(false);
  syncUrlState("replace");
}

function setCommitGraphVisibility(open) {
  actions.setCommitGraphOpen(open);
  els.commitGraphPanel.classList.toggle("minimized", !open);
  els.commitGraphResizer.classList.toggle("hidden", !open);
  els.minimizeCommitGraphButton.textContent = open ? "—" : "⌃";
  els.minimizeCommitGraphButton.title = open ? "Minimize commit graph" : "Restore commit graph";
  els.minimizeCommitGraphButton.setAttribute("aria-label", open ? "Minimize commit graph" : "Restore commit graph");
  if (!open) {
    closeCommitGraphSearch();
    actions.setCommitGraph(null);
  }
}

function selectCommits(selection) {
  actions.setCommitSelection(selection.hashes, selection.anchor);
  renderCommitGraph();
  cancelStaleDiffWork();
  commitSelectionRevision += 1;
  commitSelectionRunner.schedule({ selection, revision: commitSelectionRevision });
}

async function applyCommitSelection({ selection, revision }) {
  try {
    const comparison = selection.hashes.length
      ? [selection.from, selection.to]
      : ["diff-head", "current"];
    await selectComparison(comparison[0], comparison[1], "push", {
      preserveCommitSelection: true,
      fromCommitSelection: true,
      commitSelectionRevision: revision
    });
  } catch (error) {
    if (revision === commitSelectionRevision) showError(error);
  }
}

async function selectComparison(from, to, history = "push", options = {}) {
  if (!options.fromCommitSelection) {
    commitSelectionRevision += 1;
    commitSelectionRunner.cancel();
    cancelStaleDiffWork();
  }
  const comparisonFrom = from || state.settings.comparisonFrom || "diff-head";
  const comparisonTo = to || state.settings.comparisonTo || "current";
  if (!options.preserveCommitSelection) actions.setCommitSelection([], null);
  if (comparisonFrom === state.settings.comparisonFrom && comparisonTo === state.settings.comparisonTo) {
    renderCommitGraph();
    return;
  }
  actions.patchSettings({ comparisonFrom, comparisonTo });
  renderCommitGraph();
  await Promise.all([
    patchSettings({ comparisonFrom, comparisonTo }),
    refreshDiff()
  ]);
  if (
    options.commitSelectionRevision !== undefined
    && options.commitSelectionRevision !== commitSelectionRevision
  ) return;
  renderCommitGraph();
  syncUrlState(history);
}

function showCommitGraphSearch() {
  actions.setCommitGraphSearch(true, state.commitGraphSearchQuery);
  els.commitGraphSearch.classList.remove("hidden");
  requestAnimationFrame(() => {
    els.commitGraphSearchInput.focus();
    els.commitGraphSearchInput.select();
  });
}

function closeCommitGraphSearch() {
  actions.setCommitGraphSearch(false, "");
  els.commitGraphSearch.classList.add("hidden");
  els.commitGraphSearchInput.value = "";
  if (state.commitGraph) renderCommitGraph();
}

async function refreshWorktrees() {
  try {
    const payload = await repositoryService.list();
    actions.setRepos(payload.repos);
    renderRepoMenu();
  } catch {
    actions.setRepos([]);
  }
}

async function refreshDiff(options = {}) {
  const generation = ++comparisonGeneration;
  try {
    const diff = await diffService.list(
      state.settings.compareBranch,
      state.settings.comparisonFrom,
      state.settings.comparisonTo,
      { refresh: options.refreshComparison }
    );
    if (generation !== comparisonGeneration) return;
    const nextFilesSignature = fileListSignature(diff.files);
    const filesChanged = nextFilesSignature !== state.filesSignature;
    if (filesChanged && options.refreshChangedFiles) {
      diffPrefetchGeneration += 1;
      diffService.clearFileCache();
    }
    actions.setFiles(diff.files, nextFilesSignature);
    renderGlobalDiffCount();
    if (state.settings.fileView === "tree" && (options.expandAllFiles || !Array.isArray(state.settings.expandedPaths))) {
      const expandedPaths = allFolderPaths();
      actions.patchSettings({ expandedPaths });
      if (options.expandAllFiles) patchSettings({ expandedPaths }).catch(showError);
    }
    if (filesChanged || !options.quiet) renderFiles();
    const selected = state.files.find((file) => file.path === state.selectedPath);
    const selectionPromise = selected
      ? selectFile(selected, {
        history: false,
        ...(options.selectOptions || {}),
        skipFileListRender: !filesChanged && options.quiet
      })
      : null;
    startDiffPrefetch(selected?.path);
    if (selected) {
      await selectionPromise;
    } else {
      actions.setSelection({ paths: [] });
      clearDiff(renderRepoBadges);
      if (state.settings.selectedPath) {
        actions.patchSettings({ selectedPath: null });
        patchSettings({ selectedPath: null }).catch(showError);
      }
    }
  } catch (error) {
    if (generation === comparisonGeneration) showError(error);
  }
}

function startDiffPrefetch(selectedPath) {
  const generation = ++diffPrefetchGeneration;
  const files = orderedFiles();
  const selectedIndex = Math.max(0, files.findIndex((file) => file.path === selectedPath));
  const fileIndexes = new Map(files.map((file, index) => [file.path, index]));
  const queue = files
    .filter((file) => file.path !== selectedPath)
    .sort((first, second) => (
      Math.abs(fileIndexes.get(first.path) - selectedIndex)
      - Math.abs(fileIndexes.get(second.path) - selectedIndex)
    ));
  const comparison = {
    target: state.settings.compareBranch,
    from: state.settings.comparisonFrom,
    to: state.settings.comparisonTo
  };

  async function worker() {
    while (generation === diffPrefetchGeneration && queue.length) {
      const file = queue.shift();
      try {
        await diffService.file({
          ...comparison,
          path: file.path,
          oldPath: file.oldPath
        });
      } catch {
        // Foreground navigation reports errors if the user selects this file.
      }
    }
  }

  Promise.all(Array.from({ length: Math.min(diffPrefetchConcurrency, queue.length) }, worker)).catch(() => {});
}

function startCommitComparisonPrefetch(graph) {
  const generation = ++commitComparisonPrefetchGeneration;
  const queue = commitParentComparisons(graph.commits);
  const target = state.settings.compareBranch;
  setCommitCacheWarming(queue.length > 0);

  async function worker() {
    while (generation === commitComparisonPrefetchGeneration && queue.length) {
      const comparison = queue.shift();
      try {
        await diffService.list(target, comparison.from, comparison.to);
      } catch {
        // Foreground selection reports errors if the user opens this comparison.
      }
    }
  }

  Promise.all(
    Array.from({ length: Math.min(commitComparisonPrefetchConcurrency, queue.length) }, worker)
  ).catch(() => {}).finally(() => {
    if (generation === commitComparisonPrefetchGeneration) setCommitCacheWarming(false);
  });
}

function setCommitCacheWarming(warming) {
  els.refreshButton.classList.toggle("cache-warming", warming);
  els.refreshButton.setAttribute("aria-busy", String(warming));
  const label = warming ? "Prewarming commit cache…" : "Refresh diff";
  els.refreshButton.title = label;
  els.refreshButton.setAttribute("aria-label", label);
}

function invalidateDiffCache() {
  cancelStaleDiffWork();
  commitComparisonPrefetchGeneration += 1;
  setCommitCacheWarming(false);
  diffService.clearCache();
}

function cancelStaleDiffWork() {
  comparisonGeneration += 1;
  fileSelectionGeneration += 1;
  diffPrefetchGeneration += 1;
}

async function selectFile(file, options = {}) {
  const selectionGeneration = ++fileSelectionGeneration;
  const previousPath = state.selectedPath;
  actions.setSelection({ path: file.path, ...(options.keepSelection ? {} : { paths: [file.path] }) });
  const expandedChanged = revealFileInTree(file.path);
  const selectedChanged = state.settings.selectedPath !== file.path;
  if (selectedChanged) actions.patchSettings({ selectedPath: file.path });
  if (selectedChanged || expandedChanged) {
    patchSettings({
      selectedPath: file.path,
      expandedPaths: state.settings.expandedPaths
    }).catch(showError);
  }
  if (!options.preserveChange) actions.setCurrentChange(-1);
  if (!options.quiet && !options.preserveContext) actions.setContextBlocks({});
  if (options.history !== false) {
    actions.patchNavigation({ diffScrollTop: 0 });
    syncUrlState(options.history || "push");
  }
  if (!options.skipFileListRender) {
    renderFiles();
    focusSelectedFile();
  }
  els.diffTitle.textContent = basename(file.path);
  els.diffSubtitle.textContent = file.path;
  const displayStatus = visualStatus(file.status, displaySidesAreReversed(state.settings));
  els.diffStatusIcon.textContent = statusGlyph(displayStatus);
  els.diffStatusIcon.className = `diff-status-icon status-pill-${displayStatus}`;
  els.diffStatusIcon.title = statusLabel(displayStatus);
  if (!state.diffRows.length) renderDiffCount(0, file);
  renderRepoBadges();
  if (!options.quiet && !state.diffRows.length) {
    els.diffPanel.className = "diff-panel";
    els.diffPanel.textContent = "Loading...";
    els.diffHorizontalScrollbars.classList.add("hidden");
  }
  try {
    const diff = await diffService.file({
      target: state.settings.compareBranch,
      from: state.settings.comparisonFrom,
      to: state.settings.comparisonTo,
      path: file.path,
      oldPath: file.oldPath,
      force: options.forceFull || state.forceLoadedPaths[file.path],
      refresh: options.refreshFile
    });
    if (selectionGeneration !== fileSelectionGeneration || state.selectedPath !== file.path) return;
    if (diff.binary) {
      actions.setDiffSignature("");
      renderDiffNotice({
        title: "Binary file",
        message: "Binary files are not displayed in the diff viewer.",
        file
      });
      return;
    }
    if (diff.tooLarge) {
      actions.setDiffSignature("");
      renderDiffNotice({
        title: "Large file",
        message: `${diff.lineCount.toLocaleString()} lines exceeds the ${diff.lineLimit.toLocaleString()} line preview limit.`,
        actionLabel: "Load full file",
        onAction: () => {
          actions.forceLoadPath(file.path);
          scheduleUrlStateReplace();
          selectFile(file, { ...options, forceFull: true, history: "replace" });
        },
        file
      });
      return;
    }
    const nextDiffSignature = diffRowsSignature(diff.rows);
    if (options.quiet && previousPath === file.path && nextDiffSignature === state.diffSignature) {
      updateOverviewViewport();
      return;
    }
    actions.setDiffSignature(nextDiffSignature);
    renderDiff(diff.rows, file);
    if ((Number.isInteger(options.changeIndex) && options.changeIndex >= 0) || Number.isFinite(options.preserveScrollTop)) {
      await new Promise((resolve) => {
        requestAnimationFrame(() => {
          if (selectionGeneration !== fileSelectionGeneration || state.selectedPath !== file.path) {
            resolve();
            return;
          }
          if (Number.isInteger(options.changeIndex) && options.changeIndex >= 0) {
            setCurrentChange(options.changeIndex, {
              scroll: !Number.isFinite(options.preserveScrollTop),
              notify: false
            });
          }
          if (Number.isFinite(options.preserveScrollTop)) {
            els.diffPanel.scrollTop = Math.max(0, Math.min(options.preserveScrollTop, els.diffPanel.scrollHeight - els.diffPanel.clientHeight));
            updateOverviewViewport();
          }
          resolve();
        });
      });
    } else {
      requestAnimationFrame(() => {
        if (selectionGeneration !== fileSelectionGeneration || state.selectedPath !== file.path) return;
        if (!setCurrentChange(0)) {
          els.diffPanel.scrollTop = 0;
          updateOverviewViewport();
        }
      });
    }
  } catch (error) {
    if (selectionGeneration === fileSelectionGeneration && state.selectedPath === file.path) showError(error);
  }
}

function toggleFileSelection(file) {
  const selected = new Set(state.selectedFilePaths);
  if (selected.has(file.path)) selected.delete(file.path);
  else selected.add(file.path);
  if (!selected.size) selected.add(file.path);
  actions.setSelection({ paths: [...selected] });
  if (!state.selectedPath || !selected.has(state.selectedPath)) {
    selectFile(file, { keepSelection: true });
  } else {
    renderFiles();
    syncUrlState("replace");
  }
}

function rangeSelectFile(file) {
  const files = orderedFiles();
  const start = Math.max(0, files.findIndex((item) => item.path === state.selectedPath));
  const end = Math.max(0, files.findIndex((item) => item.path === file.path));
  const [from, to] = start <= end ? [start, end] : [end, start];
  actions.setSelection({ paths: files.slice(from, to + 1).map((item) => item.path) });
  selectFile(file, { keepSelection: true });
}

function openFileContextMenu(file, event) {
  event.preventDefault();
  event.stopPropagation();
  if (!state.selectedFilePaths.includes(file.path)) {
    actions.setSelection({ paths: [file.path] });
    selectFile(file, { keepSelection: true });
  } else {
    renderFiles();
  }
  els.fileContextMenu.classList.remove("hidden");
  positionFileContextMenu(event.clientX, event.clientY);
}

function closeFileContextMenu() {
  els.fileContextMenu.classList.add("hidden");
}

function closeIgnoreOptionsMenu() {
  els.ignoreOptionsMenu.classList.add("hidden");
}

function closeCopyPathMenu() {
  els.copyPathMenu.classList.add("hidden");
}

function positionMenuUnderButton(menu, button, width) {
  const rect = button.getBoundingClientRect();
  menu.style.left = `${Math.max(8, Math.min(window.innerWidth - width - 8, rect.left))}px`;
  menu.style.top = `${rect.bottom + 6}px`;
}

function positionIgnoreOptionsMenu() {
  positionMenuUnderButton(els.ignoreOptionsMenu, els.ignoreOptionsButton, 246);
}

function positionCopyPathMenu() {
  positionMenuUnderButton(els.copyPathMenu, els.copyPathButton, 260);
}

function openSettingsDialog() {
  els.settingsDialog.classList.remove("hidden");
  els.closeSettingsButton.focus({ preventScroll: true });
}

function closeSettingsDialog() {
  els.settingsDialog.classList.add("hidden");
}

function positionFileContextMenu(clientX, clientY) {
  els.fileContextMenu.style.left = "0";
  els.fileContextMenu.style.top = "0";
  const rect = els.fileContextMenu.getBoundingClientRect();
  const left = Math.min(clientX, window.innerWidth - rect.width - 8);
  const top = Math.min(clientY, window.innerHeight - rect.height - 8);
  els.fileContextMenu.style.left = `${Math.max(8, left)}px`;
  els.fileContextMenu.style.top = `${Math.max(8, top)}px`;
}

function fileFromRowEvent(event) {
  const row = event.target.closest(".file-row[data-path]");
  if (!row || !els.fileList.contains(row)) return null;
  return state.files.find((file) => file.path === row.dataset.path) || null;
}

function openFileContextMenuFromRow(event) {
  const file = fileFromRowEvent(event);
  if (!file) return;
  openFileContextMenu(file, event);
}

async function getSelectedFilesFromBranch() {
  const paths = selectors.selectedPaths();
  if (!paths.length) return;
  closeFileContextMenu();
  await diffService.restoreFiles(paths, state.settings.comparisonFrom);
  invalidateDiffCache();
  await refreshAll();
}

async function clearChangeBlock(changeIndex) {
  const file = state.files.find((item) => item.path === state.selectedPath);
  const block = state.diffChangeBlocks[changeIndex];
  if (!file || !block) return;
  const scrollTop = els.diffPanel.scrollTop;
  await diffService.restoreHunk({
    path: file.path,
    oldPath: file.oldPath,
    source: state.settings.comparisonFrom,
    rows: state.diffRows.slice(block.firstRowIndex, block.lastRowIndex + 1)
  });
  invalidateDiffCache();
  await refreshDiff({ selectOptions: { preserveScrollTop: scrollTop, quiet: true } });
}

function renderDiffCount(changeCount, file) {
  els.diffCount.replaceChildren();
  const changes = document.createElement("span");
  changes.className = "count-total";
  changes.textContent = `${changeCount} ${changeCount === 1 ? "change" : "changes"}`;
  els.diffCount.append(changes);
  if (file) appendChangeCounts(els.diffCount, file, { swapped: displaySidesAreReversed(state.settings) });
}

function renderGlobalDiffCount() {
  const totals = state.files.reduce((result, file) => ({
    added: result.added + (Number.isFinite(file.added) ? file.added : 0),
    deleted: result.deleted + (Number.isFinite(file.deleted) ? file.deleted : 0)
  }), { added: 0, deleted: 0 });
  const count = document.createElement("span");
  count.className = "count-total";
  count.textContent = `${state.files.length} ${state.files.length === 1 ? "file" : "files"}`;
  els.diffTotal.replaceChildren(count);
  appendChangeCounts(els.diffTotal, totals, { swapped: displaySidesAreReversed(state.settings) });
  els.diffTotal.title = `${state.files.length} changed ${state.files.length === 1 ? "file" : "files"} in the entire diff`;
}

async function moveToFileDifference(fileIndex, changeIndex) {
  const files = orderedFiles();
  if (!files.length) return;
  const normalizedIndex = ((fileIndex % files.length) + files.length) % files.length;
  await selectFile(files[normalizedIndex], { changeIndex });
  if (state.diffChangeBlocks.length && state.currentChangeIndex < 0) {
    setCurrentChange(changeIndex < 0 ? state.diffChangeBlocks.length - 1 : 0);
  }
}

async function navigateDifference(direction) {
  const files = orderedFiles();
  if (!files.length) return;
  if (!state.selectedPath) {
    await moveToFileDifference(direction > 0 ? 0 : files.length - 1, direction > 0 ? 0 : -1);
    return;
  }

  const fileIndex = files.findIndex((file) => file.path === state.selectedPath);
  if (!state.diffChangeBlocks.length) {
    await moveToFileDifference(fileIndex + direction, direction > 0 ? 0 : -1);
    return;
  }

  const nextChangeIndex = state.currentChangeIndex + direction;
  if (nextChangeIndex >= 0 && nextChangeIndex < state.diffChangeBlocks.length) {
    setCurrentChange(nextChangeIndex);
    return;
  }

  await moveToFileDifference(fileIndex + direction, direction > 0 ? 0 : -1);
}

function renderRepoMenu() {
  els.repoList.replaceChildren();
  state.repos.forEach((repo) => {
    const row = document.createElement("button");
    row.className = `menu-item ${repo.path === state.settings.repoPath ? "active" : ""}`;
    row.disabled = !repo.available;
    row.title = repo.available ? repo.path : `${repo.path} is not a Git repository`;
    row.addEventListener("click", () => switchRepo(repo.path));
    const branch = document.createElement("span");
    branch.className = "menu-branch";
    branch.textContent = repo.label || basename(repo.path);
    const path = document.createElement("span");
    path.className = "menu-path";
    path.textContent = repo.available ? repo.path : `${repo.path} (unavailable)`;
    row.append(branch, path);
    els.repoList.append(row);
  });
}

async function switchRepo(repoPath) {
  els.repoMenu.classList.add("hidden");
  actions.setSelection({ path: null, paths: [] });
  invalidateDiffCache();
  await patchSettings({ repoPath, selectedPath: null, expandedPaths: null });
  await refreshAll();
  syncUrlState("push");
}

async function diffAgainst(branch) {
  invalidateDiffCache();
  await patchSettings({ compareBranch: branch });
  closePalette();
  await refreshAll({ expandAllFiles: true });
  syncUrlState("push");
}

async function checkoutBranch(branch) {
  closePalette();
  try {
    invalidateDiffCache();
    const repo = await repositoryService.checkout(branch);
    await refreshAll({ repo, expandAllFiles: true });
    syncUrlState("push");
  } catch (error) {
    showError(error);
  }
}

document.addEventListener("keydown", async (event) => {
  const target = event.target;
  const textEntry = target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement;
  if (event.key === "Escape" && state.commitGraphSearchOpen) {
    event.preventDefault();
    closeCommitGraphSearch();
    return;
  }
  if ((event.metaKey || event.ctrlKey) && event.key === ",") {
    event.preventDefault();
    openSettingsDialog();
    return;
  }
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "f" && state.commitGraphOpen) {
    event.preventDefault();
    showCommitGraphSearch();
    return;
  }
  if ((event.metaKey || event.ctrlKey) && event.key === "." && !textEntry && state.selectedPath) {
    event.preventDefault();
    try {
      await copySelectedPath(event.shiftKey);
    } catch (error) {
      showError(error);
    }
    return;
  }
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
    event.preventDefault();
    openPalette();
  }
  if (!els.palette.classList.contains("hidden")) {
    const entries = paletteEntries();
    const selected = entries[state.selectedBranchIndex];
    if (event.key === "Escape") closePalette();
    if (event.key === "ArrowDown") {
      event.preventDefault();
      actions.patchPalette({ selectedBranchIndex: Math.min(state.selectedBranchIndex + 1, entries.length - 1) });
      renderPalette();
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      actions.patchPalette({ selectedBranchIndex: Math.max(state.selectedBranchIndex - 1, 0) });
      renderPalette();
    }
    if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
      if (selected?.type === "branch") {
        event.preventDefault();
        actions.patchPalette({ selectedPaletteAction: state.selectedPaletteAction === "diff" ? "checkout" : "diff" });
        renderPalette();
      }
    }
    if (event.key === "Enter" && selected) {
      event.preventDefault();
      await runPaletteEntryAction(selected);
    }
    return;
  }

  if (!els.repoMenu.classList.contains("hidden") || textEntry || event.metaKey || event.ctrlKey || event.altKey) {
    return;
  }

  if (event.key === "ArrowDown") {
    event.preventDefault();
    await navigateDifference(1);
  } else if (event.key === "ArrowUp") {
    event.preventDefault();
    await navigateDifference(-1);
  } else if (event.key === "ArrowRight") {
    event.preventDefault();
    await selectAdjacentVisibleFile(1);
  } else if (event.key === "ArrowLeft") {
    event.preventDefault();
    await selectAdjacentVisibleFile(-1);
  } else if (event.key === "Escape") {
    closeFileContextMenu();
    closeIgnoreOptionsMenu();
    closeCopyPathMenu();
    closeSettingsDialog();
  }
});

els.paletteInput.addEventListener("input", () => {
  actions.patchPalette({ paletteQuery: els.paletteInput.value, selectedBranchIndex: 0 });
  renderPalette();
});

els.palette.addEventListener("click", (event) => {
  if (event.target === els.palette) closePalette();
});

els.repoRow.addEventListener("click", () => els.repoMenu.classList.remove("hidden"));
els.currentBranchRow.addEventListener("click", () => openPalette("current"));
els.diffBranchRow.addEventListener("click", () => openPalette("diff"));

els.repoMenu.addEventListener("click", (event) => {
  if (event.target === els.repoMenu) els.repoMenu.classList.add("hidden");
});

els.refreshButton.addEventListener("click", refreshQuietly);
els.settingsButton.addEventListener("click", openSettingsDialog);
els.expandAllButton.addEventListener("click", expandAllFolders);
els.collapseAllButton.addEventListener("click", collapseAllFolders);
els.localChangesButton.addEventListener("click", toggleLocalChanges);
els.swapSidesButton.addEventListener("click", toggleSwapSides);
els.previousFileButton.addEventListener("click", () => selectAdjacentVisibleFile(-1));
els.nextFileButton.addEventListener("click", () => selectAdjacentVisibleFile(1));
els.previousDiffButton.addEventListener("click", () => navigateDifference(-1));
els.nextDiffButton.addEventListener("click", () => navigateDifference(1));
els.copyPathButton.addEventListener("click", (event) => {
  event.stopPropagation();
  if (!state.selectedPath) return;
  const wasHidden = els.copyPathMenu.classList.contains("hidden");
  closeFileContextMenu();
  closeIgnoreOptionsMenu();
  els.copyPathMenu.classList.toggle("hidden", !wasHidden);
  if (wasHidden) positionCopyPathMenu();
});
els.copyRelativePathButton.addEventListener("click", async () => {
  await copySelectedPath(false);
  closeCopyPathMenu();
});
els.copyAbsolutePathButton.addEventListener("click", async () => {
  await copySelectedPath(true);
  closeCopyPathMenu();
});
els.autoHideButton.addEventListener("click", toggleAutoHide);
els.ignoreOptionsButton.addEventListener("click", (event) => {
  event.stopPropagation();
  const wasHidden = els.ignoreOptionsMenu.classList.contains("hidden");
  closeFileContextMenu();
  closeCopyPathMenu();
  els.ignoreOptionsMenu.classList.toggle("hidden", !wasHidden);
  if (wasHidden) positionIgnoreOptionsMenu();
});
els.minimizeCommitGraphButton.addEventListener("click", openCommitGraph);
els.commitGraphSearchInput.addEventListener("input", () => {
  actions.setCommitGraphSearch(true, els.commitGraphSearchInput.value);
  renderCommitGraph();
});
els.closeCommitGraphSearchButton.addEventListener("click", closeCommitGraphSearch);
els.defaultRangeButton.addEventListener("click", () => selectComparison("diff-head", "current"));
els.branchHeadsRangeButton.addEventListener("click", () => selectComparison("diff-head", "current-head"));
els.currentChangesRangeButton.addEventListener("click", () => selectComparison("merge-base", "current-head"));
els.diffChangesRangeButton.addEventListener("click", () => selectComparison("merge-base", "diff-head"));
els.workingChangesRangeButton.addEventListener("click", () => selectComparison("current-head", "working"));
els.diffPanel.addEventListener("scroll", () => {
  updateOverviewViewport();
  actions.patchNavigation({ diffScrollTop: els.diffPanel.scrollTop });
  scheduleUrlStateReplace();
});
els.diffOverview.addEventListener("pointerdown", (event) => {
  if (event.target.classList.contains("overview-marker")) return;
  event.preventDefault();
  scrollDiffPanelToOverviewPoint(event.clientY);
  els.diffOverview.setPointerCapture(event.pointerId);
});
els.diffOverview.addEventListener("pointermove", (event) => {
  if (!els.diffOverview.hasPointerCapture(event.pointerId)) return;
  scrollDiffPanelToOverviewPoint(event.clientY);
});
els.diffOverview.addEventListener("pointerup", (event) => {
  if (els.diffOverview.hasPointerCapture(event.pointerId)) {
    els.diffOverview.releasePointerCapture(event.pointerId);
  }
});
els.getFromBranchButton.addEventListener("click", getSelectedFilesFromBranch);
els.fileContextMenu.addEventListener("contextmenu", (event) => event.preventDefault());
els.fileList.addEventListener("contextmenu", openFileContextMenuFromRow, true);
els.fileList.addEventListener("pointerdown", (event) => {
  if (event.button === 2) openFileContextMenuFromRow(event);
}, true);
document.addEventListener("click", (event) => {
  if (!els.fileContextMenu.classList.contains("hidden") && !els.fileContextMenu.contains(event.target)) {
    closeFileContextMenu();
  }
  if (
    !els.ignoreOptionsMenu.classList.contains("hidden") &&
    !els.ignoreOptionsMenu.contains(event.target) &&
    !els.ignoreOptionsButton.contains(event.target)
  ) {
    closeIgnoreOptionsMenu();
  }
  if (
    !els.copyPathMenu.classList.contains("hidden") &&
    !els.copyPathMenu.contains(event.target) &&
    !els.copyPathButton.contains(event.target)
  ) {
    closeCopyPathMenu();
  }
});
els.settingsDialog.addEventListener("click", (event) => {
  if (event.target === els.settingsDialog) closeSettingsDialog();
});
els.closeSettingsButton.addEventListener("click", closeSettingsDialog);
els.showGitMetaSetting.addEventListener("change", async () => {
  actions.patchSettings({ showGitMeta: els.showGitMetaSetting.checked });
  if (state.selectedPath) renderDiff(state.diffRows, state.files.find((file) => file.path === state.selectedPath));
  await patchSettings({ showGitMeta: state.settings.showGitMeta });
  syncUrlState("replace");
});
els.autoRefreshSetting.addEventListener("change", async () => {
  await setAutoRefresh(els.autoRefreshSetting.checked);
});
els.autoRefreshSecondsSetting.addEventListener("change", async () => {
  const autoRefreshSeconds = normalizeRefreshSeconds(els.autoRefreshSecondsSetting.value);
  actions.patchSettings({ autoRefreshSeconds });
  applySettings();
  syncAutoRefresh();
  await patchSettings({ autoRefreshSeconds });
  syncUrlState("replace");
});
els.themeSetting.addEventListener("change", async () => {
  actions.patchSettings({ theme: els.themeSetting.value });
  applySettings();
  await patchSettings({ theme: state.settings.theme });
});
[
  [els.ignoreWhitespaceSetting, "ignoreWhitespace"],
  [els.ignoreLineEndingsSetting, "ignoreLineEndings"],
  [els.ignoreBlankLinesSetting, "ignoreBlankLines"]
].forEach(([input, key]) => {
  input.addEventListener("change", async () => {
    actions.patchSettings({ [key]: input.checked });
    applySettings();
    await patchSettings({ [key]: input.checked });
    invalidateDiffCache();
    await refreshAll();
    syncUrlState("replace");
  });
});

document.querySelectorAll("input[name=fileView]").forEach((input) => {
  input.addEventListener("change", async () => {
    if (input.checked) {
      const expandedPaths = input.value === "tree" ? allFolderPaths() : state.settings.expandedPaths;
      actions.patchSettings({ fileView: input.value, expandedPaths });
      applySettings();
      renderFiles();
      await patchSettings({
        fileView: input.value,
        expandedPaths
      });
      syncUrlState("replace");
    }
  });
});

let startX = 0;
let startWidth = 0;
els.resizer.addEventListener("pointerdown", (event) => {
  startX = event.clientX;
  startWidth = state.settings.sidebarWidth;
  document.body.classList.add("resizing");
  els.resizer.setPointerCapture(event.pointerId);
});

els.resizer.addEventListener("pointermove", (event) => {
  if (!document.body.classList.contains("resizing")) return;
  const width = Math.max(260, Math.min(680, startWidth + event.clientX - startX));
  actions.patchSettings({ sidebarWidth: width });
  applySettings();
  resizeDiffViewer();
});

els.resizer.addEventListener("pointerup", async (event) => {
  if (!document.body.classList.contains("resizing")) return;
  document.body.classList.remove("resizing");
  els.resizer.releasePointerCapture(event.pointerId);
  await patchSettings({ sidebarWidth: state.settings.sidebarWidth });
});

let commitGraphResizeStartY = 0;
let commitGraphResizeStartHeight = 0;
els.commitGraphResizer.addEventListener("pointerdown", (event) => {
  commitGraphResizeStartY = event.clientY;
  commitGraphResizeStartHeight = els.commitGraphPanel.getBoundingClientRect().height;
  document.body.classList.add("resizing-commit-graph");
  els.commitGraphResizer.setPointerCapture(event.pointerId);
});

els.commitGraphResizer.addEventListener("pointermove", (event) => {
  if (!document.body.classList.contains("resizing-commit-graph")) return;
  const headerHeight = els.sidebar.querySelector(".sidebar-header").getBoundingClientRect().height;
  const maximumHeight = Math.max(150, els.sidebar.clientHeight - headerHeight - 102);
  const height = Math.max(150, Math.min(maximumHeight, commitGraphResizeStartHeight + commitGraphResizeStartY - event.clientY));
  actions.patchSettings({ commitGraphHeight: Math.round(height) });
  applySettings();
});

els.commitGraphResizer.addEventListener("pointerup", async (event) => {
  if (!document.body.classList.contains("resizing-commit-graph")) return;
  document.body.classList.remove("resizing-commit-graph");
  els.commitGraphResizer.releasePointerCapture(event.pointerId);
  await patchSettings({ commitGraphHeight: state.settings.commitGraphHeight });
});

let commitGraphCornerResizeStartX = 0;
let commitGraphCornerResizeStartY = 0;
let commitGraphCornerResizeStartWidth = 0;
let commitGraphCornerResizeStartHeight = 0;
els.commitGraphCornerResizer.addEventListener("pointerdown", (event) => {
  event.stopPropagation();
  commitGraphCornerResizeStartX = event.clientX;
  commitGraphCornerResizeStartY = event.clientY;
  commitGraphCornerResizeStartWidth = state.settings.sidebarWidth;
  commitGraphCornerResizeStartHeight = els.commitGraphPanel.getBoundingClientRect().height;
  document.body.classList.add("resizing-commit-graph-corner");
  els.commitGraphCornerResizer.setPointerCapture(event.pointerId);
});

els.commitGraphCornerResizer.addEventListener("pointermove", (event) => {
  if (!document.body.classList.contains("resizing-commit-graph-corner")) return;
  const sidebarHeaderHeight = els.sidebar.querySelector(".sidebar-header").getBoundingClientRect().height;
  const maximumHeight = Math.max(150, els.sidebar.clientHeight - sidebarHeaderHeight - 102);
  const sidebarWidth = Math.max(260, Math.min(680, commitGraphCornerResizeStartWidth + event.clientX - commitGraphCornerResizeStartX));
  const commitGraphHeight = Math.max(
    150,
    Math.min(maximumHeight, commitGraphCornerResizeStartHeight + commitGraphCornerResizeStartY - event.clientY)
  );
  actions.patchSettings({
    sidebarWidth: Math.round(sidebarWidth),
    commitGraphHeight: Math.round(commitGraphHeight)
  });
  applySettings();
  resizeDiffViewer();
});

els.commitGraphCornerResizer.addEventListener("pointerup", async (event) => {
  if (!document.body.classList.contains("resizing-commit-graph-corner")) return;
  document.body.classList.remove("resizing-commit-graph-corner");
  els.commitGraphCornerResizer.releasePointerCapture(event.pointerId);
  await patchSettings({
    sidebarWidth: state.settings.sidebarWidth,
    commitGraphHeight: state.settings.commitGraphHeight
  });
});

mountToolbarIcons();
initializeApplication();
