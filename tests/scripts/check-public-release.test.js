const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");

const checkerPath = path.resolve(__dirname, "../../scripts/check_public_release.js");

test("public release check loads optional private terms", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "public-release-check-"));
  fs.mkdirSync(path.join(root, "scripts"));
  fs.copyFileSync(checkerPath, path.join(root, "scripts/check_public_release.js"));

  const privateTerm = ["private", "brand"].join("-");
  fs.writeFileSync(path.join(root, ".public-release-private-terms"), `${privateTerm}\n`);
  fs.writeFileSync(path.join(root, "README.md"), `Demo for ${privateTerm}\n`);

  assert.throws(
    () => execFileSync(process.execPath, [path.join(root, "scripts/check_public_release.js")], { stdio: "pipe" }),
    (error) => {
      assert.match(error.stderr.toString(), /private release term/);
      return true;
    },
  );
});

test("public release check allows the environment template", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "public-release-check-"));
  fs.mkdirSync(path.join(root, "scripts"));
  fs.copyFileSync(checkerPath, path.join(root, "scripts/check_public_release.js"));
  fs.writeFileSync(path.join(root, ".env.example"), "APP_BASE_URL=<DEMO_URL>\n");

  const output = execFileSync(process.execPath, [path.join(root, "scripts/check_public_release.js")], {
    encoding: "utf8",
  });

  assert.match(output, /Public release check passed/);
});
