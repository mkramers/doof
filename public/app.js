const state = {
  settings: null,
  repo: null,
  worktrees: [],
  files: [],
  visibleFiles: [],
  selectedPath: null,
  diffRows: [],
  diffChangeIndexes: [],
  currentChangeIndex: -1,
  showGitMeta: false,
  selectedBranchIndex: 0,
  selectedPaletteAction: "diff",
  paletteMode: "diff",
  paletteQuery: ""
};

const els = {
  app: document.querySelector("#app"),
  sidebar: document.querySelector("#sidebar"),
  currentBranchRow: document.querySelector("#currentBranchRow"),
  diffBranchRow: document.querySelector("#diffBranchRow"),
  currentBranchValue: document.querySelector("#currentBranchValue"),
  diffBranchValue: document.querySelector("#diffBranchValue"),
  repoMenu: document.querySelector("#repoMenu"),
  repoList: document.querySelector("#repoList"),
  fileList: document.querySelector("#fileList"),
  expandAllButton: document.querySelector("#expandAllButton"),
  collapseAllButton: document.querySelector("#collapseAllButton"),
  refreshButton: document.querySelector("#refreshButton"),
  commandButton: document.querySelector("#commandButton"),
  diffTitle: document.querySelector("#diffTitle"),
  diffSubtitle: document.querySelector("#diffSubtitle"),
  diffStatus: document.querySelector("#diffStatus"),
  diffCount: document.querySelector("#diffCount"),
  gitMetaButton: document.querySelector("#gitMetaButton"),
  diffPanel: document.querySelector("#diffPanel"),
  diffOverview: document.querySelector("#diffOverview"),
  diffViewport: document.querySelector("#diffViewport"),
  resizer: document.querySelector("#resizer"),
  palette: document.querySelector("#palette"),
  paletteInput: document.querySelector("#paletteInput"),
  paletteMeta: document.querySelector("#paletteMeta"),
  paletteList: document.querySelector("#paletteList")
};

async function api(path, options = {}) {
  const response = await fetch(path, {
    ...options,
    headers: {
      "content-type": "application/json",
      ...(options.headers || {})
    }
  });
  const payload = await response.json();
  if (!response.ok) throw new Error(payload.error || "Request failed");
  return payload;
}

async function patchSettings(patch) {
  state.settings = await api("/api/settings", {
    method: "PATCH",
    body: JSON.stringify(patch)
  });
  applySettings();
}

function applySettings() {
  document.documentElement.style.setProperty("--sidebar-width", `${state.settings.sidebarWidth}px`);
  document.querySelectorAll("input[name=fileView]").forEach((input) => {
    input.checked = input.value === state.settings.fileView;
  });
  const treeMode = state.settings.fileView === "tree";
  els.expandAllButton.disabled = !treeMode;
  els.collapseAllButton.disabled = !treeMode;
}

function basename(path) {
  return path.split("/").filter(Boolean).at(-1) || path;
}

function dirname(path) {
  const parts = path.split("/");
  parts.pop();
  return parts.join("/");
}

function renderRepoBadges() {
  const base = state.settings?.compareBranch || "base";
  const current = state.repo?.currentBranch || "current";
  els.currentBranchValue.textContent = current;
  els.diffBranchValue.textContent = base;
  els.currentBranchRow.title = `Current branch: ${current}`;
  els.diffBranchRow.title = `Diff branch: ${base}`;
}

async function refreshAll() {
  try {
    const repo = await api("/api/repo");
    state.repo = repo;
    state.settings = {
      expandedPaths: [],
      ...repo.settings
    };
    state.selectedPath = state.settings.selectedPath || null;
    applySettings();
    renderRepoBadges();
    await refreshWorktrees();
    await refreshDiff();
  } catch (error) {
    showError(error);
  }
}

async function refreshWorktrees() {
  try {
    const payload = await api("/api/worktrees");
    state.worktrees = payload.worktrees;
    renderRepoMenu();
  } catch {
    state.worktrees = [];
  }
}

