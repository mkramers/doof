import { els } from "./dom.js";
import { startsChangeBlock } from "./diff-change-blocks.js";
import { appendChangeCounts, displaySidesAreReversed } from "./path-utils.js";
import { actions, state } from "./state.js";

const defaultContextLines = 3;
const contextExpandStep = 20;
let callbacks = {
  clearChangeBlock: async () => {},
  currentChangeChanged: () => {},
  contextChanged: () => {}
};

export function configureDiffViewer(nextCallbacks) {
  callbacks = { ...callbacks, ...nextCallbacks };
}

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
  if (!state.selectedPath || !state.diffChangeBlocks.length) {
    els.diffOverview.classList.add("hidden");
    return;
  }
  const rect = els.diffPanel.getBoundingClientRect();
  const grid = els.diffPanel.querySelector(".diff-grid");
  const gridRect = grid?.getBoundingClientRect();
  const contentHeight = gridRect?.height || grid?.scrollHeight || els.diffPanel.scrollHeight;
  const overviewHeight = els.diffPanel.scrollHeight > els.diffPanel.clientHeight + 1
    ? rect.height
    : Math.min(rect.height, Math.max(28, contentHeight));
  els.diffOverview.classList.remove("hidden");
  els.diffOverview.style.top = `${rect.top}px`;
  els.diffOverview.style.height = `${overviewHeight}px`;
  const scrollbarWidth = Math.max(14, els.diffPanel.offsetWidth - els.diffPanel.clientWidth);
  els.diffOverview.style.right = `${Math.max(0, window.innerWidth - rect.right + scrollbarWidth - 4)}px`;
  updateOverviewViewport();
}

export function resizeDiffViewer() {
  updateHorizontalScrollbars();
  positionHunkClearButtons();
  positionDiffOverview();
  const marker = els.diffPanel.querySelector(".selected-change-block");
  const cells = [...els.diffPanel.querySelectorAll(`[data-change-index="${state.currentChangeIndex}"]`)];
  positionSelectedChangeBlock(marker, cells);
}

export function updateOverviewViewport() {
  if (els.diffOverview.classList.contains("hidden")) return;
  const maxScroll = Math.max(0, els.diffPanel.scrollHeight - els.diffPanel.clientHeight);
  els.diffOverview.classList.toggle("not-scrollable", maxScroll <= 1);
}

export function scrollDiffPanelToOverviewPoint(clientY) {
  const rect = els.diffOverview.getBoundingClientRect();
  const ratio = Math.max(0, Math.min(1, (clientY - rect.top) / Math.max(1, rect.height)));
  els.diffPanel.scrollTop = ratio * Math.max(0, els.diffPanel.scrollHeight - els.diffPanel.clientHeight);
}

export function renderDiffOverview() {
  els.diffOverview.querySelectorAll(".overview-marker").forEach((marker) => marker.remove());
  els.diffOverview.style.height = "";
  els.diffOverview.classList.add("hidden");
  if (!state.selectedPath || !state.diffChangeBlocks.length) {
    positionDiffOverview();
    return;
  }
  const grid = els.diffPanel.querySelector(".diff-grid");
  const totalHeight = Math.max(1, grid?.scrollHeight || els.diffPanel.scrollHeight);
  positionDiffOverview();
  const overviewHeight = Math.max(1, els.diffOverview.clientHeight);
  state.diffChangeBlocks.forEach((block, index) => {
    const cells = [...els.diffPanel.querySelectorAll(`[data-change-index="${index}"]`)];
    if (!cells.length) return;
    const top = Math.min(...cells.map((cell) => cell.offsetTop));
    const bottom = Math.max(...cells.map((cell) => cell.offsetTop + cell.offsetHeight));
    const height = Math.max(12, ((bottom - top) / totalHeight) * overviewHeight);
    const markerTop = Math.max(0, Math.min(overviewHeight - height, (top / totalHeight) * overviewHeight));
    const marker = document.createElement("button");
    marker.className = `overview-marker overview-${block.type}`;
    marker.type = "button";
    marker.style.top = `${markerTop}px`;
    marker.style.height = `${height}px`;
    marker.title = `Jump to change ${index + 1}`;
    marker.addEventListener("click", () => setCurrentChange(index));
    els.diffOverview.append(marker);
  });
  updateOverviewViewport();
}

