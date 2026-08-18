import { createServer } from "node:http";
import { readFile, writeFile, mkdir, stat, rm } from "node:fs/promises";
import { createReadStream } from "node:fs";
import { extname, join, normalize, relative } from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { selectCompareBranch } from "./public/branch-selection.js";
import { normalizeRefreshSeconds } from "./public/refresh-interval.js";

const rootDir = fileURLToPath(new URL(".", import.meta.url));
const publicDir = join(rootDir, "public");
const configDir = join(rootDir, "config");
const settingsPath = join(configDir, "settings.json");
const defaultRepoPath = join(rootDir, "test-fixtures", "repo-feature-ui");
const altisRepoPath = "/Users/mk/altis/ml-serve";
const port = Number(process.env.PORT || 5173);
const host = process.env.HOST || "127.0.0.1";
const fullDiffLineLimit = 2500;

const defaultSettings = {
  repoPath: defaultRepoPath,
  repoChoices: [
    { label: "Diff fixture", path: defaultRepoPath },
    { label: "ml-serve", path: altisRepoPath }
  ],
  compareBranch: "main",
  comparisonFrom: "diff-head",
  comparisonTo: "current",
  fileView: "tree",
  selectedPath: null,
  expandedPaths: null,
  showUnchangedContext: true,
  autoHideUnchanged: false,
  autoRefresh: false,
  autoRefreshSeconds: 4,
  showGitMeta: false,
  theme: "darcula",
  includeLocalChanges: true,
  ignoreWhitespace: false,
  ignoreLineEndings: false,
  ignoreBlankLines: false,
  swapDiffSides: false,
  sidebarWidth: 330,
  commitGraphHeight: 300
};

const mimeTypes = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml"
};

async function loadSettings() {
  try {
    return { ...defaultSettings, ...JSON.parse(await readFile(settingsPath, "utf8")) };
  } catch {
    await saveSettings(defaultSettings);
    return { ...defaultSettings };
  }
}

async function saveSettings(next) {
  await mkdir(configDir, { recursive: true });
  await writeFile(settingsPath, JSON.stringify(next, null, 2) + "\n", "utf8");
}

function repoChoices(settings) {
  return Array.isArray(settings.repoChoices) && settings.repoChoices.length
    ? settings.repoChoices
    : defaultSettings.repoChoices;
}

function compareBranchForRepo(info, previousCompareBranch) {
  return selectCompareBranch(info.branches, info.currentBranch, previousCompareBranch);
}

function diffIgnoreArgs(settings) {
  return [
    settings.ignoreWhitespace ? "--ignore-all-space" : null,
    settings.ignoreLineEndings ? "--ignore-cr-at-eol" : null,
    settings.ignoreBlankLines ? "--ignore-blank-lines" : null
  ].filter(Boolean);
}

async function resolveComparisonEndpoint(repoPath, target, value, includeLocalChanges, allowWorking) {
  const key = value || (allowWorking ? "current" : "diff-head");
  if (key === "working" || (key === "current" && includeLocalChanges)) {
    if (!allowWorking) {
      const error = new Error("the working tree can only be the second comparison endpoint");
      error.status = 422;
      throw error;
    }
    return { key, working: true, revision: null, hash: null };
  }
  let revision;
  if (key === "diff-head") revision = target;
  else if (key === "current" || key === "current-head") revision = "HEAD";
  else if (key === "merge-base") revision = await git(["merge-base", target, "HEAD"], repoPath);
  else if (/^[0-9a-f]{7,40}$/i.test(key)) revision = key;
  else {
    const error = new Error("invalid comparison endpoint");
    error.status = 422;
    throw error;
  }
  const hash = await gitOrNull(["rev-parse", "--verify", `${revision}^{commit}`], repoPath);
  if (!hash) {
    const error = new Error(`comparison endpoint not found: ${key}`);
    error.status = 422;
    throw error;
  }
  return { key, working: false, revision: hash, hash };
}

async function resolveComparison(repoPath, target, fromValue, toValue, includeLocalChanges) {
  const [from, to] = await Promise.all([
    resolveComparisonEndpoint(repoPath, target, fromValue, includeLocalChanges, false),
    resolveComparisonEndpoint(repoPath, target, toValue, includeLocalChanges, true)
  ]);
  return { from, to };
}