async function refreshDiff() {
  try {
    const diff = await api(`/api/diff?target=${encodeURIComponent(state.settings.compareBranch)}`);
    state.files = diff.files;
    renderFiles();
    const selected = state.files.find((file) => file.path === state.selectedPath);
    if (selected) {
      await selectFile(selected);
    } else {
      clearDiff();
      if (state.settings.selectedPath) {
        state.settings.selectedPath = null;
        patchSettings({ selectedPath: null }).catch(showError);
      }
    }
  } catch (error) {
    showError(error);
  }
}

function statusLabel(status) {
  return {
    A: "Added",
    D: "Deleted",
    M: "Modified",
    R: "Moved",
    C: "Copied"
  }[status] || status;
}

function statusIcon(status) {
  return {
    A: "+",
    D: "-",
    M: "M",
    R: "R",
    C: "C"
  }[status] || status;
}

function fileKind(path) {
  const ext = path.split(".").at(-1)?.toLowerCase();
  if (["py", "pyw"].includes(ext)) return "python";
  if (["yml", "yaml"].includes(ext)) return "yaml";
  if (["ts", "tsx", "js", "jsx"].includes(ext)) return "code";
  if (["md", "markdown"].includes(ext)) return "markdown";
  if (["json"].includes(ext)) return "json";
  return "generic";
}

function fileKindLabel(path) {
  const kind = fileKind(path);
  return {
    python: "Py",
    yaml: "Y",
    code: "TS",
    markdown: "Md",
    json: "{}",
    generic: "F"
  }[kind];
}

function buildTree(files) {
  const root = { name: "", path: "", folders: new Map(), files: [], count: 0 };
  for (const file of files) {
    let node = root;
    const parts = file.path.split("/");
    parts.slice(0, -1).forEach((part, index) => {
      const path = parts.slice(0, index + 1).join("/");
      if (!node.folders.has(part)) {
        node.folders.set(part, { name: part, path, folders: new Map(), files: [], count: 0 });
      }
      node = node.folders.get(part);
    });
    node.files.push(file);
  }
  countTree(root);
  return root;
}

function countTree(node) {
  let count = node.files.length;
  for (const child of node.folders.values()) count += countTree(child);
  node.count = count;
  return count;
}

function isExpanded(path) {
  return state.settings.expandedPaths.includes(path);
}

async function setExpanded(path, expanded) {
  const paths = new Set(state.settings.expandedPaths);
  if (expanded) paths.add(path);
  else paths.delete(path);
  await patchSettings({ expandedPaths: [...paths].sort() });
  renderFiles();
}

function allFolderPaths() {
  const tree = buildTree(state.files);
  const paths = [];
  function walk(node) {
    for (const child of node.folders.values()) {
      paths.push(child.path);
      walk(child);
    }
  }
  walk(tree);
  return paths.sort();
}

function parentFolderPaths(path) {
  const parts = path.split("/");
  const paths = [];
  for (let index = 1; index < parts.length; index += 1) {
    paths.push(parts.slice(0, index).join("/"));
  }
  return paths;
}

function revealFileInTree(path) {
  if (state.settings.fileView !== "tree") return false;
  const expanded = new Set(state.settings.expandedPaths);
  let changed = false;
  for (const parentPath of parentFolderPaths(path)) {
    if (!expanded.has(parentPath)) {
      expanded.add(parentPath);
      changed = true;
    }
  }
  if (!changed) return false;
  state.settings.expandedPaths = [...expanded].sort();
  return true;
}

function scrollDiffPanelTo(element) {
  const panel = els.diffPanel;
  const panelRect = panel.getBoundingClientRect();
  const elementRect = element.getBoundingClientRect();
  const currentTop = panel.scrollTop;
  const delta = elementRect.top - panelRect.top;
  panel.scrollTo({
    top: Math.max(0, currentTop + delta - panel.clientHeight / 2 + elementRect.height / 2),
    behavior: "auto"
  });
}

