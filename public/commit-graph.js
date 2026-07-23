import { els } from "./dom.js";
import {
  commitGraphLaneWidth,
  commitGraphRowHeight,
  commitsBetweenHeadAndBase,
  layoutCommitGraph,
  updateCommitSelection
} from "./commit-graph-layout.js";
import { state } from "./state.js";

const laneColors = ["#a78bfa", "#60a5fa", "#f472b6", "#34d399", "#fbbf24", "#fb7185"];
const currentBranchColor = laneColors[0];
const diffBranchColor = laneColors[1];
let callbacks = {
  selectComparison: async () => {},
  selectCommits: async () => {},
  showError: () => {}
};

export function configureCommitGraph(nextCallbacks) {
  callbacks = { ...callbacks, ...nextCallbacks };
}

export function renderCommitGraph() {
  const graph = state.commitGraph;
  els.currentChangesRangeButton.disabled = !graph?.mergeBase;
  els.diffChangesRangeButton.disabled = !graph?.mergeBase;
  els.workingChangesRangeButton.disabled = !graph?.workingChanges;
  els.commitGraphList.replaceChildren();
  if (!graph) {
    const loading = document.createElement("div");
    loading.className = "commit-graph-empty";
    loading.textContent = "Loading commit history…";
    els.commitGraphList.append(loading);
    return;
  }
  if (!graph.commits.length) {
    const empty = document.createElement("div");
    empty.className = "commit-graph-empty";
    empty.textContent = "No commits found for these branches.";
    els.commitGraphList.append(empty);
    return;
  }

  const layout = layoutCommitGraph(graph.commits);
  const branchCommits = {
    current: commitsBetweenHeadAndBase(graph.commits, graph.currentHead, graph.mergeBase),
    diff: commitsBetweenHeadAndBase(graph.commits, graph.diffHead, graph.mergeBase)
  };
  const workingOffset = graph.workingChanges ? commitGraphRowHeight : 0;
  const graphWidth = Math.max(52, layout.maxLanes * commitGraphLaneWidth + 20);
  const content = document.createElement("div");
  content.className = "commit-graph-content";
  content.style.setProperty("--commit-graph-width", `${graphWidth}px`);
  const svg = graphSvg(layout, graphWidth, workingOffset, graph, branchCommits);
  content.append(svg);
  if (graph.workingChanges) content.append(workingTreeRow(graph, graphWidth));
  layout.rows.forEach((row) => content.append(commitRow(row, graph, graphWidth, branchCommits)));
  els.commitGraphList.append(content);
  renderSearchState(graph);
}

function graphSvg(layout, width, topOffset, graph, branchCommits) {
  const height = topOffset + layout.rows.length * commitGraphRowHeight;
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.classList.add("commit-graph-svg");
  svg.setAttribute("width", String(width));
  svg.setAttribute("height", String(height));
  svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
  if (topOffset) {
    const currentRow = layout.rows.find((row) => row.commit.hash === graph.currentHead);
    if (currentRow) {
      const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
      const toX = laneX(currentRow.lane);
      const toY = topOffset + currentRow.rowIndex * commitGraphRowHeight + commitGraphRowHeight / 2;
      path.setAttribute("d", `M ${laneX(0)} ${commitGraphRowHeight / 2} C ${laneX(0)} 28, ${toX} ${toY - 12}, ${toX} ${toY}`);
      path.setAttribute("stroke", "#fbbf24");
      path.setAttribute("stroke-dasharray", "3 3");
      svg.append(path);
    }
  }
  layout.edges.forEach((edge) => {
    const fromX = laneX(edge.from.lane);
    const fromY = topOffset + edge.from.rowIndex * commitGraphRowHeight + commitGraphRowHeight / 2;
    const toX = laneX(edge.to.lane);
    const toY = topOffset + edge.to.rowIndex * commitGraphRowHeight + commitGraphRowHeight / 2;
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("d", `M ${fromX} ${fromY} C ${fromX} ${fromY + 12}, ${toX} ${toY - 12}, ${toX} ${toY}`);
    path.setAttribute("stroke", commitColor(edge.from, branchCommits));
    svg.append(path);
  });
  return svg;
}

function workingTreeRow(graph, graphWidth) {
  const row = document.createElement("div");
  row.tabIndex = 0;
  row.setAttribute("role", "button");
  row.className = "commit-row working-tree-row";
  row.style.paddingLeft = `${graphWidth}px`;
  const node = document.createElement("span");
  node.className = "commit-node working-node";
  node.style.left = `${laneX(0) - 5}px`;
  const subject = document.createElement("strong");
  subject.className = "commit-subject";
  subject.textContent = "Working tree changes";
  const meta = document.createElement("span");
  meta.className = "commit-meta";
  meta.textContent = "Uncommitted";
  row.append(node, subject, meta);
  row.addEventListener("click", () => callbacks.selectComparison("current-head", "working"));
  row.addEventListener("keydown", (event) => {
    if (event.key === "Enter" || event.key === " ") callbacks.selectComparison("current-head", "working");
  });
  return row;
}