export function renderDiff(rows, file) {
  const changeBlocks = [];
  els.diffPanel.replaceChildren();

  const grid = document.createElement("div");
  grid.className = "diff-grid";
  const selectedBlock = document.createElement("div");
  selectedBlock.className = "selected-change-block hidden";
  grid.append(selectedBlock);
  const syntaxState = { left: {}, right: {} };
  const syntaxPath = file?.path || "";
  let activeBlock = null;
  renderEntries(rows).forEach((entry) => {
    if (entry.type === "context-gap") {
      grid.append(contextGapRow(entry));
      advanceSyntaxState(rows, entry.hiddenStart, entry.hiddenEnd, syntaxPath, syntaxState);
      activeBlock = null;
      return;
    }
    const { row: sourceRow, rowIndex } = entry;
    const row = displayRow(sourceRow);
    if (row.type === "meta" || row.type === "hunk") {
      if (!state.settings?.showGitMeta) return;
      const meta = document.createElement("div");
      meta.className = row.type === "hunk" ? "cell hunk-row" : "cell meta-row";
      meta.textContent = row.text;
      grid.append(meta);
      return;
    }
    const rowType = row.type;
    const changed = ["add", "delete", "modify"].includes(row.type);
    let changeIndex = -1;
    if (changed) {
      if (startsChangeBlock(activeBlock, rowIndex)) {
        activeBlock = {
          type: row.type,
          firstRowIndex: rowIndex,
          lastRowIndex: rowIndex
        };
        changeBlocks.push(activeBlock);
      } else {
        activeBlock.lastRowIndex = rowIndex;
      }
      changeIndex = changeBlocks.length - 1;
    } else {
      activeBlock = null;
    }
    const cells = [
      cell("line-no left-no", row.leftNumber, rowType),
      codeCell("cell left", renderedCode(row.leftText, row.rightText, "left", rowType, syntaxPath, syntaxState.left), rowType),
      cell("line-no right-no", row.rightNumber, rowType),
      codeCell("cell right", renderedCode(row.rightText, row.leftText, "right", rowType, syntaxPath, syntaxState.right), rowType)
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
  changeBlocks.forEach((_block, index) => {
    const button = document.createElement("button");
    button.className = "hunk-clear-button";
    button.type = "button";
    button.textContent = "»";
    button.title = "Get this change from the first comparison endpoint";
    button.dataset.changeIndex = String(index);
    button.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      button.disabled = true;
      button.classList.add("working");
      callbacks.clearChangeBlock(index);
    });
    grid.append(button);
  });
  actions.setRenderedDiff(rows, changeBlocks);
  els.diffPanel.append(grid);
  renderDiffCount(changeBlocks.length, file);
  requestAnimationFrame(() => {
    updateHorizontalScrollbars();
    positionHunkClearButtons();
    renderDiffOverview();
  });
}

function updateHorizontalScrollbars() {
  const grid = els.diffPanel.querySelector(".diff-grid");
  if (!grid) {
    hideHorizontalScrollbars();
    return;
  }
  els.diffHorizontalScrollbars.classList.remove("hidden");
  const containerRect = els.diffHorizontalScrollbars.getBoundingClientRect();
  const panes = [
    { side: "left", scrollbar: els.leftDiffScrollbar },
    { side: "right", scrollbar: els.rightDiffScrollbar }
  ];
  let anyOverflow = false;
  panes.forEach(({ side, scrollbar }) => {
    const cells = [...grid.querySelectorAll(`.cell.${side}`)];
    const firstCell = cells[0];
    if (!firstCell) {
      scrollbar.classList.add("unneeded");
      return;
    }
    const cellRect = firstCell.getBoundingClientRect();
    scrollbar.style.left = `${cellRect.left - containerRect.left}px`;
    scrollbar.style.width = `${cellRect.width}px`;
    const overflow = Math.max(0, ...cells.map((cell) => {
      const content = cell.querySelector(".code-content");
      if (!content) return 0;
      const style = getComputedStyle(cell);
      const visibleWidth = cell.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
      const contentWidth = Math.max(
        content.scrollWidth,
        content.offsetWidth,
        content.getBoundingClientRect().width
      );
      return Math.ceil(contentWidth - visibleWidth);
    }));
    const needed = overflow > 1;
    anyOverflow ||= needed;
    scrollbar.classList.toggle("unneeded", !needed);
    scrollbar.firstElementChild.style.width = `${Math.ceil(scrollbar.clientWidth + overflow)}px`;
    scrollbar.scrollLeft = Math.min(scrollbar.scrollLeft, overflow);
    grid.style.setProperty(`--${side}-pane-scroll`, `${scrollbar.scrollLeft}px`);
  });
  els.diffHorizontalScrollbars.classList.toggle("hidden", !anyOverflow);
}

function hideHorizontalScrollbars() {
  els.diffHorizontalScrollbars.classList.add("hidden");
  els.leftDiffScrollbar.scrollLeft = 0;
  els.rightDiffScrollbar.scrollLeft = 0;
}

function positionHunkClearButtons() {
  els.diffPanel.querySelectorAll(".hunk-clear-button").forEach((button) => {
    const index = button.dataset.changeIndex;
    const cells = [...els.diffPanel.querySelectorAll(`.diff-change[data-change-index="${index}"]`)];
    if (!cells.length) return;
    const top = Math.min(...cells.map((cell) => cell.offsetTop));
    const bottom = Math.max(...cells.map((cell) => cell.offsetTop + cell.offsetHeight));
    const rightNumberCell = cells.find((cell) => cell.classList.contains("right-no"));
    button.style.top = `${top + Math.max(0, (bottom - top - button.offsetHeight) / 2)}px`;
    button.style.left = `${Math.max(0, (rightNumberCell?.offsetLeft || 0) - button.offsetWidth - 4)}px`;
  });
}

function displayRow(row) {
  if (!displaySidesAreReversed(state.settings)) return row;
  if (row.type === "add") {
    return {
      ...row,
      type: "delete",
      leftNumber: row.rightNumber,
      leftText: row.rightText,
      rightNumber: "",
      rightText: ""
    };
  }
  if (row.type === "delete") {
    return {
      ...row,
      type: "add",
      leftNumber: "",
      leftText: "",
      rightNumber: row.leftNumber,
      rightText: row.leftText
    };
  }
  if (row.type === "modify" || row.type === "context") {
    return {
      ...row,
      leftNumber: row.rightNumber,
      leftText: row.rightText,
      rightNumber: row.leftNumber,
      rightText: row.leftText
    };
  }
  return row;
}

function renderEntries(rows) {
  const entries = [];
  for (let index = 0; index < rows.length; index += 1) {
    const row = rows[index];
    if (row.type !== "context" || !state.settings?.autoHideUnchanged || state.expandedContextBlocks.all) {
      entries.push({ type: "row", row, rowIndex: index });
      continue;
    }

    const start = index;
    while (rows[index + 1]?.type === "context") index += 1;
    const end = index;
    const length = end - start + 1;
    if (length <= defaultContextLines * 2) {
      for (let rowIndex = start; rowIndex <= end; rowIndex += 1) {
        entries.push({ type: "row", row: rows[rowIndex], rowIndex });
      }
      continue;
    }

    const key = `${start}-${end}`;
    const expanded = state.expandedContextBlocks[key] || {};
    const topCount = Math.min(length, expanded.all ? length : expanded.top || defaultContextLines);
    const bottomCount = Math.min(length - topCount, expanded.all ? 0 : expanded.bottom || defaultContextLines);
    const topEnd = start + topCount - 1;
    const bottomStart = end - bottomCount + 1;

    for (let rowIndex = start; rowIndex <= topEnd; rowIndex += 1) {
      entries.push({ type: "row", row: rows[rowIndex], rowIndex });
    }
    const hiddenCount = Math.max(0, bottomStart - topEnd - 1);
    if (hiddenCount > 0) {
      entries.push({
        type: "context-gap",
        key,
        start,
        end,
        hiddenStart: topEnd + 1,
        hiddenEnd: bottomStart - 1,
        hiddenCount
      });
    }
    for (let rowIndex = Math.max(topEnd + 1, bottomStart); rowIndex <= end; rowIndex += 1) {
      entries.push({ type: "row", row: rows[rowIndex], rowIndex });
    }
  }
  return entries;
}

function advanceSyntaxState(rows, start, end, path, syntaxState) {
  for (let index = start; index <= end; index += 1) {
    const row = displayRow(rows[index]);
    highlightSyntax(row.leftText, path, syntaxState.left);
    highlightSyntax(row.rightText, path, syntaxState.right);
  }
}

function contextGapRow(entry) {
  const row = document.createElement("div");
  row.className = "context-gap-row";
  const label = document.createElement("span");
  label.className = "context-gap-label";
  label.textContent = `${entry.hiddenCount} ${entry.hiddenCount === 1 ? "line" : "lines"}`;
  const showUp = contextButton("↑", "Show more unchanged lines above", () => expandContext(entry, "top"));
  const showDown = contextButton("↓", "Show more unchanged lines below", () => expandContext(entry, "bottom"));
  const showAll = contextButton("All", "Show all unchanged lines in this section", () => expandContext(entry, "all"));
  row.append(showUp, label, showDown, showAll);
  return row;
}

function contextButton(label, title, onClick) {
  const button = document.createElement("button");
  button.className = "context-gap-button";
  button.type = "button";
  button.textContent = label;
  button.title = title;
  button.addEventListener("click", onClick);
  return button;
}

function expandContext(entry, direction) {
  const current = state.expandedContextBlocks[entry.key] || {};
  if (direction === "all") {
    actions.setContextBlocks({ ...state.expandedContextBlocks, [entry.key]: { all: true } });
  } else {
    actions.setContextBlocks({
      ...state.expandedContextBlocks,
      [entry.key]: {
        ...current,
        [direction]: (current[direction] || defaultContextLines) + contextExpandStep
      }
    });
  }
  callbacks.contextChanged();
  renderDiff(state.diffRows, state.files.find((file) => file.path === state.selectedPath));
}

export function renderDiffNotice({ title, message, actionLabel, onAction, file }) {
  actions.clearDiff();
  renderDiffCount(0, file);
  els.diffPanel.replaceChildren();
  els.diffPanel.className = "diff-panel empty";
  els.diffOverview.classList.add("hidden");
  hideHorizontalScrollbars();

  const notice = document.createElement("div");
  notice.className = "diff-notice";
  const heading = document.createElement("strong");
  heading.textContent = title;
  const body = document.createElement("span");
  body.textContent = message;
  notice.append(heading, body);
  if (actionLabel && onAction) {
    const button = document.createElement("button");
    button.className = "ghost-button";
    button.type = "button";
    button.textContent = actionLabel;
    button.addEventListener("click", onAction);
    notice.append(button);
  }
  els.diffPanel.append(notice);
}

export function clearDiff(renderRepoBadges) {
  actions.clearDiff(true);
  els.diffTitle.textContent = "Select a file";
  els.diffSubtitle.textContent = "Choose a changed file from the left panel.";
  els.diffStatusIcon.textContent = "F";
  els.diffStatusIcon.className = "diff-status-icon status-pill-muted";
  els.diffStatusIcon.title = "No file";
  renderRepoBadges();
  renderDiffCount(0);
  els.diffPanel.className = "diff-panel empty";
  els.diffPanel.innerHTML = `<div class="empty-state">No file selected</div>`;
  els.diffOverview.classList.add("hidden");
  hideHorizontalScrollbars();
}

function renderDiffCount(changeCount, file) {
  els.diffCount.replaceChildren();
  const changes = document.createElement("span");
  changes.className = "count-total";
  changes.textContent = `${changeCount} ${changeCount === 1 ? "change" : "changes"}`;
  els.diffCount.append(changes);
  if (file) appendChangeCounts(els.diffCount, file, { swapped: displaySidesAreReversed(state.settings) });
}

export function setCurrentChange(changeIndex, options = {}) {
  if (!state.diffChangeBlocks.length) return false;
  const normalizedIndex = changeIndex < 0 ? state.diffChangeBlocks.length - 1 : changeIndex;
  actions.setCurrentChange(Math.max(0, Math.min(state.diffChangeBlocks.length - 1, normalizedIndex)));
  const marker = els.diffPanel.querySelector(".selected-change-block");
  const cells = [...els.diffPanel.querySelectorAll(`[data-change-index="${state.currentChangeIndex}"]`)];
  positionSelectedChangeBlock(marker, cells);
  if (cells[0] && options.scroll !== false) scrollDiffPanelTo(cells[0]);
  if (options.notify !== false) callbacks.currentChangeChanged(state.currentChangeIndex);
  return true;
}

function positionSelectedChangeBlock(marker, cells) {
  if (!marker || !cells.length) return;
  const grid = marker.closest(".diff-grid");
  const gridLeft = grid?.clientLeft || 0;
  const gridRight = grid ? grid.clientWidth : Number.POSITIVE_INFINITY;
  const left = Math.max(gridLeft, Math.min(...cells.map((cell) => cell.offsetLeft)));
  const right = Math.min(gridRight, Math.max(...cells.map((cell) => cell.offsetLeft + cell.offsetWidth)));
  const top = Math.min(...cells.map((cell) => cell.offsetTop));
  const bottom = Math.max(...cells.map((cell) => cell.offsetTop + cell.offsetHeight));
  marker.classList.remove("hidden");
  marker.style.left = `${left}px`;
  marker.style.top = `${top}px`;
  marker.style.width = `${Math.max(0, right - left)}px`;
  marker.style.height = `${bottom - top}px`;
}

export function showError(error) {
  els.diffPanel.className = "diff-panel";
  els.diffPanel.innerHTML = `<pre class="error"></pre>`;
  els.diffPanel.querySelector(".error").textContent = error.message;
  els.diffOverview.classList.add("hidden");
  hideHorizontalScrollbars();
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
  if (side !== "right") return escapeHtml(text);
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

function renderedCode(text, otherText, side, type, path, syntaxState) {
  if (type === "modify") {
    highlightSyntax(text, path, syntaxState);
    return markedText(text, otherText, side, type);
  }
  return highlightSyntax(text, path, syntaxState);
}

function highlightSyntax(text, path, syntaxState) {
  const language = languageForPath(path);
  if (!language || !text) return escapeHtml(text);
  if (language === "markdown") return highlightMarkdown(text);
  if (language === "yaml") return highlightYaml(text);
  if (language === "json") return highlightJson(text);
  if (language === "python") return highlightPython(text, syntaxState);
  return highlightCode(text, jsKeywords);
}

function languageForPath(path) {
  const lower = path.toLowerCase();
  if (lower.endsWith(".py") || lower.endsWith(".pyw")) return "python";
  if (lower.endsWith(".js") || lower.endsWith(".jsx") || lower.endsWith(".ts") || lower.endsWith(".tsx")) return "javascript";
  if (lower.endsWith(".json")) return "json";
  if (lower.endsWith(".yml") || lower.endsWith(".yaml")) return "yaml";
  if (lower.endsWith(".md") || lower.endsWith(".markdown")) return "markdown";
  return "";
}

const pythonKeywords = new Set([
  "and", "as", "assert", "async", "await", "break", "class", "continue", "def", "del", "elif", "else",
  "except", "False", "finally", "for", "from", "global", "if", "import", "in", "is", "lambda", "None",
  "nonlocal", "not", "or", "pass", "raise", "return", "True", "try", "while", "with", "yield"
]);

const jsKeywords = new Set([
  "as", "async", "await", "break", "case", "catch", "class", "const", "continue", "default", "delete",
  "do", "else", "export", "extends", "false", "finally", "for", "from", "function", "if", "import",
  "in", "instanceof", "let", "new", "null", "of", "return", "switch", "this", "throw", "true", "try",
  "typeof", "undefined", "var", "void", "while", "yield"
]);

function highlightCode(text, keywords) {
  return tokenize(text, /(#.*$|\/\/.*$|\/\*.*?\*\/|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`|\b\d+(?:\.\d+)?\b|\b[A-Za-z_][A-Za-z0-9_]*\b)/g, (token) => {
    if (token.startsWith("#") || token.startsWith("//") || token.startsWith("/*")) return span("syntax-comment", token);
    if (token.startsWith("\"") || token.startsWith("'") || token.startsWith("`")) return span("syntax-string", token);
    if (/^\d/.test(token)) return span("syntax-number", token);
    if (keywords.has(token)) return span("syntax-keyword", token);
    return escapeHtml(token);
  });
}

function highlightPython(text, syntaxState = {}) {
  const activeDelimiter = syntaxState.pythonTripleQuote;
  if (activeDelimiter) {
    const closingIndex = text.indexOf(activeDelimiter);
    if (closingIndex < 0) return span("syntax-string", text);
    syntaxState.pythonTripleQuote = null;
    const stringEnd = closingIndex + activeDelimiter.length;
    return span("syntax-string", text.slice(0, stringEnd))
      + highlightPython(text.slice(stringEnd), syntaxState);
  }

  const openingIndex = pythonTripleQuoteIndex(text);
  if (openingIndex < 0) return highlightCode(text, pythonKeywords);
  const delimiter = text.slice(openingIndex, openingIndex + 3);
  const closingIndex = text.indexOf(delimiter, openingIndex + delimiter.length);
  const prefix = highlightCode(text.slice(0, openingIndex), pythonKeywords);
  if (closingIndex < 0) {
    syntaxState.pythonTripleQuote = delimiter;
    return prefix + span("syntax-string", text.slice(openingIndex));
  }
  const stringEnd = closingIndex + delimiter.length;
  return prefix
    + span("syntax-string", text.slice(openingIndex, stringEnd))
    + highlightPython(text.slice(stringEnd), syntaxState);
}

function pythonTripleQuoteIndex(text) {
  let quote = "";
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (quote) {
      if (char === "\\") {
        index += 1;
      } else if (char === quote) {
        quote = "";
      }
      continue;
    }
    if (char === "#") return -1;
    if ((char === "\"" || char === "'") && text.slice(index, index + 3) === char.repeat(3)) {
      return index;
    }
    if (char === "\"" || char === "'") quote = char;
  }
  return -1;
}

function highlightJson(text) {
  return tokenize(text, /("(?:\\.|[^"\\])*")(\s*:)?|\b(?:true|false|null)\b|-?\b\d+(?:\.\d+)?\b/g, (token, match) => {
    if (match[2]) return `${span("syntax-property", match[1])}${escapeHtml(match[2])}`;
    if (token.startsWith("\"")) return span("syntax-string", token);
    if (/^(true|false|null)$/.test(token)) return span("syntax-keyword", token);
    return span("syntax-number", token);
  });
}

