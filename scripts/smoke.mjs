import { spawn } from "node:child_process";

const baseUrl = process.env.BASE_URL || "http://localhost:5173";

async function get(path) {
  const response = await fetch(`${baseUrl}${path}`);
  const payload = await response.json();
  if (!response.ok) throw new Error(payload.error || `${path} failed`);
  return payload;
}

async function patch(path, body) {
  const response = await fetch(`${baseUrl}${path}`, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body)
  });
  const payload = await response.json();
  if (!response.ok) throw new Error(payload.error || `${path} failed`);
  return payload;
}

const repo = await get("/api/repo");
const diff = await get(`/api/diff?target=${encodeURIComponent(repo.settings.compareBranch)}`);
if (!repo.currentBranch) throw new Error("missing current branch");
if (!Array.isArray(repo.branches) || repo.branches.length < 2) throw new Error("missing branches");
const visibleBranchSync = await get(`/api/branch-sync?branch=${encodeURIComponent(repo.currentBranch)}&branch=${encodeURIComponent(repo.settings.compareBranch)}`);
const visibleBranches = [repo.currentBranch, repo.settings.compareBranch]
  .map((name) => visibleBranchSync.branches.find((branch) => branch.name === name));
if (visibleBranches.some((branch) => !branch?.originSync || !Number.isInteger(branch.originSync.ahead) || !Number.isInteger(branch.originSync.behind))) {
  throw new Error("missing branch origin sync metadata");
}
const allBranchSync = await get("/api/branch-sync");
if (allBranchSync.branches.length !== repo.branches.length || allBranchSync.branches.some((branch) => !branch.originSync)) {
  throw new Error("missing command palette branch sync metadata");
}
if (!Array.isArray(diff.files) || diff.files.length < 3) throw new Error("expected fixture diff files");
if (!diff.files.some((file) => file.path === "web/index.html" && file.localChange)) throw new Error("expected tracked local change marker");
if (!diff.files.some((file) => file.path === "scratch/local-only.md" && file.localOnly)) throw new Error("expected local-only file marker");

await patch("/api/settings", { includeLocalChanges: false });
const branchOnlyDiff = await get(`/api/diff?target=${encodeURIComponent(repo.settings.compareBranch)}`);
if (branchOnlyDiff.files.some((file) => file.path === "scratch/local-only.md")) throw new Error("local-only file should be excluded");
await patch("/api/settings", { includeLocalChanges: true });

const first = diff.files[0];
const fileDiff = await get(`/api/file-diff?target=${encodeURIComponent(repo.settings.compareBranch)}&path=${encodeURIComponent(first.path)}`);
if (!Array.isArray(fileDiff.rows)) throw new Error("missing diff rows");

const serviceDiff = await get(`/api/file-diff?target=${encodeURIComponent(repo.settings.compareBranch)}&path=${encodeURIComponent("src/services/billing/service.py")}`);
const firstContext = serviceDiff.rows.find((row) => row.type === "context");
if (firstContext?.leftNumber !== 1 || firstContext?.rightNumber !== 1) {
  throw new Error("service diff should include full-file context from line 1");
}

const binaryDiff = await get(`/api/file-diff?target=${encodeURIComponent(repo.settings.compareBranch)}&path=${encodeURIComponent("assets/logo.bin")}`);
if (!binaryDiff.binary) throw new Error("binary diff should not render rows");

const largeDiff = await get(`/api/file-diff?target=${encodeURIComponent(repo.settings.compareBranch)}&path=${encodeURIComponent("src/generated/oversized_report.py")}`);
if (!largeDiff.tooLarge) throw new Error("oversized diff should require explicit load");

const forcedLargeDiff = await get(`/api/file-diff?target=${encodeURIComponent(repo.settings.compareBranch)}&path=${encodeURIComponent("src/generated/oversized_report.py")}&force=1`);
const forcedFirstContext = forcedLargeDiff.rows.find((row) => row.type === "context");
if (forcedFirstContext?.leftNumber !== 1 || forcedFirstContext?.rightNumber !== 1) {
  throw new Error("forced oversized diff should include full-file context from line 1");
}

console.log(`OK ${repo.currentBranch} vs ${repo.settings.compareBranch}: ${diff.files.length} files`);