function gitDiffEndpoints(comparison) {
  return comparison.to.working
    ? [comparison.from.revision]
    : [comparison.from.revision, comparison.to.revision];
}

function parseCommitLog(output) {
  if (!output) return [];
  return output.split("\0").filter(Boolean).map((record) => {
    const [hash, parents, author, authoredAt, subject] = record.split("\x1f");
    return {
      hash,
      parents: parents ? parents.split(" ") : [],
      author,
      authoredAt,
      subject
    };
  });
}

function git(args, cwd) {
  return new Promise((resolvePromise, reject) => {
    const child = spawn("git", args, { cwd, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => {
      stdout += chunk;
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk;
    });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code === 0) {
        resolvePromise(stdout.trimEnd());
      } else {
        const error = new Error(stderr.trim() || `git ${args.join(" ")} failed`);
        error.status = 400;
        reject(error);
      }
    });
  });
}

function gitWithInput(args, cwd, input) {
  return new Promise((resolvePromise, reject) => {
    const child = spawn("git", args, { cwd, stdio: ["pipe", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => {
      stdout += chunk;
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk;
    });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code === 0) {
        resolvePromise(stdout.trimEnd());
      } else {
        const error = new Error(stderr.trim() || `git ${args.join(" ")} failed`);
        error.status = 400;
        reject(error);
      }
    });
    child.stdin.end(input);
  });
}

async function gitOrNull(args, cwd) {
  try {
    return await git(args, cwd);
  } catch {
    return null;
  }
}

function json(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "content-length": Buffer.byteLength(body)
  });
  res.end(body);
}

async function readBody(req) {
  let body = "";
  for await (const chunk of req) body += chunk;
  return body ? JSON.parse(body) : {};
}

function parseNameStatus(output) {
  if (!output.trim()) return [];
  return output.split("\n").map((line) => {
    const parts = line.split("\t");
    const rawStatus = parts[0];
    const status = rawStatus[0];
    if (status === "R" || status === "C") {
      return {
        status,
        score: rawStatus.slice(1),
        oldPath: parts[1],
        path: parts[2]
      };
    }
    return { status, path: parts[1] };
  });
}

function parseNumstat(output) {
  const stats = new Map();
  if (!output.trim()) return stats;
  for (const line of output.split("\n")) {
    const [added, deleted, ...paths] = line.split("\t");
    const path = paths.at(-1);
    stats.set(path, {
      added: added === "-" ? null : Number(added),
      deleted: deleted === "-" ? null : Number(deleted)
    });
  }
  return stats;
}

function parseDiffTreeBlocks(output) {
  const blocks = new Map();
  let hash = null;
  let lines = [];

  function storeBlock() {
    if (hash && !blocks.has(hash)) blocks.set(hash, lines.join("\n"));
  }

  for (const line of output.split("\n")) {
    if (/^[0-9a-f]{40}$/i.test(line)) {
      storeBlock();
      hash = line;
      lines = [];
    } else if (hash) {
      lines.push(line);
    }
  }
  storeBlock();
  return blocks;
}

function parsePorcelainStatus(output) {
  const files = [];
  if (!output) return files;
  const parts = output.split("\0").filter(Boolean);
  for (let index = 0; index < parts.length; index += 1) {
    const entry = parts[index];
    const code = entry.slice(0, 2);
    if (code === "!!") continue;
    const path = entry.slice(3);
    if (code[0] === "R" || code[0] === "C") index += 1;
    files.push({
      path,
      status: code === "??" ? "A" : code.includes("D") ? "D" : "M",
      localStatus: code
    });
  }
  return files;
}

