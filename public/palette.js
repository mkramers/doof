import { els } from "./dom.js";
import { state } from "./state.js";

let callbacks = {
  checkoutBranch: async () => {},
  diffAgainst: async () => {}
};

export function configurePalette(nextCallbacks) {
  callbacks = { ...callbacks, ...nextCallbacks };
}

export function openPalette(mode = "diff") {
  state.paletteMode = mode;
  state.selectedPaletteAction = mode === "current" ? "checkout" : "diff";
  state.paletteQuery = "";
  state.selectedBranchIndex = 0;
  els.palette.classList.remove("hidden");
  els.paletteInput.value = "";
  renderPalette();
  requestAnimationFrame(() => els.paletteInput.focus());
}

export function closePalette() {
  els.palette.classList.add("hidden");
}

export function renderPalette() {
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

export function paletteBranches() {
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

export async function runPaletteBranchAction(branch, action = state.selectedPaletteAction) {
  if (action === "checkout") {
    await callbacks.checkoutBranch(branch);
  } else {
    await callbacks.diffAgainst(branch);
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
