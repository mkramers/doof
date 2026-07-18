import { spawn } from "node:child_process";

const baseUrl = process.env.BASE_URL || "http://localhost:5173";

async function get(path) {
  const response = await fetch(`${baseUrl}${path}`);
  const payload = await response.json();
  if (!response.ok) throw new Error(payload.error || `${path} failed`);
  return payload;
}

const repo = await get("/api/repo");
const diff = await get(`/api/diff?target=${encodeURIComponent(repo.settings.compareBranch)}`);
if (!repo.currentBranch) throw new Error("missing current branch");
if (!Array.isArray(repo.branches) || repo.branches.length < 2) throw new Error("missing branches");
if (!Array.isArray(diff.files) || diff.files.length < 3) throw new Error("expected fixture diff files");

const first = diff.files[0];
const fileDiff = await get(`/api/file-diff?target=${encodeURIComponent(repo.settings.compareBranch)}&path=${encodeURIComponent(first.path)}`);
if (!Array.isArray(fileDiff.rows)) throw new Error("missing diff rows");

console.log(`OK ${repo.currentBranch} vs ${repo.settings.compareBranch}: ${diff.files.length} files`);
