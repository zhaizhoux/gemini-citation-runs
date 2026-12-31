#!/usr/bin/env node
import { createReadStream } from "node:fs";
import { stdin, stdout } from "node:process";
import { citationRuns } from "../dist/index.js";

const usage =
  "Usage: gemini-citation-runs [--candidate N] <response.json | - | demo>";
const maxBytes = 16 * 1024 * 1024;

async function main(args) {
  if (args.length === 1 && ["--help", "-h"].includes(args[0])) {
    console.log(usage);
    return 0;
  }
  let candidate = 0;
  if (args[0] === "--candidate") {
    if (!/^(0|[1-9][0-9]*)$/.test(args[1] ?? "")) throw new Error(usage);
    candidate = Number(args[1]);
    args = args.slice(2);
  }
  if (args.length !== 1 || (args[0].startsWith("-") && args[0] !== "-"))
    throw new Error(usage);
  const [file] = args;
  const source =
    file === "-"
      ? stdin
      : createReadStream(
          file === "demo"
            ? new URL("../examples/repeated.json", import.meta.url)
            : file,
        );
  const buffers = [];
  let length = 0;
  for await (const buffer of source) {
    length += buffer.length;
    if (length > maxBytes) throw new Error("input exceeds 16 MiB");
    buffers.push(buffer);
  }
  let response;
  try {
    const json = new TextDecoder("utf-8", { fatal: true }).decode(
      Buffer.concat(buffers),
    );
    response = JSON.parse(json);
  } catch {
    throw new Error("input must be UTF-8 JSON");
  }
  const result = citationRuns(response, candidate);
  stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  return result.problems.length ? 1 : 0;
}

try {
  process.exitCode = await main(process.argv.slice(2));
} catch (error) {
  console.error(error.message);
  process.exitCode = 2;
}
