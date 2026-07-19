import { rm, mkdir, writeFile, appendFile } from "node:fs/promises";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const rootDir = fileURLToPath(new URL("..", import.meta.url));
const fixtureDir = join(rootDir, "test-fixtures");
const configDir = join(rootDir, "config");
const repoDir = join(fixtureDir, "repo");
const featureWorktree = join(fixtureDir, "repo-feature-ui");
const cleanupWorktree = join(fixtureDir, "repo-cleanup");

function run(args, cwd = repoDir) {
  const result = spawnSync("git", args, { cwd, encoding: "utf8" });
  if (result.status !== 0) {
    throw new Error(`git ${args.join(" ")} failed:\n${result.stderr}`);
  }
  return result.stdout.trim();
}

async function put(path, text) {
  const full = join(repoDir, path);
  await mkdir(dirname(full), { recursive: true });
  await writeFile(full, text, "utf8");
}

async function putBytes(path, bytes) {
  const full = join(repoDir, path);
  await mkdir(dirname(full), { recursive: true });
  await writeFile(full, bytes);
}

function longPythonModule(mode) {
  const lines = [
    "\"\"\"Large generated module for diff scrolling tests.\"\"\"",
    "",
    "SETTINGS = {",
    "    \"retry_limit\": 3,",
    `    \"execution_mode\": \"${mode === "feature" ? "interactive" : "passive"}\",`,
    "}",
    ""
  ];
  for (let index = 1; index <= 360; index += 1) {
    const multiplier = mode === "feature" && index === 174 ? 7 : 5;
    const label = mode === "feature" && index === 286 ? "feature-adjusted" : "stable";
    lines.push(`def generated_step_${String(index).padStart(3, "0")}(value):`);
    lines.push(`    baseline = value + ${index}`);
    lines.push(`    scaled = baseline * ${multiplier}`);
    lines.push(`    return {"step": ${index}, "label": "${label}", "value": scaled}`);
    lines.push("");
  }
  return `${lines.join("\n")}\n`;
}

function longTypescriptModule(mode) {
  const lines = [
    "export type WorkItem = {",
    "  id: string;",
    "  priority: number;",
    "  owner: string;",
    "};",
    "",
    "export const DEFAULT_QUEUE = {",
    `  strategy: "${mode === "feature" ? "weighted-fair" : "fifo"}",`,
    "  concurrency: 8,",
    "};",
    ""
  ];
  for (let index = 1; index <= 260; index += 1) {
    const timeout = mode === "feature" && index === 211 ? 9500 : 5000;
    lines.push(`export function planBatch${String(index).padStart(3, "0")}(item: WorkItem) {`);
    lines.push(`  const timeoutMs = ${timeout};`);
    lines.push(`  const shard = "${index % 2 === 0 ? "even" : "odd"}";`);
    lines.push("  return { item, shard, timeoutMs };");
    lines.push("}");
    lines.push("");
  }
  return `${lines.join("\n")}\n`;
}

function servicePythonModule(name, mode) {
  const lines = [
    `"""${name} service module used by fixture diffs."""`,
    "",
    "from dataclasses import dataclass",
    "",
    "@dataclass",
    "class RequestContext:",
    "    tenant: str",
    "    trace_id: str",
    ""
  ];
  for (let index = 1; index <= 120; index += 1) {
    const retry = mode === "feature" && index % 37 === 0 ? 4 : 2;
    const enabled = mode === "feature" && index % 41 === 0 ? "False" : "True";
    lines.push(`def ${name}_handler_${String(index).padStart(3, "0")}(ctx: RequestContext, payload):`);
    lines.push(`    retry_limit = ${retry}`);
    lines.push(`    enabled = ${enabled}`);
    lines.push(`    return {"handler": "${name}-${index}", "retry_limit": retry_limit, "enabled": enabled, "tenant": ctx.tenant}`);
    lines.push("");
  }
  return `${lines.join("\n")}\n`;
}

function yamlDeployment(name, mode) {
  const replicas = mode === "feature" ? 4 : 2;
  const imageTag = mode === "feature" ? "2026.07-feature" : "2026.07-base";
  const lines = [
    "apiVersion: apps/v1",
    "kind: Deployment",
    "metadata:",
    `  name: ${name}`,
    "spec:",
    `  replicas: ${replicas}`,
    "  selector:",
    "    matchLabels:",
    `      app: ${name}`,
    "  template:",
    "    metadata:",
    "      labels:",
    `        app: ${name}`,
    "    spec:",
    "      containers:",
    `        - name: ${name}`,
    `          image: example.test/${name}:${imageTag}`,
    "          env:"
  ];
  for (let index = 1; index <= 80; index += 1) {
    const value = mode === "feature" && index % 17 === 0 ? `feature-${index}` : `base-${index}`;
    lines.push(`            - name: SETTING_${String(index).padStart(3, "0")}`);
    lines.push(`              value: "${value}"`);
  }
  return `${lines.join("\n")}\n`;
}

