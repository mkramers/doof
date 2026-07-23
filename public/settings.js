import { els } from "./dom.js";
import { settingsService } from "./services.js";
import { actions, state } from "./state.js";
import { normalizeRefreshSeconds } from "./refresh-interval.js";

export async function patchSettings(patch) {
  const settings = await settingsService.patch(patch);
  actions.patchSettings(settings);
  applySettings();
}

export function applySettings() {
  document.documentElement.dataset.theme = state.settings.theme || "darcula";
  document.documentElement.style.setProperty("--sidebar-width", `${state.settings.sidebarWidth}px`);
  document.documentElement.style.setProperty("--commit-graph-height", `${state.settings.commitGraphHeight || 300}px`);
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
  els.themeSetting.value = state.settings.theme || "darcula";
  els.autoRefreshSetting.checked = Boolean(state.settings.autoRefresh);
  els.autoRefreshSecondsSetting.value = String(normalizeRefreshSeconds(state.settings.autoRefreshSeconds));
  els.autoRefreshSecondsSetting.disabled = !state.settings.autoRefresh;
  els.showGitMetaSetting.checked = Boolean(state.settings.showGitMeta);
  const autoHide = Boolean(state.settings.autoHideUnchanged);
  els.autoHideButton.classList.toggle("active", autoHide);
  const ignoreCount = [
    state.settings.ignoreWhitespace,
    state.settings.ignoreLineEndings,
    state.settings.ignoreBlankLines
  ].filter(Boolean).length;
  els.ignoreOptionsButton.classList.toggle("active", ignoreCount > 0);
  els.ignoreOptionsButton.textContent = ignoreCount ? `Ignore ${ignoreCount}` : "Ignore";
  els.ignoreWhitespaceSetting.checked = Boolean(state.settings.ignoreWhitespace);
  els.ignoreLineEndingsSetting.checked = Boolean(state.settings.ignoreLineEndings);
  els.ignoreBlankLinesSetting.checked = Boolean(state.settings.ignoreBlankLines);
}
