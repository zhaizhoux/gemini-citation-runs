/** Offsets use the same UTF-16 code units as String.prototype.slice. */
export interface TextRun {
  start: number;
  end: number;
  text: string;
  sourceIndices: number[];
}

export interface CitationPart {
  partIndex: number;
  runs: TextRun[];
}

export interface CitationProblem {
  supportIndex: number;
  code:
    | "invalid-segment"
    | "unavailable-part"
    | "invalid-range"
    | "text-mismatch"
    | "invalid-sources";
}

export interface CitationResult {
  candidateIndex: number;
  parts: CitationPart[];
  problems: CitationProblem[];
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function index(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function optionalList(value: unknown, name: string): unknown[] {
  if (value === undefined) return [];
  if (Array.isArray(value)) return value;
  throw new TypeError(`${name} must be an array`);
}

interface Support {
  supportIndex: number;
  startByte: number;
  endByte: number;
  quote?: string;
  sources: number[];
}

interface TextPart {
  partIndex: number;
  text: string;
  supports: Support[];
}

// Store only byte boundaries requested by the supports. A mid-code-point offset
// never enters this map, even if its numerical value is a valid string index.
function positions(text: string, supports: Support[]): Map<number, number> {
  const requested = new Set<number>();
  for (const { startByte, endByte } of supports) {
    requested.add(startByte);
    requested.add(endByte);
  }
  const offsets = new Map<number, number>([[0, 0]]);
  let bytes = 0;
  let units = 0;
  for (const scalar of text) {
    const point = scalar.codePointAt(0) as number;
    if (point >= 0xd800 && point <= 0xdfff)
      throw new TypeError("visible text contains an unpaired surrogate");
    if (point < 0x80) bytes += 1;
    else if (point < 0x800) bytes += 2;
    else if (point < 0x10000) bytes += 3;
    else bytes += 4;
    units += scalar.length;
    if (requested.has(bytes)) offsets.set(bytes, units);
  }
  return offsets;
}

function render(part: TextPart, problems: CitationProblem[]): TextRun[] {
  const offsets = positions(part.text, part.supports);
  const events = new Map<number, { sources: number[]; delta: number }[]>();
  function event(at: number, sources: number[], delta: number) {
    const bucket = events.get(at);
    if (bucket) bucket.push({ sources, delta });
    else events.set(at, [{ sources, delta }]);
  }
  for (const support of part.supports) {
    const { supportIndex, sources, quote } = support;
    const start = offsets.get(support.startByte);
    const end = offsets.get(support.endByte);
    if (start === undefined || end === undefined) {
      problems.push({ supportIndex, code: "invalid-range" });
    } else if (quote !== undefined && part.text.slice(start, end) !== quote) {
      problems.push({ supportIndex, code: "text-mismatch" });
    } else {
      event(start, sources, 1);
      event(end, sources, -1);
    }
  }

  const runs: TextRun[] = [];
  const active = new Map<number, number>();
  const stops = [...new Set([...events.keys(), part.text.length])].sort(
    (a, b) => a - b,
  );
  let cursor = 0;
  for (const stop of stops) {
    if (cursor < stop) {
      const sourceIndices = [...active.keys()].sort((a, b) => a - b);
      const previous = runs.at(-1);
      if (
        previous &&
        previous.sourceIndices.length === sourceIndices.length &&
        sourceIndices.every((id, i) => id === previous.sourceIndices[i])
      ) {
        previous.end = stop;
      } else {
        runs.push({ start: cursor, end: stop, text: "", sourceIndices });
      }
    }
    for (const { sources, delta } of events.get(stop) ?? []) {
      for (const id of sources) {
        const count = (active.get(id) ?? 0) + delta;
        if (count === 0) active.delete(id);
        else active.set(id, count);
      }
    }
    cursor = stop;
  }
  for (const run of runs) run.text = part.text.slice(run.start, run.end);
  return runs;
}

/** Resolve one candidate of a completed Gemini generateContent REST response. */
export function citationRuns(
  response: unknown,
  candidateIndex = 0,
): CitationResult {
  if (
    !record(response) ||
    !Array.isArray(response.candidates) ||
    !index(candidateIndex)
  )
    throw new TypeError(
      "expected a candidates array and a nonnegative integer candidate index",
    );
  const candidate: unknown = response.candidates[candidateIndex];
  if (
    !record(candidate) ||
    !record(candidate.content) ||
    !Array.isArray(candidate.content.parts)
  )
    throw new TypeError("selected candidate must contain content.parts");

  const visible = new Map<number, TextPart>();
  for (const [partIndex, part] of candidate.content.parts.entries()) {
    if (!record(part))
      throw new TypeError("each content part must be an object");
    if (part.thought === true || part.text === undefined) continue;
    if (typeof part.text !== "string")
      throw new TypeError("part.text must be a string");
    visible.set(partIndex, { partIndex, text: part.text, supports: [] });
  }
  const meta =
    candidate.groundingMetadata === undefined
      ? {}
      : candidate.groundingMetadata;
  if (!record(meta)) throw new TypeError("groundingMetadata must be an object");
  const chunks = optionalList(meta.groundingChunks, "groundingChunks");
  const supports = optionalList(meta.groundingSupports, "groundingSupports");
  const problems: CitationProblem[] = [];
  for (const [supportIndex, support] of supports.entries()) {
    if (!record(support) || !record(support.segment)) {
      problems.push({ supportIndex, code: "invalid-segment" });
      continue;
    }
    const { partIndex = 0, startIndex = 0, endIndex, text } = support.segment;
    const part = index(partIndex) ? visible.get(partIndex) : undefined;
    if (!part) {
      problems.push({ supportIndex, code: "unavailable-part" });
      continue;
    }
    if (!index(startIndex) || !index(endIndex) || endIndex <= startIndex) {
      problems.push({ supportIndex, code: "invalid-range" });
      continue;
    }
    if (text !== undefined && typeof text !== "string") {
      problems.push({ supportIndex, code: "invalid-segment" });
      continue;
    }
    const ids = support.groundingChunkIndices;
    if (
      !Array.isArray(ids) ||
      !ids.length ||
      !ids.every(
        (id) =>
          index(id) && record(chunks[id]) && Object.keys(chunks[id]).length > 0,
      )
    ) {
      problems.push({ supportIndex, code: "invalid-sources" });
      continue;
    }
    part.supports.push({
      supportIndex,
      startByte: startIndex,
      endByte: endIndex,
      quote: text,
      sources: [...new Set<number>(ids)],
    });
  }
  const parts = [...visible.values()].map((part) => ({
    partIndex: part.partIndex,
    runs: render(part, problems),
  }));
  problems.sort((a, b) => a.supportIndex - b.supportIndex);
  return { candidateIndex, parts, problems };
}