function markdownRunbook(mode) {
  const lines = ["# Operations Runbook", ""];
  for (let index = 1; index <= 90; index += 1) {
    const escalation = mode === "feature" && index % 23 === 0 ? "Page the service owner and attach the diff report." : "Collect logs and continue observation.";
    lines.push(`## Check ${index}`);
    lines.push("");
    lines.push(`1. Validate subsystem ${index}.`);
    lines.push(`2. ${escalation}`);
    lines.push(`3. Record timestamp and incident id.`);
    lines.push("");
  }
  return `${lines.join("\n")}\n`;
}

function largeJsonConfig(mode) {
  const entries = [];
  for (let index = 1; index <= 160; index += 1) {
    entries.push({
      key: `feature-${String(index).padStart(3, "0")}`,
      enabled: mode === "feature" && index % 19 === 0 ? false : true,
      threshold: mode === "feature" && index % 29 === 0 ? index * 3 : index * 2,
      owner: index % 2 === 0 ? "platform" : "product"
    });
  }
  return `${JSON.stringify({ version: mode === "feature" ? 2 : 1, entries }, null, 2)}\n`;
}

function testMatrix(mode) {
  const lines = [
    "import pytest",
    "",
    "CASES = ["
  ];
  for (let index = 1; index <= 180; index += 1) {
    const expected = mode === "feature" && index % 31 === 0 ? "deferred" : "accepted";
    lines.push(`    ("case-${String(index).padStart(3, "0")}", "${expected}"),`);
  }
  lines.push("]", "", "@pytest.mark.parametrize(\"name, expected\", CASES)");
  lines.push("def test_generated_matrix(name, expected):");
  lines.push("    assert expected in {\"accepted\", \"deferred\"}");
  return `${lines.join("\n")}\n`;
}

function legacyModule() {
  const lines = ["# Legacy module intentionally deleted on feature branch.", ""];
  for (let index = 1; index <= 220; index += 1) {
    lines.push(`def legacy_adapter_${String(index).padStart(3, "0")}(value):`);
    lines.push(`    return "legacy-${index}-" + str(value)`);
    lines.push("");
  }
  return `${lines.join("\n")}\n`;
}

function oversizedModule(mode) {
  const lines = ["# Oversized generated fixture.", ""];
  for (let index = 1; index <= 3200; index += 1) {
    const value = mode === "feature" && index === 2400 ? "feature-over-limit" : "stable";
    lines.push(`ITEM_${String(index).padStart(4, "0")} = "${value}"`);
  }
  return `${lines.join("\n")}\n`;
}

