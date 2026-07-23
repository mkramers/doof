import { els } from "./dom.js";
import { actions, state } from "./state.js";

let callbacks = {
  checkoutBranch: async () => {},
  diffAgainst: async () => {},
  loadBranchSync: async () => {},
  commands: {}
};

export function configurePalette(nextCallbacks) {
  callbacks = { ...callbacks, ...nextCallbacks };
}

export function openPalette(mode = "diff") {
  actions.patchPalette({
    paletteMode: mode,
    selectedPaletteAction: mode === "current" ? "checkout" : "diff",
    paletteQuery: "",
    selectedBranchIndex: 0
  });
  els.palette.classList.remove("hidden");
  els.paletteInput.value = "";
  renderPalette();
  callbacks.loadBranchSync();
  requestAnimationFrame(() => els.paletteInput.focus());
}

export function closePalette() {
  els.palette.classList.add("hidden");
}

export function renderPalette() {
  const entries = paletteEntries();
  actions.patchPalette({ selectedBranchIndex: Math.min(state.selectedBranchIndex, Math.max(entries.length - 1, 0)) });
  els.paletteMeta.textContent = state.paletteMode === "current"
    ? "Type a command or branch. Checkout is selected first for branches."
    : "Type a command or branch. Diff is selected first for branches.";
  els.paletteCurrent.replaceChildren();
  const currentIcon = document.createElement("span");
  currentIcon.className = "palette-current-icon";
  currentIcon.textContent = "●";
  const currentLabel = document.createElement("span");
  currentLabel.className = "palette-current-label";
  currentLabel.textContent = "Current branch";
  const currentName = document.createElement("strong");
  currentName.textContent = state.repo?.currentBranch || "unknown";
  const currentBranch = state.repo?.branchDetails?.find((branch) => branch.isCurrent);
  els.paletteCurrent.append(currentIcon, currentLabel, currentName, branchSyncBadge(currentBranch));
  els.paletteList.replaceChildren();
  entries.forEach((item, index) => {
    const row = document.createElement("button");
    const selectedRow = index === state.selectedBranchIndex;
    row.disabled = item.disabled;
    row.className = `palette-item ${item.type === "branch" ? "branch-palette-item" : "command-palette-item"} ${selectedRow && !item.disabled ? "active" : ""} ${item.disabled ? "disabled-palette-item" : ""} ${item.isCurrent ? "current-palette-item" : ""}`;
    row.addEventListener("click", () => {
      if (item.disabled) return;
      actions.patchPalette({ selectedBranchIndex: index });
      renderPalette();
    });
    row.addEventListener("dblclick", () => {
      if (!item.disabled) runPaletteEntryAction(item);
    });
    const icon = document.createElement("span");
    icon.className = item.type === "branch" ? "branch-palette-icon" : "command-palette-icon";
    icon.textContent = item.icon;
    const name = document.createElement("span");
    name.textContent = item.label;
    const meta = document.createElement("span");
    meta.className = "branch-palette-meta";
    if (item.type === "command") {
      meta.textContent = item.meta || "";
    } else if (item.isCurrent) {
      meta.replaceChildren(branchSyncBadge(item), "current branch");
    } else if (selectedRow) {
      meta.replaceChildren(
        branchSyncBadge(item),
        actionChip("Diff", state.selectedPaletteAction === "diff", () => runPaletteBranchAction(item.name, "diff")),
        actionChip("Checkout", state.selectedPaletteAction === "checkout", () => runPaletteBranchAction(item.name, "checkout"))
      );
    } else {
      meta.replaceChildren(branchSyncBadge(item), "diff / checkout");
    }
    row.append(icon, name, meta);
    els.paletteList.append(row);
  });
}

function branchSyncBadge(branch) {
  const sync = branch?.originSync;
  const badge = document.createElement("span");
  badge.className = `branch-sync palette-branch-sync branch-sync-${sync?.status || "loading"}`;
  if (!sync) {
    badge.textContent = "…";
    badge.title = "Checking origin status";
    badge.setAttribute("aria-label", "Checking origin status");
    return badge;
  }
  if (sync.status === "synced") {
    badge.textContent = "✓";
    badge.title = `In sync with ${sync.remote}`;
  } else if (sync.status === "missing") {
    badge.textContent = "∅";
    badge.title = `No ${sync.remote} branch`;
  } else {
    const parts = [];
    if (sync.ahead) parts.push(`+${sync.ahead}`);
    if (sync.behind) parts.push(`−${sync.behind}`);
    badge.textContent = parts.join(" ");
    badge.title = `${sync.ahead} ahead, ${sync.behind} behind ${sync.remote}`;
  }
  badge.setAttribute("aria-label", badge.title);
  return badge;
}

export function paletteEntries() {
  return [
    ...paletteBranches(),
    ...paletteCommands()
  ];
}

export function paletteBranches() {
  const details = state.repo.branchDetails || state.repo.branches.map((name) => ({ name, updatedAt: "", isCurrent: name === state.repo.currentBranch }));
  return details
    .filter((branch) => !branch.isCurrent)
    .map((branch) => ({
      ...branch,
      type: "branch",
      label: branch.name,
      icon: branch.isCurrent ? "●" : "○",
      disabled: false,
      score: fuzzyScore(branch.name, state.paletteQuery)
    }))
    .filter((item) => item.score > 0)
    .sort((a, b) => {
      if (a.isCurrent !== b.isCurrent) return a.isCurrent ? 1 : -1;
      return b.score - a.score || String(b.updatedAt).localeCompare(String(a.updatedAt)) || a.name.localeCompare(b.name);
    })
    .slice(0, 12);
}

