import { els } from "./dom.js";
import { createIcon } from "./icons.js";
import { basename, dirname, displaySidesAreReversed, fileKind, fileKindLabel, statusLabel, visualStatus } from "./path-utils.js";
import { actions, state } from "./state.js";

let callbacks = {
  patchSettings: async () => {},
  navigationChanged: () => {},
  selectFile: async () => {},
  toggleFileSelection: () => {},
  rangeSelectFile: () => {},
  openContextMenu: () => {},
  showError: () => {}
};

export function configureFileList(nextCallbacks) {
  callbacks = { ...callbacks, ...nextCallbacks };
}

export async function expandAllFolders() {
  if (state.settings.fileView !== "tree") return;
  actions.patchSettings({ expandedPaths: allFolderPaths() });
  renderFiles();
  await callbacks.patchSettings({ expandedPaths: state.settings.expandedPaths });
  callbacks.navigationChanged("replace");
}

export async function collapseAllFolders() {
  if (state.settings.fileView !== "tree") return;
  actions.patchSettings({ expandedPaths: [] });
  renderFiles();
  await callbacks.patchSettings({ expandedPaths: [] });
  callbacks.navigationChanged("replace");
}

export function renderFiles() {
  const visibleFiles = [];
  actions.setVisibleFiles(visibleFiles);
  els.fileList.replaceChildren();
  if (!state.files.length) {
    const empty = document.createElement("div");
    empty.className = "empty-state";
    empty.textContent = "No changed files";
    els.fileList.append(empty);
    return;
  }

  if (state.settings.fileView === "flat") {
    const files = orderedFiles();
    files.forEach((file) => els.fileList.append(fileRow(file, basename(file.path), dirname(file.path), 0, visibleFiles)));
    actions.setVisibleFiles(visibleFiles);
    return;
  }

  const tree = buildTree(state.files);
  renderTreeNode(tree, 0, visibleFiles);
  actions.setVisibleFiles(visibleFiles);
}

export function focusSelectedFile() {
  const row = els.fileList.querySelector(`.file-row[data-path="${CSS.escape(state.selectedPath || "")}"]`);
  if (!row) return;
  row.focus({ preventScroll: true });
  row.scrollIntoView({ block: "nearest" });
}

export function revealFileInTree(path) {
  if (state.settings.fileView !== "tree") return false;
  const expanded = new Set(state.settings.expandedPaths || []);
  let changed = false;
  for (const parentPath of parentFolderPaths(path)) {
    if (!expanded.has(parentPath)) {
      expanded.add(parentPath);
      changed = true;
    }
  }
  if (!changed) return false;
  actions.patchSettings({ expandedPaths: [...expanded].sort() });
  return true;
}

export function orderedFiles() {
  if (state.settings?.fileView === "flat") return state.files.slice().sort(compareFilesByPath);
  const ordered = [];
  walkTreeFiles(buildTree(state.files), ordered);
  return ordered;
}

