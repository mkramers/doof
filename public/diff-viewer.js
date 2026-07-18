import { els } from "./dom.js";
import { state } from "./state.js";

export function scrollDiffPanelTo(element) {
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

export function positionDiffOverview() {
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

export function updateOverviewViewport() {
  if (els.diffOverview.classList.contains("hidden")) return;
  const scrollable = Math.max(1, els.diffPanel.scrollHeight);
  const topPct = els.diffPanel.scrollTop / scrollable;
  const heightPct = Math.min(1, els.diffPanel.clientHeight / scrollable);
  els.diffViewport.style.top = `${topPct * 100}%`;
  els.diffViewport.style.height = `${Math.max(12, heightPct * els.diffOverview.clientHeight)}px`;
}

export function scrollDiffPanelToOverviewPoint(clientY) {
  const rect = els.diffOverview.getBoundingClientRect();
  const ratio = Math.max(0, Math.min(1, (clientY - rect.top) / Math.max(1, rect.height)));
  els.diffPanel.scrollTop = ratio * Math.max(0, els.diffPanel.scrollHeight - els.diffPanel.clientHeight);
}

export function renderDiffOverview() {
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

export function renderDiff(rows) {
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
    const rowType = row.type;
    const changeIndex = ["add", "delete", "modify"].includes(row.type) ? state.diffChangeIndexes.length : -1;
    if (changeIndex >= 0) state.diffChangeIndexes.push(rowIndex);
    const cells = [
      cell("line-no left-no", row.leftNumber, rowType),
      codeCell("cell left", markedText(row.leftText, row.rightText, "left", rowType), rowType),
      cell("line-no right-no", row.rightNumber, rowType),
      codeCell("cell right", markedText(row.rightText, row.leftText, "right", rowType), rowType)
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

export function clearDiff(renderRepoBadges) {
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

export function setCurrentChange(changeIndex) {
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

export function showError(error) {
  els.diffPanel.className = "diff-panel";
  els.diffPanel.innerHTML = `<pre class="error"></pre>`;
  els.diffPanel.querySelector(".error").textContent = error.message;
  els.diffOverview.classList.add("hidden");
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
