export const commitGraphRowHeight = 34;
export const commitGraphLaneWidth = 14;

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
