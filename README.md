# Gemini Citation Runs

Turn Gemini grounding metadata into text you can render with inline citations, including answers with emoji, repeated phrases and overlapping sources.

**[Download the offline viewer](https://github.com/zhaizhoux/gemini-citation-runs/releases/download/v0.1.0/citation-viewer.html)** and open it in your browser. It starts with a bilingual example. Choose a saved `generateContent` response to inspect your own answer locally.

## Why positions matter

In `🌱 茶。茶。`, suppose a source supports only the **second** `茶。`. Searching for the phrase finds the first one. Gemini gives the interval `[11, 17)` in UTF-8 bytes. JavaScript needs `[5, 7)` to slice that same text. Short segments have caused [overmatching in an actual chat client](https://github.com/CherryHQ/cherry-studio/issues/8880). Google documents the byte offsets on its [Segment type](https://github.com/googleapis/js-genai/blob/main/src/types.ts).

## Try the CLI

With Node.js 22 or later, run the packaged example in one command:

```sh
npx --yes --package=https://github.com/zhaizhoux/gemini-citation-runs/releases/download/v0.1.0/gemini-citation-runs-0.1.0.tgz gemini-citation-runs demo
```

The demo yields these three runs. Chunk indices in the JSON and library are zero-based. The viewer numbers its footnotes starting at one.

| Text | JavaScript interval | Source indices |
| --- | --- | --- |
| `🌱 ` | `[0, 3)` | `[]` |
| `茶。` | `[3, 5)` | `[0]` |
| `茶。` | `[5, 7)` | `[0, 1]` |

For regular CLI use:

```sh
npm install -g https://github.com/zhaizhoux/gemini-citation-runs/releases/download/v0.1.0/gemini-citation-runs-0.1.0.tgz
gemini-citation-runs response.json
gemini-citation-runs --candidate 1 response.json
```

Use `-` as the filename to read UTF-8 JSON from stdin. Both file and stdin input have a 16 MiB limit. Exit code **0** means all supplied supports were placed (also applies to ungrounded answers). Code **1** returns the usable runs plus per-support diagnostics. Code **2** means the command or response envelope could not be read.

## Use in a chat frontend

Install the ESM package in your app:

```sh
npm install https://github.com/zhaizhoux/gemini-citation-runs/releases/download/v0.1.0/gemini-citation-runs-0.1.0.tgz
```

```js
import { citationRuns } from "gemini-citation-runs";

const { parts, problems } = citationRuns(response); // parsed Gemini REST response
for (const part of parts) {
  const paragraph = document.createElement("p");
  for (const { text, sourceIndices } of part.runs) {
    paragraph.append(text);
    if (sourceIndices.length) {
      const marker = document.createElement("sup");
      marker.textContent = "[" + sourceIndices.map(i => i + 1).join(", ") + "]";
      paragraph.append(marker);
    }
  }
  document.querySelector("#answer").append(paragraph);
}
```

Each index references the selected candidate's original `groundingMetadata.groundingChunks` array. For example, `groundingChunks[1].web?.title` is the web title for index 1. The library has zero runtime dependencies and returns plain data. Both the library and viewer process saved responses offline.

## Behavior

- Pass a completed, camelCase Gemini response. The optional second argument selects a candidate by array position (default `0`). For streamed output, assemble the final response before calling the library.
- Runs cover each visible text part exactly once. Their offsets use UTF-16 code units relative to that part. Thought and non-text parts are omitted, and the output preserves original part indices.
- A sweep over range boundaries merges overlapping sources and coalesces adjacent runs with identical source sets. Concatenating all run texts from one part reproduces its exact original text.
- `problems` identifies rejected supports by original array index and reason: `invalid-segment`, `unavailable-part`, `invalid-range`, `text-mismatch` or `invalid-sources`. If a support supplies a quote, it must match the indicated bytes exactly. Other valid supports still render. A malformed response envelope throws a `TypeError`.

Citation positions apply to the original answer text **before** Markdown parsing, normalization or translation. The positions say where Gemini attached a source. Assessing whether that source substantiates a claim is a separate task.

## Develop

```sh
npm ci
npm run lint
npm run format:check
npm run typecheck
npm test
npm run smoke
```

The build writes the browser-compatible module, TypeScript declarations and the standalone offline viewer to `dist/`. The smoke check installs the packed release in a fresh directory and exercises its CLI and ESM import.
