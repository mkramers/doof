export function basename(path) {
  return path.split("/").filter(Boolean).at(-1) || path;
}

export function dirname(path) {
  const parts = path.split("/");
  parts.pop();
  return parts.join("/");
}

export function statusLabel(status) {
  return {
    A: "Added",
    D: "Deleted",
    M: "Modified",
    R: "Moved",
    C: "Copied"
  }[status] || status;
}

export function statusGlyph(status) {
  return {
    A: "+",
    D: "-",
    M: "M",
    R: "R",
    C: "C"
  }[status] || "F";
}

export function visualStatus(status, swapped = false) {
  if (!swapped) return status;
  if (status === "A") return "D";
  if (status === "D") return "A";
  return status;
}

// The default UI order is working branch → comparison branch, the inverse of
// Git's native comparison order. Enabling the Swap control restores Git order.
export function displaySidesAreReversed(settings) {
  return settings?.swapDiffSides !== true;
}

export function formatCount(value) {
  return value == null ? "-" : String(value);
}

export function appendChangeCounts(container, file, options = {}) {
  const swapped = Boolean(options.swapped);
  const addedValue = swapped ? file?.deleted : file?.added;
  const deletedValue = swapped ? file?.added : file?.deleted;
  const added = document.createElement("span");
  added.className = "count-added";
  added.textContent = `+${formatCount(addedValue)}`;
  const deleted = document.createElement("span");
  deleted.className = "count-deleted";
  deleted.textContent = `-${formatCount(deletedValue)}`;
  container.append(added, deleted);
}

export function fileKind(path) {
  const ext = path.split(".").at(-1)?.toLowerCase();
  if (["py", "pyw"].includes(ext)) return "python";
  if (["yml", "yaml"].includes(ext)) return "yaml";
  if (["ts", "tsx", "js", "jsx"].includes(ext)) return "code";
  if (["md", "markdown"].includes(ext)) return "markdown";
  if (["json"].includes(ext)) return "json";
  return "generic";
}

export function fileKindLabel(path) {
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