function paletteCommands() {
  return commandDefinitions()
    .map((command, index) => ({
      ...command,
      type: "command",
      icon: "⌘",
      score: fuzzyScore(`${command.label} ${command.keywords || ""} ${command.meta || ""}`, state.paletteQuery),
      order: index
    }))
    .filter((command) => command.score > 0 && !command.hidden)
    .sort((a, b) => b.score - a.score || a.order - b.order)
    .slice(0, 14);
}

function commandDefinitions() {
  const settings = state.settings || {};
  return [
    { id: "refresh", label: "Refresh diff", meta: "Toolbar", keywords: "reload update", run: callbacks.commands.refresh },
    { id: "openSettings", label: "Open settings", meta: "Cmd+,", keywords: "preferences config", run: callbacks.commands.openSettings },
    { id: "openRepoMenu", label: "Choose repository", meta: "Repo", keywords: "switch repo worktree", run: callbacks.commands.openRepoMenu },
    { id: "chooseCurrentBranch", label: "Choose current branch", meta: "CURRENT", keywords: "checkout branch", run: callbacks.commands.chooseCurrentBranch },
    { id: "chooseDiffBranch", label: "Choose diff branch", meta: "DIFF", keywords: "compare branch", run: callbacks.commands.chooseDiffBranch },
    { id: "toggleCommitGraph", label: state.commitGraphOpen ? "Minimize commit graph" : "Show commit graph", meta: "History", keywords: "commits revisions range topology", run: callbacks.commands.toggleCommitGraph },
    {
      id: "toggleCommitGraphMaximized",
      label: state.commitGraphMaximized ? "Restore commit graph split" : "Open floating commit graph",
      meta: "Cmd+Shift+G",
      keywords: "history commits enlarge fullscreen sidebar",
      run: callbacks.commands.toggleCommitGraphMaximized
    },
    { id: "toggleLocalChanges", label: settings.includeLocalChanges === false ? "Include local changes" : "Exclude local changes", meta: "Local", keywords: "working tree toggle", run: callbacks.commands.toggleLocalChanges },
    { id: "toggleAutoRefresh", label: settings.autoRefresh ? "Disable auto-refresh" : "Enable auto-refresh", meta: `${settings.autoRefreshSeconds || 4}s`, keywords: "automatic reload interval frequency", run: callbacks.commands.toggleAutoRefresh },
    { id: "toggleSwapSides", label: settings.swapDiffSides ? "Unswap diff direction" : "Swap diff direction", meta: "Toolbar", keywords: "invert left right", run: callbacks.commands.toggleSwapSides },
    { id: "expandAllFolders", label: "Expand all folders", meta: "File tree", keywords: "tree open", run: callbacks.commands.expandAllFolders },
    { id: "collapseAllFolders", label: "Collapse all folders", meta: "File tree", keywords: "tree close", run: callbacks.commands.collapseAllFolders },
    { id: "treeView", label: "Show tree view", meta: "File list", keywords: "folders nested", run: callbacks.commands.treeView },
    { id: "flatView", label: "Show flat list", meta: "File list", keywords: "files compact", run: callbacks.commands.flatView },
    { id: "previousDifference", label: "Previous difference", meta: "↑", keywords: "diff change navigation", run: callbacks.commands.previousDifference },
    { id: "nextDifference", label: "Next difference", meta: "↓", keywords: "diff change navigation", run: callbacks.commands.nextDifference },
    { id: "previousFile", label: "Previous file", meta: "←", keywords: "file navigation", run: callbacks.commands.previousFile },
    { id: "nextFile", label: "Next file", meta: "→", keywords: "file navigation", run: callbacks.commands.nextFile },
    { id: "copyRelativePath", label: "Copy relative file path", meta: "Cmd+.", keywords: "clipboard selected path", hidden: !state.selectedPath, run: callbacks.commands.copyRelativePath },
    { id: "copyAbsolutePath", label: "Copy absolute file path", meta: "Shift+Cmd+.", keywords: "clipboard selected path full", hidden: !state.selectedPath, run: callbacks.commands.copyAbsolutePath },
    { id: "toggleAutoHide", label: settings.autoHideUnchanged ? "Disable auto-hide unchanged lines" : "Enable auto-hide unchanged lines", meta: "Diff", keywords: "context collapse", run: callbacks.commands.toggleAutoHide },
    { id: "ignoreWhitespace", label: settings.ignoreWhitespace ? "Stop ignoring whitespace" : "Ignore whitespace / formatting", meta: "Diff", keywords: "spaces format", run: callbacks.commands.ignoreWhitespace },
    { id: "ignoreLineEndings", label: settings.ignoreLineEndings ? "Stop ignoring line endings" : "Ignore line endings", meta: "Diff", keywords: "crlf lf", run: callbacks.commands.ignoreLineEndings },
    { id: "ignoreBlankLines", label: settings.ignoreBlankLines ? "Stop ignoring blank lines" : "Ignore blank lines", meta: "Diff", keywords: "empty lines", run: callbacks.commands.ignoreBlankLines }
  ];
}

export async function runPaletteBranchAction(branch, action = state.selectedPaletteAction) {
  if (action === "checkout") {
    await callbacks.checkoutBranch(branch);
  } else {
    await callbacks.diffAgainst(branch);
  }
}

export async function runPaletteEntryAction(entry) {
  if (!entry || entry.disabled) return;
  if (entry.type === "command") {
    closePalette();
    await entry.run?.();
  } else {
    await runPaletteBranchAction(entry.name);
  }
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