function positionDiffOverview() {
  if (!state.selectedPath || !state.diffChangeIndexes.length) {
    els.diffOverview.classList.add("hidden");
    return;
  }
  const rect = els.diffPanel.getBoundingClientRect();
  els.diffOverview.classList.remove("hidden");
  els.diffOverview.style.top = `${rect.top + 8}px`;
  els.diffOverview.style.height = `${Math.max(48, rect.height - 16)}px`;
  els.diffOverview.style.right = `${Math.max(10, window.innerWidth - rect.right + 12)}px`;
  updateOverviewViewport();
}

function updateOverviewViewport() {
  if (els.diffOverview.classList.contains("hidden")) return;
  const scrollable = Math.max(1, els.diffPanel.scrollHeight);
  const topPct = els.diffPanel.scrollTop / scrollable;
  const heightPct = Math.min(1, els.diffPanel.clientHeight / scrollable);
  els.diffViewport.style.top = `${topPct * 100}%`;
  els.diffViewport.style.height = `${Math.max(12, heightPct * els.diffOverview.clientHeight)}px`;
}

function scrollDiffPanelToOverviewPoint(clientY) {
  const rect = els.diffOverview.getBoundingClientRect();
  const ratio = Math.max(0, Math.min(1, (clientY - rect.top) / Math.max(1, rect.height)));
  els.diffPanel.scrollTop = ratio * Math.max(0, els.diffPanel.scrollHeight - els.diffPanel.clientHeight);
}

function renderDiffOverview() {
  els.diffOverview.querySelectorAll(".overview-marker").forEach((marker) => marker.remove());
  if (!state.selectedPath || !state.diffChangeIndexes.length) {
    positionDiffOverview();
    return;
  }
  const grid = els.diffPanel.querySelector(".diff-grid");
  const totalHeight = Math.max(1, grid?.scrollHeight || els.diffPanel.scrollHeight);
  const markers = new Map();
  els.diffPanel.querySelectorAll(".diff-change.left, .diff-change.right").forEach((cell) => {
    const changeIndex = cell.dataset.changeIndex;
    if (markers.has(changeIndex)) return;
    const marker = document.createElement("button");
    marker.className = `overview-marker overview-${cell.dataset.changeType}`;
    marker.type = "button";
    marker.style.top = `${Math.max(0, Math.min(99, (cell.offsetTop / totalHeight) * 100))}%`;
    marker.title = `Jump to change ${Number(changeIndex) + 1}`;
    marker.addEventListener("click", () => setCurrentChange(Number(changeIndex)));
    markers.set(changeIndex, marker);
  });
  els.diffOverview.append(...markers.values());
  positionDiffOverview();
}

async function expandAllFolders() {
  if (state.settings.fileView !== "tree") return;
  state.settings.expandedPaths = allFolderPaths();
  renderFiles();
  await patchSettings({ expandedPaths: state.settings.expandedPaths });
}

async function collapseAllFolders() {
  if (state.settings.fileView !== "tree") return;
  state.settings.expandedPaths = [];
  renderFiles();
  await patchSettings({ expandedPaths: [] });
}

function renderFiles() {
  state.visibleFiles = [];
  els.fileList.replaceChildren();
  if (!state.files.length) {
    const empty = document.createElement("div");
    empty.className = "empty-state";
    empty.textContent = "No changed files";
    els.fileList.append(empty);
    return;
  }

  const summary = document.createElement("div");
  summary.className = "folder-row root-row";
  summary.style.paddingLeft = "8px";
  const twisty = document.createElement("span");
  twisty.className = "twisty";
  twisty.textContent = "⌄";
  const icon = document.createElement("span");
  icon.className = "folder-icon";
  const name = document.createElement("span");
  name.className = "folder-name";
  name.textContent = `${state.files.length} files`;
  const count = document.createElement("span");
  count.className = "folder-count";
  summary.append(twisty, icon, name, count);
  els.fileList.append(summary);

  if (state.settings.fileView === "flat") {
    const files = state.files
      .slice()
      .sort((a, b) => basename(a.path).localeCompare(basename(b.path)) || a.path.localeCompare(b.path));
    state.visibleFiles = files;
    files.forEach((file) => els.fileList.append(fileRow(file, basename(file.path), dirname(file.path), 0)));
    return;
  }

  const tree = buildTree(state.files);
  renderTreeNode(tree, 0);
}