function mergeDiffFiles({ branchNameStatus, branchNumstat, fullNameStatus, fullNumstat, localFiles, includeLocalChanges }) {
  const branchFiles = parseNameStatus(branchNameStatus);
  const branchStats = parseNumstat(branchNumstat);
  const fullFiles = parseNameStatus(fullNameStatus || branchNameStatus);
  const fullStats = parseNumstat(fullNumstat || branchNumstat);
  const localByPath = new Map(localFiles.map((file) => [file.path, file]));
  const branchPaths = new Set(branchFiles.map((file) => file.path));
  const filesByPath = new Map();

  if (includeLocalChanges) {
    for (const file of fullFiles) {
      filesByPath.set(file.path, {
        ...file,
        ...(fullStats.get(file.path) || { added: 0, deleted: 0 }),
        localChange: localByPath.has(file.path),
        localOnly: !branchPaths.has(file.path) && localByPath.has(file.path),
        localStatus: localByPath.get(file.path)?.localStatus || ""
      });
    }

    for (const local of localFiles) {
      if (local.localStatus !== "??") continue;
      if (filesByPath.has(local.path)) continue;
      filesByPath.set(local.path, {
        status: local.status,
        path: local.path,
        added: 0,
        deleted: 0,
        localChange: true,
        localOnly: true,
        localStatus: local.localStatus
      });
    }

    return [...filesByPath.values()];
  }

  for (const file of branchFiles) {
    filesByPath.set(file.path, {
      ...file,
      ...(branchStats.get(file.path) || { added: 0, deleted: 0 }),
      localChange: localByPath.has(file.path),
      localOnly: false,
      localStatus: localByPath.get(file.path)?.localStatus || ""
    });
  }

  return [...filesByPath.values()];
}

function countLines(text) {
  if (!text) return 0;
  return text.endsWith("\n") ? text.split("\n").length - 1 : text.split("\n").length;
}

function isBinaryBuffer(buffer) {
  return buffer.includes(0);
}

function addedRowsFromText(text) {
  const lines = text.endsWith("\n") ? text.slice(0, -1).split("\n") : text.split("\n");
  return lines.map((line, index) => ({
    type: "add",
    leftNumber: "",
    leftText: "",
    rightNumber: index + 1,
    rightText: line
  }));
}

async function blobLineCount(repoPath, revision, path) {
  if (!path) return 0;
  const output = await gitOrNull(["show", `${revision}:${path}`], repoPath);
  return countLines(output);
}

async function workingTreeLineCount(repoPath, path) {
  try {
    return countLines(await readFile(join(repoPath, path), "utf8"));
  } catch {
    return 0;
  }
}

function splitFileLines(text) {
  if (!text) return [];
  return text.endsWith("\n") ? text.slice(0, -1).split("\n") : text.split("\n");
}

function joinFileLines(lines) {
  return lines.length ? `${lines.join("\n")}\n` : "";
}

function safeRepoPath(repoPath, path) {
  const fullPath = normalize(join(repoPath, path));
  const relativePath = relative(repoPath, fullPath);
  if (relativePath.startsWith("..") || relativePath === "" || relativePath.startsWith("/")) {
    const error = new Error("path escapes repository");
    error.status = 400;
    throw error;
  }
  return fullPath;
}

async function restoreHunkFromRows(repoPath, source, path, rows) {
  const fullPath = safeRepoPath(repoPath, path);
  const sourceExists = await gitOrNull(["cat-file", "-e", `${source}:${path}`], repoPath) != null;
  const worktreeText = await readFile(fullPath, "utf8").catch(() => "");
  const worktreeLines = splitFileLines(worktreeText);
  const sourceLines = rows.filter((row) => Number.isInteger(row.leftNumber)).map((row) => row.leftText || "");
  const rightNumbers = rows.filter((row) => Number.isInteger(row.rightNumber)).map((row) => row.rightNumber);
  const rightStart = rightNumbers.length ? Math.min(...rightNumbers) - 1 : insertionIndexForDeletedRows(rows);
  const deleteCount = rightNumbers.length ? Math.max(...rightNumbers) - Math.min(...rightNumbers) + 1 : 0;
  const nextLines = worktreeLines.slice();
  nextLines.splice(Math.max(0, rightStart), deleteCount, ...sourceLines);
  if (!sourceExists && nextLines.length === 0) {
    const removedFromIndex = await gitOrNull(["rm", "--quiet", "--force", "--", path], repoPath);
    if (removedFromIndex == null) await rm(fullPath, { force: true, recursive: true });
    return;
  }
  await writeFile(fullPath, joinFileLines(nextLines), "utf8");
  await git(["add", "--", path], repoPath);
}