function commitRow(layoutRow, graph, graphWidth, branchCommits) {
  const { commit, lane } = layoutRow;
  const row = document.createElement("div");
  row.setAttribute("role", "button");
  row.className = "commit-row";
  const selected = state.selectedCommitHashes.includes(commit.hash);
  if (selected) row.classList.add("commit-selected");
  if (state.commitGraphSearchQuery && !commitMatchesQuery(commit, state.commitGraphSearchQuery)) {
    row.classList.add("commit-search-miss");
  }
  if (commit.hash === graph.mergeBase) row.classList.add("merge-base-row");
  row.style.paddingLeft = `${graphWidth}px`;

  const node = document.createElement("span");
  node.className = "commit-node";
  node.style.left = `${laneX(lane) - 5}px`;
  const color = commitColor(layoutRow, branchCommits);
  node.style.borderColor = color;
  node.style.background = selected ? color : "var(--panel)";
  const subject = document.createElement("strong");
  subject.className = "commit-subject";
  subject.textContent = commit.subject || "(no commit message)";
  const decorations = document.createElement("span");
  decorations.className = "commit-decorations";
  if (commit.hash === graph.currentHead) decorations.append(branchTag("CURRENT", "current"));
  if (commit.hash === graph.diffHead) decorations.append(branchTag("DIFF", "diff"));
  if (commit.hash === graph.mergeBase) decorations.append(branchTag("BASE", "base"));
  const meta = document.createElement("span");
  meta.className = "commit-meta";
  meta.textContent = `${shortHash(commit.hash)} · ${relativeDate(commit.authoredAt)}`;
  row.append(node, subject, decorations, meta);
  row.title = `${commit.subject}\n${commit.hash}\n${commit.author}`;
  row.tabIndex = commit.parents[0] ? 0 : -1;
  row.classList.toggle("commit-row-disabled", !commit.parents[0]);
  row.addEventListener("click", (event) => {
    if (commit.parents[0]) selectCommit(graph, commit.hash, event);
  });
  row.addEventListener("keydown", (event) => {
    if ((event.key === "Enter" || event.key === " ") && commit.parents[0]) {
      event.preventDefault();
      selectCommit(graph, commit.hash, event);
    }
  });
  return row;
}

function selectCommit(graph, hash, event) {
  const mode = event.shiftKey ? "range" : event.metaKey || event.ctrlKey ? "toggle" : "single";
  const selection = updateCommitSelection(
    graph.commits,
    state.selectedCommitHashes,
    state.commitSelectionAnchor,
    hash,
    mode
  );
  if (selection?.changed) callbacks.selectCommits(selection);
}

function branchTag(label, kind) {
  const tag = document.createElement("span");
  tag.className = `commit-decoration decoration-${kind}`;
  tag.textContent = label;
  return tag;
}

function renderSearchState(graph) {
  const query = state.commitGraphSearchQuery;
  els.commitGraphSearch.classList.toggle("hidden", !state.commitGraphSearchOpen);
  if (els.commitGraphSearchInput.value !== query) els.commitGraphSearchInput.value = query;
  if (!query) {
    els.commitGraphSearchCount.textContent = "";
    return;
  }
  const matches = graph.commits.filter((commit) => commitMatchesQuery(commit, query)).length;
  els.commitGraphSearchCount.textContent = `${matches} match${matches === 1 ? "" : "es"}`;
}

function commitMatchesQuery(commit, query) {
  const text = `${commit.subject} ${commit.author} ${commit.hash}`.toLowerCase();
  let cursor = 0;
  for (const character of query.trim().toLowerCase()) {
    cursor = text.indexOf(character, cursor);
    if (cursor < 0) return false;
    cursor += 1;
  }
  return true;
}

function laneX(lane) {
  return 12 + lane * commitGraphLaneWidth;
}

function laneColor(lane) {
  return laneColors[lane % laneColors.length];
}

function commitColor(row, branchCommits) {
  if (branchCommits.diff.has(row.commit.hash)) return diffBranchColor;
  if (branchCommits.current.has(row.commit.hash)) return currentBranchColor;
  return laneColor(row.lane);
}

function shortHash(hash) {
  return String(hash || "").slice(0, 8);
}

function relativeDate(value) {
  const timestamp = Date.parse(value);
  if (!Number.isFinite(timestamp)) return "";
  const seconds = Math.max(0, Math.round((Date.now() - timestamp) / 1000));
  if (seconds < 60) return "now";
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h ago`;
  if (seconds < 86400 * 14) return `${Math.floor(seconds / 86400)}d ago`;
  return new Date(timestamp).toLocaleDateString();
}
