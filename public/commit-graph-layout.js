export const commitGraphRowHeight = 34;
export const commitGraphLaneWidth = 14;

export function commitParentComparisons(commits) {
  return commits
    .filter((commit) => commit.parents[0])
    .map((commit) => ({ from: commit.parents[0], to: commit.hash }));
}

export function commitsBetweenHeadAndBase(commits, head, base) {
  const commitsByHash = new Map(commits.map((commit) => [commit.hash, commit]));
  const hashes = new Set();
  const pending = [head];

  while (pending.length) {
    const hash = pending.pop();
    if (!hash || hash === base || hashes.has(hash)) continue;
    const commit = commitsByHash.get(hash);
    if (!commit) continue;
    hashes.add(hash);
    pending.push(...commit.parents);
  }

  return hashes;
}

export function updateCommitSelection(commits, selectedHashes, anchorHash, clickedHash, mode = "single") {
  const current = selectionRange(commits, selectedHashes);
  const single = selectionRange(commits, [clickedHash]);
  if (!single) return current;

  if (mode === "single" || !current) {
    return { ...single, anchor: clickedHash, changed: true };
  }

  if (mode === "range") {
    const range = rangeBetween(commits, anchorHash || current.anchor || current.hashes[0], clickedHash);
    return range
      ? { ...range, anchor: anchorHash || current.anchor || current.hashes[0], changed: true }
      : { ...single, anchor: clickedHash, changed: true };
  }

  const selected = new Set(current.hashes);
  if (selected.has(clickedHash)) {
    if (current.hashes.length === 1) {
      return { hashes: [], from: null, to: null, anchor: null, changed: true };
    }
    if (clickedHash !== current.hashes[0] && clickedHash !== current.hashes.at(-1)) {
      return { ...current, changed: false };
    }
    const hashes = current.hashes.filter((hash) => hash !== clickedHash);
    return { ...selectionRange(commits, hashes), anchor: hashes[0], changed: true };
  }

  const expected = new Set([...current.hashes, clickedHash]);
  const candidates = [
    rangeBetween(commits, current.hashes[0], clickedHash),
    rangeBetween(commits, current.hashes.at(-1), clickedHash)
  ];
  const range = candidates.find((candidate) => (
    candidate
    && candidate.hashes.length === expected.size
    && candidate.hashes.every((hash) => expected.has(hash))
  ));
  return range
    ? { ...range, anchor: clickedHash, changed: true }
    : { ...current, changed: false };
}

function selectionRange(commits, hashes) {
  if (!hashes?.length) return null;
  return rangeBetween(commits, hashes[0], hashes.at(-1));
}

function rangeBetween(commits, firstHash, secondHash) {
  const commitsByHash = new Map(commits.map((commit) => [commit.hash, commit]));
  const hashes = pathToFirstParent(commitsByHash, firstHash, secondHash)
    || pathToFirstParent(commitsByHash, secondHash, firstHash);
  if (!hashes) return null;
  const oldest = commitsByHash.get(hashes.at(-1));
  if (!oldest?.parents[0]) return null;
  return {
    hashes,
    from: oldest.parents[0],
    to: hashes[0],
    anchor: hashes[0]
  };
}

function pathToFirstParent(commitsByHash, descendantHash, ancestorHash) {
  const hashes = [];
  let hash = descendantHash;
  while (hash) {
    const commit = commitsByHash.get(hash);
    if (!commit) return null;
    hashes.push(hash);
    if (hash === ancestorHash) return hashes;
    hash = commit.parents[0];
  }
  return null;
}

export function layoutCommitGraph(commits) {
  const lanes = [];
  const rows = [];
  let maxLanes = 1;

  commits.forEach((commit, rowIndex) => {
    let lane = lanes.indexOf(commit.hash);
    if (lane < 0) {
      lane = lanes.findIndex((value) => !value);
      if (lane < 0) lane = lanes.length;
      lanes[lane] = commit.hash;
    }
    rows.push({ commit, lane, rowIndex });

    const [firstParent, ...otherParents] = commit.parents;
    if (!firstParent) {
      lanes.splice(lane, 1);
    } else {
      const existingParentLane = lanes.indexOf(firstParent);
      if (existingParentLane >= 0 && existingParentLane !== lane) lanes.splice(lane, 1);
      else lanes[lane] = firstParent;
    }
    let insertAt = Math.min(lane + 1, lanes.length);
    otherParents.forEach((parent) => {
      if (lanes.includes(parent)) return;
      lanes.splice(insertAt, 0, parent);
      insertAt += 1;
    });
    maxLanes = Math.max(maxLanes, lanes.length, lane + 1);
  });

  const byHash = new Map(rows.map((row) => [row.commit.hash, row]));
  const edges = rows.flatMap((row) => row.commit.parents.map((parent) => {
    const parentRow = byHash.get(parent);
    return parentRow ? { from: row, to: parentRow, lane: row.lane } : null;
  }).filter(Boolean));
  return { rows, edges, maxLanes };
}