function renderTreeNode(node, depth) {
  [...node.folders.values()]
    .sort((a, b) => a.name.localeCompare(b.name))
    .forEach((folder) => {
      els.fileList.append(folderRow(folder, depth));
      if (isExpanded(folder.path)) renderTreeNode(folder, depth + 1);
    });

  node.files
    .slice()
    .sort((a, b) => basename(a.path).localeCompare(basename(b.path)))
    .forEach((file) => els.fileList.append(fileRow(file, basename(file.path), file.oldPath ? `renamed from ${file.oldPath}` : "", depth)));
}

function folderRow(folder, depth) {
  const button = document.createElement("button");
  button.className = "folder-row";
  button.style.paddingLeft = `${18 + depth * 26}px`;
  button.addEventListener("click", () => setExpanded(folder.path, !isExpanded(folder.path)));

  const twisty = document.createElement("span");
  twisty.className = "twisty";
  twisty.textContent = isExpanded(folder.path) ? "⌄" : "›";
  const icon = document.createElement("span");
  icon.className = "folder-icon";
  const name = document.createElement("span");
  name.className = "folder-name";
  name.textContent = folder.name;
  const count = document.createElement("span");
  count.className = "folder-count";
  count.textContent = `${folder.count} files`;

  button.append(twisty, icon, name, count);
  return button;
}

function fileRow(file, label, detail, depth) {
  if (!state.visibleFiles.includes(file)) state.visibleFiles.push(file);
  const button = document.createElement("button");
  button.className = `file-row file-kind-${fileKind(file.path)} ${file.path === state.selectedPath ? "selected" : ""}`;
  button.dataset.path = file.path;
  button.tabIndex = 0;
  button.style.paddingLeft = `${48 + depth * 26}px`;
  button.title = file.oldPath ? `${file.oldPath} -> ${file.path}` : file.path;
  button.addEventListener("click", () => selectFile(file));

  const status = document.createElement("span");
  status.className = `status file-icon status-${file.status}`;
  status.title = `${statusLabel(file.status)} ${fileKind(file.path)} file`;
  status.textContent = fileKindLabel(file.path);
  const name = document.createElement("span");
  name.className = "file-name";
  name.textContent = label;
  const path = document.createElement("span");
  path.className = "file-path";
  path.textContent = detail;
  const stats = document.createElement("span");
  stats.className = "file-stats";
  stats.textContent = `${file.added ?? "-"} + / ${file.deleted ?? "-"} -`;

  button.append(status, name, path, stats);
  return button;
}

function focusSelectedFile() {
  const row = els.fileList.querySelector(`.file-row[data-path="${CSS.escape(state.selectedPath || "")}"]`);
  if (!row) return;
  row.focus({ preventScroll: true });
  row.scrollIntoView({ block: "nearest" });
}