function insertionIndexForDeletedRows(rows) {
  const firstLeft = rows.find((row) => Number.isInteger(row.leftNumber))?.leftNumber;
  return Math.max(0, (firstLeft || 1) - 1);
}

function parseWorktrees(output) {
  const worktrees = [];
  let current = null;
  for (const line of output.split("\n")) {
    if (line.startsWith("worktree ")) {
      current = { path: line.slice("worktree ".length), branch: "", head: "" };
      worktrees.push(current);
    } else if (current && line.startsWith("HEAD ")) {
      current.head = line.slice("HEAD ".length);
    } else if (current && line.startsWith("branch refs/heads/")) {
      current.branch = line.slice("branch refs/heads/".length);
    } else if (current && line === "bare") {
      current.bare = true;
    }
  }
  return worktrees.filter((worktree) => !worktree.bare);
}

function pairChangedLines(rows) {
  const paired = [];
  for (let index = 0; index < rows.length; index += 1) {
    const row = rows[index];
    if (row.type !== "delete") {
      paired.push(row);
      continue;
    }

    const deletes = [];
    while (rows[index]?.type === "delete") {
      deletes.push(rows[index]);
      index += 1;
    }

    const adds = [];
    while (rows[index]?.type === "add") {
      adds.push(rows[index]);
      index += 1;
    }
    index -= 1;

    if (!adds.length) {
      paired.push(...deletes);
      continue;
    }

    const count = Math.max(deletes.length, adds.length);
    for (let offset = 0; offset < count; offset += 1) {
      const left = deletes[offset];
      const right = adds[offset];
      if (left && right) {
        paired.push({
          type: "modify",
          leftNumber: left.leftNumber,
          leftText: left.leftText,
          rightNumber: right.rightNumber,
          rightText: right.rightText
        });
      } else if (left) {
        paired.push(left);
      } else {
        paired.push(right);
      }
    }
  }
  return paired;
}

function parseUnifiedDiff(diffText) {
  const rows = [];
  let leftLine = 0;
  let rightLine = 0;
  for (const line of diffText.split("\n")) {
    if (line.startsWith("@@")) {
      const match = /@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(line);
      if (match) {
        leftLine = Number(match[1]);
        rightLine = Number(match[2]);
      }
      rows.push({ type: "hunk", text: line });
    } else if (line.startsWith("---") || line.startsWith("+++") || line.startsWith("diff --git") || line.startsWith("index ") || line.startsWith("new file") || line.startsWith("deleted file") || line.startsWith("similarity ") || line.startsWith("rename ")) {
      rows.push({ type: "meta", text: line });
    } else if (line.startsWith("-")) {
      rows.push({ type: "delete", leftNumber: leftLine++, leftText: line.slice(1), rightNumber: "", rightText: "" });
    } else if (line.startsWith("+")) {
      rows.push({ type: "add", leftNumber: "", leftText: "", rightNumber: rightLine++, rightText: line.slice(1) });
    } else if (line.startsWith("\\")) {
      rows.push({ type: "meta", text: line });
    } else {
      const text = line.startsWith(" ") ? line.slice(1) : line;
      rows.push({ type: "context", leftNumber: leftLine++, leftText: text, rightNumber: rightLine++, rightText: text });
    }
  }
  return pairChangedLines(rows);
}

