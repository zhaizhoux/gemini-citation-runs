import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { citationRuns } from "../dist/index.js";

const example = JSON.parse(
  readFileSync(new URL("../examples/repeated.json", import.meta.url), "utf8"),
);
const chunk = { web: { title: "Example", uri: "https://example.org/" } };
function payload(parts, supports, chunks = [chunk, chunk, chunk]) {
  return {
    candidates: [
      {
        content: { parts },
        groundingMetadata: {
          groundingSupports: supports,
          groundingChunks: chunks,
        },
      },
    ],
  };
}
function support(startIndex, endIndex, ids = [0], extra = {}) {
  return {
    segment: { startIndex, endIndex, ...extra },
    groundingChunkIndices: ids,
  };
}
function resolve(text, supports) {
  return citationRuns(payload([{ text }], supports));
}
test("repeated CJK quote after an emoji matches only its specified occurrence", () => {
  const { parts, problems } = citationRuns(example);
  assert.deepEqual(problems, []);
  assert.deepEqual(parts[0].runs, [
    { start: 0, end: 3, text: "🌱 ", sourceIndices: [] },
    { start: 3, end: 5, text: "茶。", sourceIndices: [0] },
    { start: 5, end: 7, text: "茶。", sourceIndices: [0, 1] },
  ]);
  assert.equal("🌱 茶。茶。".indexOf("茶。"), 3);
  assert.equal("🌱 茶。茶。".slice(11, 17), "");
});
test("adjacent and overlapping references to the same source coalesce", () => {
  const { parts } = resolve("abcd", [
    support(0, 2, [2, 2]),
    support(1, 3, [2]),
    support(3, 4, [2]),
  ]);
  assert.deepEqual(parts[0].runs, [
    { start: 0, end: 4, text: "abcd", sourceIndices: [2] },
  ]);
});
test("ranges restart within each original part, including skipped part indices", () => {
  const { parts, problems } = citationRuns(
    payload(
      [
        { text: "Paris" },
        { thought: true, text: "hidden" },
        { inlineData: {} },
        { text: "Paris" },
      ],
      [
        support(0, 5, [1], { partIndex: 3 }),
        support(0, 5, [0], { partIndex: 1 }),
        support(0, 1, [0], { partIndex: 2 }),
      ],
    ),
  );
  assert.deepEqual(
    parts.map((p) => [p.partIndex, p.runs[0].sourceIndices]),
    [
      [0, []],
      [3, [1]],
    ],
  );
  assert.deepEqual(problems, [
    { supportIndex: 1, code: "unavailable-part" },
    { supportIndex: 2, code: "unavailable-part" },
  ]);
  assert.equal(JSON.stringify({ parts, problems }).includes("hidden"), false);
});
test("omitted protobuf start and part default to zero", () => {
  const result = resolve("hello", [
    { segment: { endIndex: 2 }, groundingChunkIndices: [0] },
  ]);
  assert.deepEqual(
    result.parts[0].runs.map((r) => r.text),
    ["he", "llo"],
  );
  assert.deepEqual(result.problems, []);
});
test("bad supports produce ordered diagnostics while valid supports still render", () => {
  const result = resolve("🌱x", [
    support(0, 3),
    support(4, 5, [0], { text: "y" }),
    support(0, 4, [5]),
    null,
    support(4, 5, [1]),
    support(5, 8),
  ]);
  assert.deepEqual(
    result.problems.map((p) => p.code),
    [
      "invalid-range",
      "text-mismatch",
      "invalid-sources",
      "invalid-segment",
      "invalid-range",
    ],
  );
  assert.deepEqual(
    result.problems.map((p) => p.supportIndex),
    [0, 1, 2, 3, 5],
  );
  assert.deepEqual(
    result.parts[0].runs.map((r) => r.sourceIndices),
    [[], [1]],
  );
});
test("all interior UTF-8 boundaries are rejected independently", () => {
  for (const text of ["é", "水", "🌱"]) {
    for (let n = 1; n < Buffer.byteLength(text); n++) {
      assert.equal(
        resolve(text, [support(0, n)]).problems[0].code,
        "invalid-range",
      );
      assert.equal(
        resolve(text, [support(n, Buffer.byteLength(text))]).problems[0].code,
        "invalid-range",
      );
    }
  }
});
test("wrong text is never relocated to an earlier matching phrase", () => {
  const result = resolve("xy xy!", [support(1, 3, [0], { text: "xy" })]);
  assert.equal(result.problems[0].code, "text-mismatch");
  assert.deepEqual(result.parts[0].runs[0].sourceIndices, []);
});
test("empty and ungrounded answers preserve part boundaries", () => {
  assert.deepEqual(
    citationRuns({
      candidates: [{ content: { parts: [{ text: "" }, { text: "ok" }] } }],
    }).parts,
    [
      { partIndex: 0, runs: [] },
      {
        partIndex: 1,
        runs: [{ start: 0, end: 2, text: "ok", sourceIndices: [] }],
      },
    ],
  );
});
test("candidate selection never leaks citations across alternatives", () => {
  const second = payload([{ text: "x" }], [support(0, 1)]).candidates[0];
  const result = citationRuns({ candidates: [{}, second] }, 1);
  assert.equal(result.candidateIndex, 1);
  assert.deepEqual(result.parts[0].runs[0].sourceIndices, [0]);
});
test("malformed envelopes fail explicitly", () => {
  for (const value of [
    null,
    {},
    [],
    { candidates: [] },
    { candidates: [{}] },
    { candidates: [{ content: { parts: [null] } }] },
    { candidates: [{ content: { parts: [{ text: 42 }] } }] },
    { candidates: [{ content: { parts: [] }, groundingMetadata: null }] },
    payload([], false),
    payload([], [], {}),
  ])
    assert.throws(() => citationRuns(value), TypeError);
  for (const i of [-1, 0.5, 4, null])
    assert.throws(() => citationRuns(example, i), TypeError);
  assert.throws(() => resolve("\ud800", []), /unpaired surrogate/);
});
test("explicit nulls, reversed ranges and invalid chunk references fail closed", () => {
  const cases = [
    [support(null, 1), "invalid-range"],
    [support(1, 1), "invalid-range"],
    [support(2, 1), "invalid-range"],
    [support(-1, 1), "invalid-range"],
    [support(0, 0.5), "invalid-range"],
    [support(0, undefined), "invalid-range"],
    [support(0, 1, []), "invalid-sources"],
    [support(0, 1, [0, 4]), "invalid-sources"],
    [support(0, 1, ["0"]), "invalid-sources"],
    [support(0, 1, [0], { partIndex: null }), "unavailable-part"],
    [support(0, 1, [0], { text: 4 }), "invalid-segment"],
  ];
  for (const [s, code] of cases)
    assert.equal(resolve("xx", [s]).problems[0].code, code);
  for (const bad of [null, {}])
    assert.equal(
      citationRuns(payload([{ text: "x" }], [support(0, 1)], [bad])).problems[0]
        .code,
      "invalid-sources",
    );
});
test("overlap sweep agrees with an independent pointwise Unicode oracle", () => {
  let state = 31337;
  function random(n) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state % n;
  }
  const alphabet = ["x", "茶", "🌱", "é", "\u0301", "\n", "\u200d", "\r", "🤖"];
  for (let trial = 0; trial < 200; trial++) {
    const chars = Array.from(
      { length: 1 + random(24) },
      () => alphabet[random(alphabet.length)],
    );
    const text = chars.join("");
    const bytes = [0];
    for (const c of chars) bytes.push(bytes.at(-1) + Buffer.byteLength(c));
    const expected = chars.map(() => new Set());
    const supports = Array.from({ length: random(24) }, () => {
      const a = random(chars.length),
        b = a + 1 + random(chars.length - a),
        id = random(3);
      for (let j = a; j < b; j++) expected[j].add(id);
      return support(bytes[a], bytes[b], [id], {
        text: chars.slice(a, b).join(""),
      });
    });
    const { parts, problems } = resolve(text, supports);
    assert.deepEqual(problems, []);
    const runs = parts[0].runs;
    assert.equal(runs.map((r) => r.text).join(""), text);
    let pos = 0;
    const actual = [];
    for (const r of runs) {
      assert.equal(r.start, pos);
      assert.equal(text.slice(r.start, r.end), r.text);
      pos = r.end;
      actual.push(...Array.from(r.text, () => r.sourceIndices));
    }
    assert.equal(pos, text.length);
    assert.deepEqual(
      actual,
      expected.map((ids) => [...ids].sort()),
    );
  }
});
