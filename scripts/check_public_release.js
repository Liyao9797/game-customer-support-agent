const fs = require("fs");
const path = require("path");

const root = path.resolve(__dirname, "..");
const privateTermsPath = path.join(root, ".public-release-private-terms");

const ignoredDirs = new Set([".git", ".venv", "node_modules", "__pycache__"]);
const ignoredFiles = new Set([
  ".public-release-private-terms",
  "docs/UX_ISSUE_TRACKER.xlsx",
  "scripts/check_public_release.js",
]);

const forbiddenRuntimeFilePatterns = [
  /(^|\/)\.env(?:\.|$)/,
  /\.(?:db|sqlite|sqlite3)(?:-(?:shm|wal))?$/i,
  /\.log$/i,
  /(^|\/)(?:backups?|logs?)(\/|$)/i,
];

const genericTextChecks = [
  { label: "absolute private path", pattern: /\/Users\/|file:\/\/|\/home\/[^/\s]+/i },
  { label: "Feishu webhook value", pattern: /https:\/\/open\.feishu\.cn\/open-apis\/bot\/v2\/hook\/[A-Za-z0-9_-]{8,}/i },
  { label: "Feishu app credential value", pattern: /\bcli_[A-Za-z0-9_-]{8,}\b/i },
  { label: "SSH target", pattern: /\bssh\s+(?:[^\s@]+@)?[^\s]+/i },
];

function walk(dir) {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  return entries.flatMap((entry) => {
    const fullPath = path.join(dir, entry.name);
    const relPath = path.relative(root, fullPath);
    if (entry.isDirectory()) {
      if (ignoredDirs.has(entry.name)) return [];
      return walk(fullPath);
    }
    if (ignoredFiles.has(relPath)) return [];
    return [relPath];
  });
}

function loadPrivateTerms() {
  if (!fs.existsSync(privateTermsPath)) return [];
  return fs
    .readFileSync(privateTermsPath, "utf8")
    .split(/\r?\n/)
    .map((term) => term.trim())
    .filter((term) => term && !term.startsWith("#"));
}

function isPublicIpv4(value) {
  const parts = value.split(".").map(Number);
  if (parts.length !== 4 || parts.some((part) => part < 0 || part > 255)) return false;
  if (parts[0] === 0 || parts[0] === 10 || parts[0] === 127) return false;
  if (parts[0] === 169 && parts[1] === 254) return false;
  if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return false;
  if (parts[0] === 192 && parts[1] === 168) return false;
  return true;
}

function containsNonExampleEmail(line) {
  const emails = line.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g) || [];
  return emails.some((email) => !/(?:example\.(?:com|org|net)|test\.invalid|users\.noreply\.github\.com)$/i.test(email));
}

const failures = [];
const privateTerms = loadPrivateTerms();

for (const relPath of walk(root)) {
  const allowedEnvironmentTemplate = relPath === ".env.example";
  if (!allowedEnvironmentTemplate && forbiddenRuntimeFilePatterns.some((pattern) => pattern.test(relPath))) {
    failures.push(`${relPath} is a forbidden runtime or private file`);
    continue;
  }

  const fullPath = path.join(root, relPath);
  const buffer = fs.readFileSync(fullPath);
  if (buffer.includes(0)) continue;

  const lines = buffer.toString("utf8").split(/\r?\n/);
  lines.forEach((line, index) => {
    for (const { label, pattern } of genericTextChecks) {
      if (pattern.test(line)) failures.push(`${relPath}:${index + 1} contains ${label}`);
    }

    if (containsNonExampleEmail(line)) {
      failures.push(`${relPath}:${index + 1} contains a non-example email`);
    }

    const ips = line.match(/(?:\d{1,3}\.){3}\d{1,3}/g) || [];
    const allowedLiveDemo = relPath === "README.md" && line.includes("Live Demo");
    if (!allowedLiveDemo && ips.some(isPublicIpv4)) {
      failures.push(`${relPath}:${index + 1} contains public server information`);
    }

    if (privateTerms.some((term) => line.toLocaleLowerCase().includes(term.toLocaleLowerCase()))) {
      failures.push(`${relPath}:${index + 1} contains a private release term`);
    }
  });
}

if (failures.length) {
  console.error("Public release check failed:");
  for (const failure of failures.slice(0, 80)) console.error(`- ${failure}`);
  if (failures.length > 80) console.error(`- ...and ${failures.length - 80} more`);
  process.exit(1);
}

console.log("Public release check passed");