async function repoInfo(repoPath, syncBranches = null) {
  const [root, current, branchesRaw] = await Promise.all([
    git(["rev-parse", "--show-toplevel"], repoPath),
    git(["branch", "--show-current"], repoPath),
    git(["for-each-ref", "--sort=-committerdate", "--format=%(refname:short)%00%(committerdate:iso8601-strict)", "refs/heads"], repoPath)
  ]);
  const localBranchDetails = branchesRaw
    ? branchesRaw.split("\n").filter(Boolean).map((line) => {
        const [name, updatedAt] = line.split("\0");
        return { name, updatedAt, isCurrent: name === current };
      })
    : [];
  const visibleBranches = syncBranches === true ? null : new Set(syncBranches || []);
  const branchDetails = await Promise.all(localBranchDetails.map(async (branch) => {
    if (visibleBranches && !visibleBranches.has(branch.name)) return branch;
    const remote = `origin/${branch.name}`;
    const remoteRef = `refs/remotes/${remote}`;
    const remoteExists = await gitOrNull(["show-ref", "--verify", "--quiet", remoteRef], repoPath) != null;
    if (!remoteExists) {
      return {
        ...branch,
        originSync: { status: "missing", remote, ahead: 0, behind: 0 }
      };
    }
    const counts = await git(["rev-list", "--left-right", "--count", `${branch.name}...${remoteRef}`], repoPath);
    const [ahead, behind] = counts.trim().split(/\s+/).map(Number);
    return {
      ...branch,
      originSync: {
        status: ahead === 0 && behind === 0 ? "synced" : "out-of-sync",
        remote,
        ahead,
        behind
      }
    };
  }));
  return {
    root,
    currentBranch: current,
    branches: branchDetails.map((branch) => branch.name),
    branchDetails
  };
}