async function main() {
  await rm(fixtureDir, { recursive: true, force: true });
  await mkdir(repoDir, { recursive: true });
  run(["init", "-b", "main"]);
  run(["config", "user.name", "Diff Fixture"]);
  run(["config", "user.email", "fixture@example.test"]);

  await put("README.md", "# Diff Fixture\n\nA synthetic repository for branch diff development.\n");
  await put("src/app.py", "def greet(name):\n    return f\"Hello, {name}!\"\n\nprint(greet(\"main\"))\n");
  await put("src/utils/math.py", "def add(left, right):\n    return left + right\n\n\ndef subtract(left, right):\n    return left - right\n");
  await put("web/index.html", "<main>\n  <h1>Fixture</h1>\n</main>\n");
  await put("docs/notes.md", "Initial notes.\n");
  await put("config/app.json", "{\n  \"name\": \"diff-fixture\",\n  \"mode\": \"passive\"\n}\n");
  await put("config/feature-matrix.json", largeJsonConfig("main"));
  await put("docs/runbooks/operations.md", markdownRunbook("main"));
  await put("infra/deployments/api.yaml", yamlDeployment("api", "main"));
  await put("infra/deployments/worker.yaml", yamlDeployment("worker", "main"));
  await put("src/services/billing/service.py", servicePythonModule("billing", "main"));
  await put("src/services/search/service.py", servicePythonModule("search", "main"));
  await put("src/services/legacy_adapter.py", legacyModule());
  await put("tests/generated/test_matrix.py", testMatrix("main"));
  await put("src/generated/long_workflow.py", longPythonModule("main"));
  await put("src/generated/oversized_report.py", oversizedModule("main"));
  await put("web/long_scheduler.ts", longTypescriptModule("main"));
  await putBytes("assets/logo.bin", Buffer.from([0, 1, 2, 3, 255, 0, 20, 40]));
  run(["add", "."]);
  run(["commit", "-m", "Initial fixture"]);

  run(["switch", "-c", "feature/ui-diff"]);
  await put("src/app.py", "from utils.math import add\n\n\ndef greet(name):\n    total = add(20, 22)\n    return f\"Hello, {name}! Total: {total}\"\n\nprint(greet(\"feature\"))\n");
  await put("src/theme.py", "PALETTE = {\n    \"accent\": \"blue\",\n    \"warning\": \"amber\",\n}\n");
  await put("web/index.html", "<main>\n  <h1>Fixture UI</h1>\n  <button>Compare branches</button>\n</main>\n");
  await put("config/app.json", "{\n  \"name\": \"diff-fixture\",\n  \"mode\": \"interactive\"\n}\n");
  await put("config/feature-matrix.json", largeJsonConfig("feature"));
  await put("docs/runbooks/operations.md", markdownRunbook("feature"));
  await put("infra/deployments/api.yaml", yamlDeployment("api", "feature"));
  await put("infra/deployments/worker.yaml", yamlDeployment("worker", "feature"));
  await put("src/services/billing/service.py", servicePythonModule("billing", "feature"));
  await put("src/services/search/service.py", servicePythonModule("search", "feature"));
  await put("src/services/notifications/service.py", servicePythonModule("notifications", "feature"));
  await put("tests/generated/test_matrix.py", testMatrix("feature"));
  await put("tests/services/test_notifications.py", "def test_notification_service_imports():\n    assert True\n");
  await put("src/generated/long_workflow.py", longPythonModule("feature"));
  await put("src/generated/oversized_report.py", oversizedModule("feature"));
  await put("web/long_scheduler.ts", longTypescriptModule("feature"));
  await putBytes("assets/logo.bin", Buffer.from([0, 1, 2, 3, 254, 0, 20, 41]));
  run(["mv", "docs/notes.md", "docs/project-notes.md"]);
  await appendFile(join(repoDir, "docs/project-notes.md"), "\nMoved while adding feature UI notes.\n", "utf8");
  run(["rm", "src/utils/math.py"]);
  run(["rm", "src/services/legacy_adapter.py"]);
  run(["add", "."]);
  run(["commit", "-m", "Add feature diff changes"]);

  run(["switch", "main"]);
  run(["switch", "-c", "cleanup/docs"]);
  await put("README.md", "# Diff Fixture\n\nDocumentation cleanup branch.\n");
  await put("docs/notes.md", "Initial notes.\n\nCleanup branch adds detail.\n");
  run(["add", "."]);
  run(["commit", "-m", "Clean up docs"]);

  run(["switch", "main"]);
  run(["worktree", "add", featureWorktree, "feature/ui-diff"]);
  run(["worktree", "add", cleanupWorktree, "cleanup/docs"]);
  await appendFile(join(featureWorktree, "web/index.html"), "\n<!-- local working-tree edit -->\n", "utf8");
  await mkdir(join(featureWorktree, "scratch"), { recursive: true });
  await writeFile(join(featureWorktree, "scratch/local-only.md"), "# Local only\n\nThis file is not committed.\n", "utf8");
  await mkdir(configDir, { recursive: true });
  await writeFile(join(configDir, "settings.json"), JSON.stringify({
    repoPath: featureWorktree,
    repoChoices: [
      { label: "Diff fixture", path: featureWorktree },
      { label: "ml-serve", path: "/Users/mk/altis/ml-serve" }
    ],
    compareBranch: "main",
    fileView: "tree",
    selectedPath: null,
    expandedPaths: null,
    showUnchangedContext: true,
    autoHideUnchanged: false,
    autoRefresh: false,
    showGitMeta: false,
    theme: "darcula",
    includeLocalChanges: true,
    ignoreWhitespace: false,
    ignoreLineEndings: false,
    ignoreBlankLines: false,
    swapDiffSides: false,
    sidebarWidth: 330
  }, null, 2) + "\n", "utf8");
  console.log(`Created fixture repo: ${repoDir}`);
  console.log(`Feature worktree: ${featureWorktree}`);
  console.log(`Cleanup worktree: ${cleanupWorktree}`);
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
