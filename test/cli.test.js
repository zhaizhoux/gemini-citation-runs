import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import test from "node:test";

const path = fileURLToPath(new URL("../bin/cli.js", import.meta.url));
const file = fileURLToPath(
  new URL("../examples/repeated.json", import.meta.url),
);
function run(args, input) {
  return spawnSync(process.execPath, [path, ...args], {
    input,
    encoding: "utf8",
  });
}
test("file and built-in demo produce identical complete results", () => {
  const fromFile = run([file]),
    demo = run(["demo"]);
  assert.equal(fromFile.status, 0);
  assert.equal(demo.status, 0);
  assert.equal(fromFile.stdout, demo.stdout);
  assert.equal(JSON.parse(demo.stdout).parts[0].runs[2].start, 5);
});
test("stdin preserves partial results and exits 1", () => {
  const data = {
    candidates: [
      {
        content: { parts: [{ text: "x" }] },
        groundingMetadata: { groundingSupports: [{}] },
      },
    ],
  };
  const result = run(["-"], JSON.stringify(data));
  assert.equal(result.status, 1);
  assert.deepEqual(JSON.parse(result.stdout).problems, [
    { supportIndex: 0, code: "invalid-segment" },
  ]);
});
test("unreadable input, invalid UTF-8, JSON and arguments exit 2", () => {
  for (const [args, input] of [
    [["-"], "broken"],
    [["-"], Buffer.from([255])],
    [["not-a-real-file.json"]],
    [["--candidate", "-1", "demo"]],
    [["--candidate", "1", "demo"]],
    [[]],
  ]) {
    const result = run(args, input);
    assert.equal(result.status, 2);
    assert.equal(result.stdout, "");
    assert.ok(result.stderr);
  }
});
test("help and explicit candidate work", () => {
  assert.equal(run(["--help"]).status, 0);
  assert.equal(run(["--candidate", "0", "demo"]).status, 0);
});