export async function selectAdjacentVisibleFile(direction) {
  const files = state.visibleFiles.length ? state.visibleFiles : orderedFiles();
  if (!files.length) return;
  const currentIndex = Math.max(0, files.findIndex((file) => file.path === state.selectedPath));
  const nextIndex = Math.max(0, Math.min(files.length - 1, currentIndex + direction));
  await callbacks.selectFile(files[nextIndex]);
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

function renderTreeNode(node, depth, visibleFiles) {
  const children = [
    ...[...node.folders.values()].map((folder) => ({ type: "folder", name: folder.name, folder })),
    ...node.files.map((file) => ({ type: "file", name: basename(file.path), file }))
  ].sort(compareTreeChildren);

  children.forEach((child) => {
    if (child.type === "folder") {
      const { folder } = child;
      els.fileList.append(folderRow(folder, depth));
      if (isExpanded(folder.path)) renderTreeNode(folder, depth + 1, visibleFiles);
      return;
    }
    const { file } = child;
    els.fileList.append(fileRow(file, basename(file.path), file.oldPath ? `renamed from ${file.oldPath}` : "", depth, visibleFiles));
  });
}

function walkTreeFiles(node, ordered) {
  const children = [
    ...[...node.folders.values()].map((folder) => ({ type: "folder", name: folder.name, folder })),
    ...node.files.map((file) => ({ type: "file", name: basename(file.path), file }))
  ].sort(compareTreeChildren);

  children.forEach((child) => {
    if (child.type === "folder") walkTreeFiles(child.folder, ordered);
    else ordered.push(child.file);
  });
}

function compareTreeChildren(a, b) {
  return a.name.localeCompare(b.name) || a.type.localeCompare(b.type);
}

function compareFilesByPath(a, b) {
  return a.path.localeCompare(b.path);
}

function folderRow(folder, depth) {
  const button = document.createElement("button");
  button.className = "folder-row";
  button.style.paddingLeft = `${8 + depth * 26}px`;
  button.addEventListener("click", (event) => {
    if (!event.target.closest(".folder-toggle-target")) return;
    setExpanded(folder.path, !isExpanded(folder.path));
  });

  const twisty = document.createElement("span");
  twisty.className = "twisty folder-toggle-target";
  twisty.textContent = isExpanded(folder.path) ? "⌄" : "›";
  const icon = createIcon(isExpanded(folder.path) ? "folderOpen" : "folder", "folder-icon folder-toggle-target");
  const name = document.createElement("span");
  name.className = "folder-name";
  name.textContent = folder.name;
  const count = document.createElement("span");
  count.className = "folder-count";
  count.textContent = `${folder.count} files`;

  button.append(twisty, icon, name, count);
  return button;
}

function fileRow(file, label, detail, depth, visibleFiles) {
  if (!visibleFiles.includes(file)) visibleFiles.push(file);
  const button = document.createElement("button");
  button.className = `file-row file-kind-${fileKind(file.path)} ${state.selectedFilePaths.includes(file.path) ? "selected" : ""}`;
  button.dataset.path = file.path;
  button.tabIndex = 0;
  button.style.paddingLeft = `${28 + depth * 26}px`;
  button.title = file.oldPath ? `${file.oldPath} -> ${file.path}` : file.path;
  button.addEventListener("click", (event) => {
    if (event.shiftKey) callbacks.rangeSelectFile(file);
    else if (event.metaKey || event.ctrlKey) callbacks.toggleFileSelection(file);
    else callbacks.selectFile(file);
  });
  button.addEventListener("contextmenu", (event) => {
    event.preventDefault();
    event.stopPropagation();
    callbacks.openContextMenu(file, event);
  });

  const status = document.createElement("span");
  const displayStatus = visualStatus(file.status, displaySidesAreReversed(state.settings));
  status.className = `status file-icon status-${displayStatus}`;
  status.title = `${statusLabel(displayStatus)} ${fileKind(file.path)} file`;
  status.textContent = fileKindLabel(file.path);
  const name = document.createElement("span");
  name.className = "file-name";
  name.textContent = label;
  const path = document.createElement("span");
  path.className = "file-path";
  path.textContent = detail;
  const stats = document.createElement("span");
  stats.className = "file-stats";
  stats.append(changeBars(file));
  if (file.localChange) {
    const local = document.createElement("span");
    local.className = `local-change-tag ${file.localOnly ? "local-only-tag" : ""}`;
    local.textContent = file.localOnly ? "only local" : "local";
    local.title = file.localOnly ? "Only local working-tree change" : "Has local working-tree changes";
    stats.append(local);
  }

  button.append(status, name, path, stats);
  return button;
}

function changeBars(file) {
  const added = Number(file.added || 0);
  const deleted = Number(file.deleted || 0);
  const swapped = displaySidesAreReversed(state.settings);
  const displayAdded = swapped ? deleted : added;
  const displayDeleted = swapped ? added : deleted;
  const total = displayAdded + displayDeleted;
  const maxTotal = Math.max(1, ...state.files.map((item) => Number(item.added || 0) + Number(item.deleted || 0)));
  const scale = total > 0 ? Math.max(0.12, Math.min(1, total / maxTotal)) : 0;
  const addedPct = total > 0 ? (displayAdded / total) * 100 : 0;
  const deletedPct = total > 0 ? (displayDeleted / total) * 100 : 0;
  const track = document.createElement("span");
  track.className = `change-bars ${total === 0 ? "empty" : ""}`;
  track.title = `${displayAdded} added, ${displayDeleted} deleted`;
  track.setAttribute("aria-label", track.title);
  const fill = document.createElement("span");
  fill.className = "change-bars-fill";
  fill.style.width = `${scale * 100}%`;
  const add = document.createElement("span");
  add.className = "change-bar-add";
  add.style.width = `${addedPct}%`;
  const del = document.createElement("span");
  del.className = "change-bar-delete";
  del.style.width = `${deletedPct}%`;
  fill.append(add, del);
  track.append(fill);
  return track;
}

async function setExpanded(path, expanded) {
  const paths = new Set(state.settings.expandedPaths);
  if (expanded) paths.add(path);
  else paths.delete(path);
  await callbacks.patchSettings({ expandedPaths: [...paths].sort() });
  renderFiles();
  callbacks.navigationChanged("replace");
}

function isExpanded(path) {
  return (state.settings.expandedPaths || []).includes(path);
}

export function allFolderPaths() {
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