async function selectFile(file, options = {}) {
  state.selectedPath = file.path;
  state.showGitMeta = false;
  const expandedChanged = revealFileInTree(file.path);
  const selectedChanged = state.settings.selectedPath !== file.path;
  if (selectedChanged) state.settings.selectedPath = file.path;
  if (selectedChanged || expandedChanged) {
    patchSettings({
      selectedPath: file.path,
      expandedPaths: state.settings.expandedPaths
    }).catch(showError);
  }
  state.currentChangeIndex = -1;
  renderFiles();
  focusSelectedFile();
  els.diffTitle.textContent = basename(file.path);
  els.diffSubtitle.textContent = file.path;
  els.diffStatus.textContent = statusLabel(file.status);
  els.diffStatus.className = `diff-pill status-pill status-pill-${file.status}`;
  renderRepoBadges();
  els.gitMetaButton.disabled = false;
  els.diffPanel.className = "diff-panel";
  els.diffPanel.textContent = "Loading...";
  const query = new URLSearchParams({ target: state.settings.compareBranch, path: file.path });
  if (file.oldPath) query.set("oldPath", file.oldPath);
  try {
    const diff = await api(`/api/file-diff?${query}`);
    renderDiff(diff.rows);
    if (Number.isInteger(options.changeIndex)) {
      setCurrentChange(options.changeIndex);
    }
  } catch (error) {
    showError(error);
  }
}

