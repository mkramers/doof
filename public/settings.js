import { api } from "./api.js";
import { els } from "./dom.js";
import { state } from "./state.js";

export async function patchSettings(patch) {
  state.settings = await api("/api/settings", {
    method: "PATCH",
    body: JSON.stringify(patch)
  });
  applySettings();
}

export function applySettings() {
  document.documentElement.style.setProperty("--sidebar-width", `${state.settings.sidebarWidth}px`);
  document.querySelectorAll("input[name=fileView]").forEach((input) => {
    input.checked = input.value === state.settings.fileView;
  });
  const treeMode = state.settings.fileView === "tree";
  els.expandAllButton.disabled = !treeMode;
  els.collapseAllButton.disabled = !treeMode;
  els.localChangesButton.classList.toggle("active", state.settings.includeLocalChanges !== false);
  els.localChangesButton.title = state.settings.includeLocalChanges === false
    ? "Local working-tree changes are excluded"
    : "Local working-tree changes are included";
  els.swapSidesButton.classList.toggle("active", Boolean(state.settings.swapDiffSides));
  const keyboardNavMode = Boolean(state.settings.keyboardNavMode);
  els.keyboardNavButton.classList.toggle("active", keyboardNavMode);
  els.keyboardNavButton.title = keyboardNavMode
    ? "Arrow-key navigation is on: up/down changes, left/right files"
    : "Arrow-key navigation is off";
  els.showGitMetaSetting.checked = Boolean(state.settings.showGitMeta);
  const autoHide = Boolean(state.settings.autoHideUnchanged);
  els.autoHideButton.classList.toggle("active", autoHide);
  els.showAllContextButton.hidden = !autoHide;
  els.showAllContextButton.disabled = !autoHide;
}
