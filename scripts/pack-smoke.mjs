import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const dir = mkdtempSync(join(tmpdir(), "citation-runs-"));
const npm = (args, cwd) =>
  execFileSync(process.execPath, [process.env.npm_execpath, ...args], {
    cwd,
    encoding: "utf8",
  });
try {
  const name = npm(
    ["pack", "--silent", "--pack-destination", dir],
    process.cwd(),
  )
    .trim()
    .split(/\r?\n/)
    .at(-1);
  writeFileSync(
    join(dir, "package.json"),
    JSON.stringify({ private: true, type: "module" }),
  );
  npm(
    [
      "install",
      "--offline",
      "--ignore-scripts",
      "--no-audit",
      "--no-fund",
      join(dir, name),
    ],
    dir,
  );
  const demo = JSON.parse(
    npm(["exec", "--offline", "--", "gemini-citation-runs", "demo"], dir),
  );
  assert.deepEqual(
    demo.parts[0].runs.map((r) => r.sourceIndices),
    [[], [0], [0, 1]],
  );
  execFileSync(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      "import {citationRuns} from 'gemini-citation-runs'; if (citationRuns({candidates:[{content:{parts:[]}}]}).parts.length) process.exit(1);",
    ],
    { cwd: dir },
  );
  console.log("Packaged CLI and ESM import passed.");
} finally {
  rmSync(dir, { recursive: true, force: true });
}
