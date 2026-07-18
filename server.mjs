import { createServer } from "node:http";
import { readFile, writeFile, mkdir, stat } from "node:fs/promises";
import { createReadStream } from "node:fs";
import { extname, join, normalize } from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const rootDir = fileURLToPath(new URL(".", import.meta.url));
const publicDir = join(rootDir, "public");
const configDir = join(rootDir, "config");
const settingsPath = join(configDir, "settings.json");
const defaultRepoPath = join(rootDir, "test-fixtures", "repo-feature-ui");
const port = Number(process.env.PORT || 5173);
const host = process.env.HOST || "127.0.0.1";
const fullDiffLineLimit = 2500;

const defaultSettings = {
  repoPath: defaultRepoPath,
  compareBranch: "main",
  fileView: "tree",
  selectedPath: null,
  expandedPaths: [],
  showUnchangedContext: true,
  autoHideUnchanged: false,
  sidebarWidth: 330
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

function countLines(text) {
  if (!text) return 0;
  return text.endsWith("\n") ? text.split("\n").length - 1 : text.split("\n").length;
}

async function blobLineCount(repoPath, revision, path) {
  if (!path) return 0;
  const output = await gitOrNull(["show", `${revision}:${path}`], repoPath);
  return countLines(output);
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

async function repoInfo(repoPath) {
  const [root, current, branchesRaw] = await Promise.all([
    git(["rev-parse", "--show-toplevel"], repoPath),
    git(["branch", "--show-current"], repoPath),
    git(["for-each-ref", "--sort=-committerdate", "--format=%(refname:short)%00%(committerdate:iso8601-strict)", "refs/heads"], repoPath)
  ]);
  const branchDetails = branchesRaw
    ? branchesRaw.split("\n").filter(Boolean).map((line) => {
        const [name, updatedAt] = line.split("\0");
        return { name, updatedAt, isCurrent: name === current };
      })
    : [];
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
    const next = { ...settings, ...patch };
    await saveSettings(next);
    return json(res, 200, next);
  }
  if (pathname === "/api/repo" && req.method === "GET") {
    const info = await repoInfo(settings.repoPath);
    return json(res, 200, { ...info, settings });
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
        selectedPath: null,
        expandedPaths: []
      };
      await saveSettings(nextSettings);
      return json(res, 200, { ...(await repoInfo(existing.path)), settings: nextSettings, switchedWorktree: true });
    }
    await git(["checkout", branch], settings.repoPath);
    return json(res, 200, { ...(await repoInfo(settings.repoPath)), settings });
  }
  if (pathname === "/api/diff" && req.method === "GET") {
    const url = new URL(req.url, `http://${req.headers.host}`);
    const target = url.searchParams.get("target") || settings.compareBranch;
    const [nameStatus, numstat] = await Promise.all([
      git(["diff", "--name-status", "-M", `${target}..HEAD`], settings.repoPath),
      git(["diff", "--numstat", "-M", `${target}..HEAD`], settings.repoPath)
    ]);
    const stats = parseNumstat(numstat);
    const files = parseNameStatus(nameStatus).map((file) => ({
      ...file,
      ...(stats.get(file.path) || { added: 0, deleted: 0 })
    }));
    return json(res, 200, { target, files });
  }
  if (pathname === "/api/file-diff" && req.method === "GET") {
    const url = new URL(req.url, `http://${req.headers.host}`);
    const target = url.searchParams.get("target") || settings.compareBranch;
    const filePath = url.searchParams.get("path");
    const oldPath = url.searchParams.get("oldPath");
    const force = url.searchParams.get("force") === "1";
    if (!filePath) return json(res, 422, { error: "path is required" });
    const pathspec = oldPath ? [oldPath, filePath] : [filePath];
    const numstat = await git(["diff", "--numstat", "-M", `${target}..HEAD`, "--", ...pathspec], settings.repoPath);
    const stats = parseNumstat(numstat).get(filePath);
    if (stats && stats.added == null && stats.deleted == null) {
      return json(res, 200, { target, path: filePath, oldPath, binary: true, rows: [] });
    }
    const [leftLines, rightLines] = await Promise.all([
      blobLineCount(settings.repoPath, target, oldPath || filePath),
      blobLineCount(settings.repoPath, "HEAD", filePath)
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
    const output = await git(["diff", "--find-renames", `--unified=${contextLines}`, `${target}..HEAD`, "--", ...pathspec], settings.repoPath);
    return json(res, 200, { target, path: filePath, oldPath, lineCount, rows: parseUnifiedDiff(output), raw: output });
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