async function routeApi(req, res, pathname) {
  const settings = await loadSettings();
  if (pathname === "/api/settings" && req.method === "GET") {
    return json(res, 200, settings);
  }
  if (pathname === "/api/settings" && req.method === "PATCH") {
    const patch = await readBody(req);
    let next = { ...settings, ...patch };
    if (Object.hasOwn(patch, "autoRefreshSeconds")) {
      next.autoRefreshSeconds = normalizeRefreshSeconds(patch.autoRefreshSeconds);
    }
    if (patch.repoPath && patch.repoPath !== settings.repoPath) {
      const info = await repoInfo(patch.repoPath);
      next = {
        ...next,
        compareBranch: compareBranchForRepo(info, settings.compareBranch),
        comparisonFrom: "diff-head",
        comparisonTo: "current",
        selectedPath: null,
        expandedPaths: null
      };
    } else if (patch.compareBranch && patch.compareBranch !== settings.compareBranch) {
      next.comparisonFrom = "diff-head";
      next.comparisonTo = "current";
    }
    await saveSettings(next);
    return json(res, 200, next);
  }
  if (pathname === "/api/repo" && req.method === "GET") {
    const info = await repoInfo(settings.repoPath);
    const compareBranch = compareBranchForRepo(info, settings.compareBranch);
    const normalizedSettings = compareBranch === settings.compareBranch
      ? settings
      : { ...settings, compareBranch, comparisonFrom: "diff-head", comparisonTo: "current" };
    if (normalizedSettings !== settings) await saveSettings(normalizedSettings);
    return json(res, 200, { ...info, settings: normalizedSettings });
  }
  if (pathname === "/api/branch-sync" && req.method === "GET") {
    const url = new URL(req.url, `http://${req.headers.host}`);
    const branches = url.searchParams.getAll("branch").filter(Boolean);
    const info = await repoInfo(settings.repoPath, branches.length ? branches : true);
    return json(res, 200, {
      root: info.root,
      branches: info.branchDetails.map(({ name, originSync }) => ({ name, originSync }))
    });
  }
  if (pathname === "/api/repos" && req.method === "GET") {
    const repos = await Promise.all(repoChoices(settings).map(async (repo) => ({
      ...repo,
      active: repo.path === settings.repoPath,
      available: (await gitOrNull(["rev-parse", "--show-toplevel"], repo.path)) != null
    })));
    return json(res, 200, { repos, activePath: settings.repoPath });
  }
  if (pathname === "/api/worktrees" && req.method === "GET") {
    const root = await git(["rev-parse", "--show-toplevel"], settings.repoPath);
    const output = await git(["worktree", "list", "--porcelain"], root);
    return json(res, 200, { worktrees: parseWorktrees(output), activePath: settings.repoPath });
  }
  if (pathname === "/api/checkout" && req.method === "POST") {
    const { branch } = await readBody(req);
    if (!branch) return json(res, 422, { error: "branch is required" });
    const root = await git(["rev-parse", "--show-toplevel"], settings.repoPath);
    const worktrees = parseWorktrees(await git(["worktree", "list", "--porcelain"], root));
    const existing = worktrees.find((worktree) => worktree.branch === branch);
    if (existing && existing.path !== settings.repoPath) {
      const nextSettings = {
        ...settings,
        repoPath: existing.path,
        comparisonFrom: "diff-head",
        comparisonTo: "current",
        selectedPath: null,
        expandedPaths: null
      };
      await saveSettings(nextSettings);
      return json(res, 200, { ...(await repoInfo(existing.path)), settings: nextSettings, switchedWorktree: true });
    }
    await git(["checkout", branch], settings.repoPath);
    const nextSettings = { ...settings, comparisonFrom: "diff-head", comparisonTo: "current" };
    await saveSettings(nextSettings);
    return json(res, 200, { ...(await repoInfo(settings.repoPath)), settings: nextSettings });
  }
  if (pathname === "/api/commit-graph" && req.method === "GET") {
    const url = new URL(req.url, `http://${req.headers.host}`);
    const target = url.searchParams.get("target") || settings.compareBranch;
    const [currentHead, diffHead, mergeBase, logOutput, statusOutput] = await Promise.all([
      git(["rev-parse", "HEAD"], settings.repoPath),
      git(["rev-parse", target], settings.repoPath),
      gitOrNull(["merge-base", "HEAD", target], settings.repoPath),
      git([
        "log",
        "--topo-order",
        "--date-order",
        "--max-count=250",
        "-z",
        "--format=%H%x1f%P%x1f%an%x1f%aI%x1f%s",
        "HEAD",
        target
      ], settings.repoPath),
      git(["status", "--porcelain=v1", "--untracked-files=all"], settings.repoPath)
    ]);
    const commits = parseCommitLog(logOutput);
    const mergeBaseIndex = mergeBase ? commits.findIndex((commit) => commit.hash === mergeBase) : -1;
    const visibleCommits = mergeBaseIndex >= 0 ? commits.slice(0, mergeBaseIndex + 21) : commits;
    return json(res, 200, {
      currentBranch: (await git(["branch", "--show-current"], settings.repoPath)) || "HEAD",
      diffBranch: target,
      currentHead,
      diffHead,
      mergeBase,
      workingChanges: Boolean(statusOutput),
      commits: visibleCommits
    });
  }
  if (pathname === "/api/commit-diffs" && req.method === "POST") {
    const { target = settings.compareBranch, comparisons } = await readBody(req);
    if (!Array.isArray(comparisons) || comparisons.length > 250) {
      return json(res, 422, { error: "comparisons must be an array of at most 250 commit pairs" });
    }
    if (comparisons.some(({ from, to }) => (
      !/^[0-9a-f]{40}$/i.test(from) || !/^[0-9a-f]{40}$/i.test(to)
    ))) {
      return json(res, 422, { error: "comparison commits must be full hashes" });
    }
    const ignoreArgs = diffIgnoreArgs(settings);
    const input = comparisons.map(({ to }) => to).join("\n") + "\n";
    const [nameStatusOutput, numstatOutput] = await Promise.all([
      gitWithInput(["diff-tree", "--stdin", "-r", "-m", "-M", "--name-status", ...ignoreArgs], settings.repoPath, input),
      gitWithInput(["diff-tree", "--stdin", "-r", "-m", "-M", "--numstat", ...ignoreArgs], settings.repoPath, input)
    ]);
    const nameStatusByHash = parseDiffTreeBlocks(nameStatusOutput);
    const numstatByHash = parseDiffTreeBlocks(numstatOutput);
    const results = comparisons.map(({ from, to }) => ({
      from,
      to,
      diff: {
        target,
        includeLocalChanges: false,
        files: mergeDiffFiles({
          branchNameStatus: nameStatusByHash.get(to) || "",
          branchNumstat: numstatByHash.get(to) || "",
          localFiles: [],
          includeLocalChanges: false
        })
      }
    }));
    return json(res, 200, { comparisons: results });
  }
  if (pathname === "/api/get-from-branch" && req.method === "POST") {
    const { paths, source: sourceValue } = await readBody(req);
    if (!Array.isArray(paths) || !paths.length) return json(res, 422, { error: "paths are required" });
    const sourceEndpoint = await resolveComparisonEndpoint(
      settings.repoPath,
      settings.compareBranch,
      sourceValue || settings.comparisonFrom || "diff-head",
      settings.includeLocalChanges !== false,
      false
    );
    const source = sourceEndpoint.revision;
    const restored = [];
    for (const path of paths) {
      safeRepoPath(settings.repoPath, path);
      const existsOnSource = await gitOrNull(["cat-file", "-e", `${source}:${path}`], settings.repoPath);
      if (existsOnSource == null) {
        const removedFromIndex = await gitOrNull(["rm", "--quiet", "--force", "--", path], settings.repoPath);
        if (removedFromIndex == null) await rm(safeRepoPath(settings.repoPath, path), { force: true, recursive: true });
      } else {
        await git(["restore", `--source=${source}`, "--staged", "--worktree", "--", path], settings.repoPath);
      }
      restored.push(path);
    }
    return json(res, 200, { source, restored });
  }
  if (pathname === "/api/get-hunk-from-branch" && req.method === "POST") {
    const { path, rows, source: sourceValue } = await readBody(req);
    if (!path || !Array.isArray(rows) || !rows.length) return json(res, 422, { error: "path and rows are required" });
    const sourceEndpoint = await resolveComparisonEndpoint(
      settings.repoPath,
      settings.compareBranch,
      sourceValue || settings.comparisonFrom || "diff-head",
      settings.includeLocalChanges !== false,
      false
    );
    const source = sourceEndpoint.revision;
    await restoreHunkFromRows(settings.repoPath, source, path, rows);
    return json(res, 200, { source, restored: path });
  }
  if (pathname === "/api/diff" && req.method === "GET") {
    const url = new URL(req.url, `http://${req.headers.host}`);
    const target = url.searchParams.get("target") || settings.compareBranch;
    const fromValue = url.searchParams.get("from") || settings.comparisonFrom || "diff-head";
    const toValue = url.searchParams.get("to") || settings.comparisonTo || "current";
    const includeLocalChanges = settings.includeLocalChanges !== false;
    const ignoreArgs = diffIgnoreArgs(settings);
    const comparison = await resolveComparison(settings.repoPath, target, fromValue, toValue, includeLocalChanges);
    const diffEndpoints = gitDiffEndpoints(comparison);
    const includeWorking = comparison.to.working;
    const [branchNameStatus, branchNumstat, localStatus, fullNameStatus, fullNumstat] = await Promise.all([
      git(["diff", "--name-status", "-M", ...ignoreArgs, comparison.from.revision, comparison.to.working ? "HEAD" : comparison.to.revision], settings.repoPath),
      git(["diff", "--numstat", "-M", ...ignoreArgs, comparison.from.revision, comparison.to.working ? "HEAD" : comparison.to.revision], settings.repoPath),
      includeWorking ? git(["status", "--porcelain=v1", "--untracked-files=all", "-z"], settings.repoPath) : Promise.resolve(""),
      includeWorking ? git(["diff", "--name-status", "-M", ...ignoreArgs, ...diffEndpoints], settings.repoPath) : Promise.resolve(""),
      includeWorking ? git(["diff", "--numstat", "-M", ...ignoreArgs, ...diffEndpoints], settings.repoPath) : Promise.resolve("")
    ]);
    const files = mergeDiffFiles({
      branchNameStatus,
      branchNumstat,
      fullNameStatus,
      fullNumstat,
      localFiles: parsePorcelainStatus(localStatus),
      includeLocalChanges: includeWorking
    });
    await Promise.all(files.map(async (file) => {
      if (file.localOnly && file.localStatus === "??" && file.added === 0 && file.deleted === 0) {
        file.added = await workingTreeLineCount(settings.repoPath, file.path);
      }
    }));
    return json(res, 200, { target, includeLocalChanges: includeWorking, comparison, files });
  }
  if (pathname === "/api/file-diff" && req.method === "GET") {
    const url = new URL(req.url, `http://${req.headers.host}`);
    const target = url.searchParams.get("target") || settings.compareBranch;
    const fromValue = url.searchParams.get("from") || settings.comparisonFrom || "diff-head";
    const toValue = url.searchParams.get("to") || settings.comparisonTo || "current";
    const filePath = url.searchParams.get("path");
    const oldPath = url.searchParams.get("oldPath");
    const force = url.searchParams.get("force") === "1";
    const includeLocalChanges = settings.includeLocalChanges !== false;
    if (!filePath) return json(res, 422, { error: "path is required" });
    const pathspec = oldPath ? [oldPath, filePath] : [filePath];
    const comparison = await resolveComparison(settings.repoPath, target, fromValue, toValue, includeLocalChanges);
    const includeWorking = comparison.to.working;
    const diffEndpoints = gitDiffEndpoints(comparison);
    const ignoreArgs = diffIgnoreArgs(settings);
    const localFiles = includeWorking
      ? parsePorcelainStatus(await git(["status", "--porcelain=v1", "--untracked-files=all", "-z", "--", filePath], settings.repoPath))
      : [];
    const isUntracked = localFiles.some((file) => file.path === filePath && file.localStatus === "??");
    if (isUntracked) {
      const buffer = await readFile(safeRepoPath(settings.repoPath, filePath));
      if (isBinaryBuffer(buffer)) return json(res, 200, { target, path: filePath, binary: true, rows: [] });
      const text = buffer.toString("utf8");
      const lineCount = countLines(text);
      if (!force && lineCount > fullDiffLineLimit) {
        return json(res, 200, { target, path: filePath, tooLarge: true, lineCount, lineLimit: fullDiffLineLimit, rows: [] });
      }
      return json(res, 200, { target, path: filePath, lineCount, rows: addedRowsFromText(text), raw: text });
    }
    const numstat = await git(["diff", "--numstat", "-M", ...ignoreArgs, ...diffEndpoints, "--", ...pathspec], settings.repoPath);
    const stats = parseNumstat(numstat).get(filePath);
    if (stats && stats.added == null && stats.deleted == null) {
      return json(res, 200, { target, path: filePath, oldPath, binary: true, rows: [] });
    }
    const [leftLines, rightLines] = await Promise.all([
      blobLineCount(settings.repoPath, comparison.from.revision, oldPath || filePath),
      includeWorking ? workingTreeLineCount(settings.repoPath, filePath) : blobLineCount(settings.repoPath, comparison.to.revision, filePath)
    ]);
    const lineCount = Math.max(leftLines, rightLines);
    if (!force && lineCount > fullDiffLineLimit) {
      return json(res, 200, {
        target,
        path: filePath,
        oldPath,
        tooLarge: true,
        lineCount,
        lineLimit: fullDiffLineLimit,
        rows: []
      });
    }
    const contextLines = Math.max(lineCount, fullDiffLineLimit);
    const output = await git(["diff", "--find-renames", ...ignoreArgs, `--unified=${contextLines}`, ...diffEndpoints, "--", ...pathspec], settings.repoPath);
    return json(res, 200, { target, path: filePath, oldPath, lineCount, comparison, rows: parseUnifiedDiff(output), raw: output });
  }
  return false;
}

async function serveStatic(req, res, pathname) {
  const requested = pathname === "/" ? "/index.html" : pathname;
  const filePath = normalize(join(publicDir, requested));
  if (!filePath.startsWith(publicDir)) return json(res, 403, { error: "forbidden" });
  try {
    const info = await stat(filePath);
    if (!info.isFile()) return json(res, 404, { error: "not found" });
    res.writeHead(200, { "content-type": mimeTypes[extname(filePath)] || "application/octet-stream" });
    createReadStream(filePath).pipe(res);
  } catch {
    json(res, 404, { error: "not found" });
  }
}

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host}`);
    if (url.pathname.startsWith("/api/")) {
      const handled = await routeApi(req, res, url.pathname);
      if (handled === false) json(res, 404, { error: "not found" });
      return;
    }
    await serveStatic(req, res, url.pathname);
  } catch (error) {
    json(res, error.status || 500, { error: error.message });
  }
});

server.listen(port, host, () => {
  console.log(`Branch Diff Skeleton: http://${host}:${port}`);
});