function highlightYaml(text) {
  const commentIndex = text.indexOf("#");
  const body = commentIndex >= 0 ? text.slice(0, commentIndex) : text;
  const comment = commentIndex >= 0 ? span("syntax-comment", text.slice(commentIndex)) : "";
  const keyMatch = /^(\s*[-]?\s*)([A-Za-z0-9_.-]+)(\s*:)/.exec(body);
  const prefix = keyMatch
    ? `${escapeHtml(keyMatch[1])}${span("syntax-property", keyMatch[2])}${escapeHtml(keyMatch[3])}`
    : "";
  const value = keyMatch ? body.slice(keyMatch[0].length) : body;
  return prefix + tokenize(value, /("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\b(?:true|false|null)\b|-?\b\d+(?:\.\d+)?\b)/g, (token) => {
    if (token.startsWith("\"") || token.startsWith("'")) return span("syntax-string", token);
    if (/^(true|false|null)$/.test(token)) return span("syntax-keyword", token);
    return span("syntax-number", token);
  }) + comment;
}

function highlightMarkdown(text) {
  if (/^\s{0,3}#{1,6}\s/.test(text)) return span("syntax-keyword", text);
  return tokenize(text, /(`[^`]+`|\*\*[^*]+\*\*|\[[^\]]+\]\([^)]+\))/g, (token) => span("syntax-string", token));
}

function tokenize(text, pattern, render) {
  let html = "";
  let index = 0;
  for (const match of text.matchAll(pattern)) {
    html += escapeHtml(text.slice(index, match.index));
    html += render(match[0], match);
    index = match.index + match[0].length;
  }
  html += escapeHtml(text.slice(index));
  return html;
}

function span(className, text) {
  return `<span class="${className}">${escapeHtml(text)}</span>`;
}

function cell(className, text, rowType) {
  const div = document.createElement("div");
  div.className = `cell ${className} ${rowType}`;
  div.textContent = text;
  return div;
}

function codeCell(className, html, rowType) {
  const div = document.createElement("div");
  div.className = `${className} ${rowType}`;
  const content = document.createElement("div");
  content.className = "code-content";
  content.innerHTML = html || "";
  div.append(content);
  return div;
}

els.leftDiffScrollbar.addEventListener("scroll", () => {
  els.diffPanel.querySelector(".diff-grid")?.style.setProperty("--left-pane-scroll", `${els.leftDiffScrollbar.scrollLeft}px`);
});

els.rightDiffScrollbar.addEventListener("scroll", () => {
  els.diffPanel.querySelector(".diff-grid")?.style.setProperty("--right-pane-scroll", `${els.rightDiffScrollbar.scrollLeft}px`);
});

window.addEventListener("resize", resizeDiffViewer);
