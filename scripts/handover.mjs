import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const root = new URL("../", import.meta.url);
const unknown = "unavailable";

function git(...args) {
  try {
    return execFileSync("git", ["--no-optional-locks", "--no-lazy-fetch",
      "-c", "core.fsmonitor=false", ...args], {
      cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"],
    }).trimEnd();
  } catch {
    return null;
  }
}

function safe(value) {
  if (!value) return unknown;
  const sensitive = /https?:|:\/\/|@|token|password|secret|api[_ -]?key|bearer|credential|authorization|private[_ -]?key|gh[pousr]_|sk_(live|test)_|[\w-]{28,}|\d{10}/i;
  if (sensitive.test(value) || /[\x00-\x1f\x7f-\x9f\u202a-\u202e]/.test(value)) {
    return "[redacted]";
  }
  return value;
}

function summary(status) {
  if (status === null) return unknown;
  if (!status) return "clean";
  let staged = 0, unstaged = 0, untracked = 0, conflicts = 0;
  for (const line of status.split("\n")) {
    const code = line.slice(0, 2);
    if (code === "??") untracked++;
    else if (code.includes("U") || code === "AA" || code === "DD") conflicts++;
    else {
      if (code[0] !== " ") staged++;
      if (code[1] !== " ") unstaged++;
    }
  }
  return `${staged} staged, ${unstaged} unstaged, ${untracked} untracked, ${conflicts} conflicts`;
}

let lines = [];
try {
  lines = readFileSync(new URL("docs/PROJECT_STATUS.md", root), "utf8").split(/\r?\n/);
} catch {
  // Git information remains useful without a status document.
}
function field(key) {
  const prefix = `**${key}** `;
  return safe(lines.find(line => line.startsWith(prefix))?.slice(prefix.length).trim());
}

const branch = git("branch", "--show-current");
console.log("Branch:", branch === "" ? "detached" : safe(branch));
console.log("Commit:", git("rev-parse", "--short", "--verify", "HEAD") || unknown);
console.log("Tree:", summary(git("status", "--porcelain=v1", "-uall", "--no-renames")));
console.log("Recent subjects:");
const subjects = git("log", "-3", "--format=%s", "--no-show-signature");
for (const subject of subjects?.split("\n") ?? []) console.log("-", safe(subject).slice(0, 100));
if (!subjects) console.log("-", unknown);
console.log("Sprint:", field("Sprint"));
console.log("Recorded verification (no tests run):", field("Verification"));
console.log("Blockers:", field("Blockers"));
console.log("Next:", field("Next"));
