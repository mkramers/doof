export function selectCompareBranch(branches, currentBranch, ...candidates) {
  const available = new Set(branches);
  const candidate = candidates.find((branch) => available.has(branch) && branch !== currentBranch);
  if (candidate) return candidate;

  const preferred = ["main", "master"].find((branch) => available.has(branch) && branch !== currentBranch);
  return preferred || branches.find((branch) => branch !== currentBranch) || currentBranch;
}

export function normalizeBranchSnapshot(snapshot, repo) {
  const requestedCurrent = snapshot.currentBranch;
  const currentBranch = repo.branches.includes(requestedCurrent) ? requestedCurrent : repo.currentBranch;
  const compareBranch = selectCompareBranch(
    repo.branches,
    currentBranch,
    snapshot.settings.compareBranch,
    repo.settings.compareBranch
  );

  return {
    ...snapshot,
    currentBranch,
    settings: { ...snapshot.settings, compareBranch }
  };
}