function escapeHtml(text) {
  return String(text ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function commonPrefixLength(left, right) {
  let index = 0;
  while (index < left.length && index < right.length && left[index] === right[index]) index += 1;
  return index;
}

function commonSuffixLength(left, right, prefixLength) {
  let index = 0;
  while (
    index + prefixLength < left.length &&
    index + prefixLength < right.length &&
    left[left.length - index - 1] === right[right.length - index - 1]
  ) {
    index += 1;
  }
  return index;
}

function markedText(text, otherText, side, type) {
  if (type !== "modify" || !text || !otherText) return escapeHtml(text);
  const prefix = commonPrefixLength(text, otherText);
  const suffix = commonSuffixLength(text, otherText, prefix);
  const changedEnd = text.length - suffix;
  if (prefix >= changedEnd) return escapeHtml(text);
  return [
    escapeHtml(text.slice(0, prefix)),
    `<span class="word-change ${side}">${escapeHtml(text.slice(prefix, changedEnd))}</span>`,
    escapeHtml(text.slice(changedEnd))
  ].join("");
}

function renderDiff(rows) {
  state.diffRows = rows;
  state.diffChangeIndexes = [];
  els.diffPanel.replaceChildren();
  els.diffCount.textContent = `${rows.filter((row) => ["add", "delete", "modify"].includes(row.type)).length} changes`;
  els.gitMetaButton.textContent = state.showGitMeta ? "Hide Git info" : "Git info";
  els.gitMetaButton.classList.toggle("active", state.showGitMeta);

  const grid = document.createElement("div");
  grid.className = "diff-grid";
  rows.forEach((row, rowIndex) => {
    if (row.type === "meta" || row.type === "hunk") {
      if (!state.showGitMeta) return;
      const meta = document.createElement("div");
      meta.className = row.type === "hunk" ? "cell hunk-row" : "cell meta-row";
      meta.textContent = row.text;
      grid.append(meta);
      return;
    }
    const klass = row.type;
    const changeIndex = ["add", "delete", "modify"].includes(row.type) ? state.diffChangeIndexes.length : -1;
    if (changeIndex >= 0) state.diffChangeIndexes.push(rowIndex);
    const cells = [
      cell("line-no left-no", row.leftNumber, klass),
      codeCell("cell left", markedText(row.leftText, row.rightText, "left", klass), klass),
      cell("line-no right-no", row.rightNumber, klass),
      codeCell("cell right", markedText(row.rightText, row.leftText, "right", klass), klass)
    ];
    if (changeIndex >= 0) {
      cells.forEach((item) => {
        item.classList.add("diff-change");
        item.dataset.changeIndex = String(changeIndex);
        item.dataset.changeType = row.type;
      });
    }
    grid.append(...cells);
  });
  els.diffPanel.append(grid);
  requestAnimationFrame(renderDiffOverview);
}

function cell(className, text, rowType) {
  const div = document.createElement("div");
  div.className = `${className} ${rowType}`;
  div.textContent = text;
  return div;
}

function codeCell(className, html, rowType) {
  const div = document.createElement("div");
  div.className = `${className} ${rowType}`;
  div.innerHTML = html || "";
  return div;
}

function clearDiff() {
  state.selectedPath = null;
  state.diffRows = [];
  state.diffChangeIndexes = [];
  state.currentChangeIndex = -1;
  els.diffTitle.textContent = "Select a file";
  els.diffSubtitle.textContent = "Choose a changed file from the left panel.";
  els.diffStatus.textContent = "No file";
  els.diffStatus.className = "diff-pill muted";
  renderRepoBadges();
  els.diffCount.textContent = "0 changes";
  els.gitMetaButton.textContent = "Git info";
  els.gitMetaButton.classList.remove("active");
  els.gitMetaButton.disabled = true;
  els.diffPanel.className = "diff-panel empty";
  els.diffPanel.innerHTML = `<div class="empty-state">No file selected</div>`;
  els.diffOverview.classList.add("hidden");
}

function orderedFiles() {
  return state.files.slice().sort((a, b) => a.path.localeCompare(b.path));
}

async function selectAdjacentVisibleFile(direction) {
  const files = state.visibleFiles.length ? state.visibleFiles : orderedFiles();
  if (!files.length) return;
  const currentIndex = Math.max(0, files.findIndex((file) => file.path === state.selectedPath));
  const nextIndex = Math.max(0, Math.min(files.length - 1, currentIndex + direction));
  await selectFile(files[nextIndex]);
}

function setCurrentChange(changeIndex) {
  if (!state.diffChangeIndexes.length) return false;
  const normalizedIndex = changeIndex < 0 ? state.diffChangeIndexes.length - 1 : changeIndex;
  state.currentChangeIndex = Math.max(0, Math.min(state.diffChangeIndexes.length - 1, normalizedIndex));
  els.diffPanel.querySelectorAll(".current-change").forEach((cell) => {
    cell.classList.remove("current-change");
  });
  const cells = [...els.diffPanel.querySelectorAll(`[data-change-index="${state.currentChangeIndex}"]`)];
  cells.forEach((cell) => cell.classList.add("current-change"));
  if (cells[0]) scrollDiffPanelTo(cells[0]);
  return true;
}

async function moveToFileDifference(fileIndex, changeIndex) {
  const files = orderedFiles();
  if (!files.length) return;
  const normalizedIndex = ((fileIndex % files.length) + files.length) % files.length;
  await selectFile(files[normalizedIndex], { changeIndex });
  if (state.diffChangeIndexes.length && state.currentChangeIndex < 0) {
    setCurrentChange(changeIndex < 0 ? state.diffChangeIndexes.length - 1 : 0);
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
  if (!state.diffChangeIndexes.length) {
    await moveToFileDifference(fileIndex + direction, direction > 0 ? 0 : -1);
    return;
  }

  const nextChangeIndex = state.currentChangeIndex + direction;
  if (nextChangeIndex >= 0 && nextChangeIndex < state.diffChangeIndexes.length) {
    setCurrentChange(nextChangeIndex);
    return;
  }

  await moveToFileDifference(fileIndex + direction, direction > 0 ? 0 : -1);
}

function showError(error) {
  els.diffPanel.className = "diff-panel";
  els.diffPanel.innerHTML = `<pre class="error"></pre>`;
  els.diffPanel.querySelector(".error").textContent = error.message;
  els.diffOverview.classList.add("hidden");
}

function fuzzyScore(text, query) {
  if (!query) return 1;
  let score = 0;
  let cursor = 0;
  const lower = text.toLowerCase();
  for (const char of query.toLowerCase()) {
    const found = lower.indexOf(char, cursor);
    if (found === -1) return 0;
    score += found === cursor ? 3 : 1;
    cursor = found + 1;
  }
  return score;
}

function paletteBranches() {
  const details = state.repo.branchDetails || state.repo.branches.map((name) => ({ name, updatedAt: "", isCurrent: name === state.repo.currentBranch }));
  return details
    .map((branch) => ({ ...branch, score: fuzzyScore(branch.name, state.paletteQuery) }))
    .filter((item) => item.score > 0)
    .sort((a, b) => {
      if (a.isCurrent !== b.isCurrent) return a.isCurrent ? 1 : -1;
      return b.score - a.score || String(b.updatedAt).localeCompare(String(a.updatedAt)) || a.name.localeCompare(b.name);
    })
    .slice(0, 12);
}

function openPalette(mode = "diff") {
  state.paletteMode = mode;
  state.selectedPaletteAction = mode === "current" ? "checkout" : "diff";
  state.paletteQuery = "";
  state.selectedBranchIndex = 0;
  els.palette.classList.remove("hidden");
  els.paletteInput.value = "";
  renderPalette();
  requestAnimationFrame(() => els.paletteInput.focus());
}

function closePalette() {
  els.palette.classList.add("hidden");
}

function renderPalette() {
  const branches = paletteBranches();
  state.selectedBranchIndex = Math.min(state.selectedBranchIndex, Math.max(branches.length - 1, 0));
  if (branches[state.selectedBranchIndex]?.isCurrent) {
    const enabledIndex = branches.findIndex((branch) => !branch.isCurrent);
    state.selectedBranchIndex = Math.max(0, enabledIndex);
  }
  els.paletteMeta.textContent = state.paletteMode === "current"
    ? "Choose a branch, then Diff or Checkout. Checkout is selected first."
    : "Choose a branch, then Diff or Checkout. Diff is selected first.";
  els.paletteList.replaceChildren();
  branches.forEach((item, index) => {
    const row = document.createElement("button");
    const selectedRow = index === state.selectedBranchIndex;
    row.disabled = item.isCurrent;
    row.className = `palette-item branch-palette-item ${selectedRow && !item.isCurrent ? "active" : ""} ${item.isCurrent ? "disabled-palette-item current-palette-item" : ""}`;
    row.addEventListener("click", () => {
      if (item.isCurrent) return;
      state.selectedBranchIndex = index;
      renderPalette();
    });
    row.addEventListener("dblclick", () => {
      if (!item.isCurrent) runPaletteBranchAction(item.name);
    });
    const icon = document.createElement("span");
    icon.className = "branch-palette-icon";
    icon.textContent = item.isCurrent ? "●" : "○";
    const name = document.createElement("span");
    name.textContent = item.name;
    const meta = document.createElement("span");
    meta.className = "branch-palette-meta";
    if (item.isCurrent) {
      meta.textContent = "current branch";
    } else if (selectedRow) {
      meta.replaceChildren(
        actionChip("Diff", state.selectedPaletteAction === "diff", () => runPaletteBranchAction(item.name, "diff")),
        actionChip("Checkout", state.selectedPaletteAction === "checkout", () => runPaletteBranchAction(item.name, "checkout"))
      );
    } else {
      meta.textContent = "diff / checkout";
    }
    row.append(icon, name, meta);
    els.paletteList.append(row);
  });
}

function actionChip(label, active, onClick) {
  const button = document.createElement("span");
  button.className = `action-chip action-chip-${label.toLowerCase()} ${active ? "active" : ""}`;
  button.textContent = label;
  button.addEventListener("click", (event) => {
    event.stopPropagation();
    onClick();
  });
  return button;
}

async function runPaletteBranchAction(branch, action = state.selectedPaletteAction) {
  if (action === "checkout") {
    await checkoutBranch(branch);
  } else {
    await diffAgainst(branch);
  }
}

function renderRepoMenu() {
  els.repoList.replaceChildren();
  state.worktrees.forEach((worktree) => {
    const row = document.createElement("button");
    row.className = `menu-item ${worktree.path === state.settings.repoPath ? "active" : ""}`;
    row.addEventListener("click", () => switchRepo(worktree.path));
    const branch = document.createElement("span");
    branch.className = "menu-branch";
    branch.textContent = worktree.branch || basename(worktree.path);
    const path = document.createElement("span");
    path.className = "menu-path";
    path.textContent = worktree.path;
    row.append(branch, path);
    els.repoList.append(row);
  });
}

async function switchRepo(repoPath) {
  els.repoMenu.classList.add("hidden");
  state.selectedPath = null;
  await patchSettings({ repoPath, selectedPath: null, expandedPaths: [] });
  await refreshAll();
}

async function diffAgainst(branch) {
  await patchSettings({ compareBranch: branch });
  closePalette();
  await refreshAll();
}

async function checkoutBranch(branch) {
  closePalette();
  try {
    await api("/api/checkout", { method: "POST", body: JSON.stringify({ branch }) });
    await refreshAll();
  } catch (error) {
    showError(error);
  }
}

document.addEventListener("keydown", async (event) => {
  const target = event.target;
  const textEntry = target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement;
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
    event.preventDefault();
    openPalette();
  }
  if (!els.palette.classList.contains("hidden")) {
    const branches = paletteBranches();
    const selected = branches[state.selectedBranchIndex];
    if (event.key === "Escape") closePalette();
    if (event.key === "ArrowDown") {
      event.preventDefault();
      state.selectedBranchIndex = Math.min(state.selectedBranchIndex + 1, branches.length - 1);
      renderPalette();
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      state.selectedBranchIndex = Math.max(state.selectedBranchIndex - 1, 0);
      renderPalette();
    }
    if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
      event.preventDefault();
      state.selectedPaletteAction = state.selectedPaletteAction === "diff" ? "checkout" : "diff";
      renderPalette();
    }
    if (event.key === "Enter" && selected) {
      event.preventDefault();
      if (selected.isCurrent) return;
      await runPaletteBranchAction(selected.name);
    }
    return;
  }

  if (!els.repoMenu.classList.contains("hidden") || textEntry || event.metaKey || event.ctrlKey || event.altKey) {
    return;
  }

  if (event.key === "ArrowDown") {
    event.preventDefault();
    await selectAdjacentVisibleFile(1);
  } else if (event.key === "ArrowUp") {
    event.preventDefault();
    await selectAdjacentVisibleFile(-1);
  } else if (event.key === "F7") {
    event.preventDefault();
    await navigateDifference(event.shiftKey ? -1 : 1);
  }
});

els.paletteInput.addEventListener("input", () => {
  state.paletteQuery = els.paletteInput.value;
  state.selectedBranchIndex = 0;
  renderPalette();
});

els.palette.addEventListener("click", (event) => {
  if (event.target === els.palette) closePalette();
});

els.currentBranchRow.addEventListener("click", () => openPalette("current"));
els.diffBranchRow.addEventListener("click", () => openPalette("diff"));

els.repoMenu.addEventListener("click", (event) => {
  if (event.target === els.repoMenu) els.repoMenu.classList.add("hidden");
});

els.commandButton.addEventListener("click", () => openPalette("diff"));
els.refreshButton.addEventListener("click", refreshAll);
els.expandAllButton.addEventListener("click", expandAllFolders);
els.collapseAllButton.addEventListener("click", collapseAllFolders);
els.diffPanel.addEventListener("scroll", updateOverviewViewport);
window.addEventListener("resize", positionDiffOverview);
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
els.gitMetaButton.addEventListener("click", () => {
  if (!state.selectedPath) return;
  state.showGitMeta = !state.showGitMeta;
  renderDiff(state.diffRows);
});

document.querySelectorAll("input[name=fileView]").forEach((input) => {
  input.addEventListener("change", async () => {
    if (input.checked) {
      state.settings.fileView = input.value;
      applySettings();
      renderFiles();
      await patchSettings({ fileView: input.value });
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
  state.settings.sidebarWidth = width;
  applySettings();
});

els.resizer.addEventListener("pointerup", async (event) => {
  if (!document.body.classList.contains("resizing")) return;
  document.body.classList.remove("resizing");
  els.resizer.releasePointerCapture(event.pointerId);
  await patchSettings({ sidebarWidth: state.settings.sidebarWidth });
});

refreshAll();
