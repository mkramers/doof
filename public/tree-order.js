export function compareTreeChildren(first, second) {
  if (first.type !== second.type) return first.type === "folder" ? -1 : 1;
  return first.name.localeCompare(second.name, undefined, { sensitivity: "base" })
    || first.name.localeCompare(second.name);
}
