import { readFileSync, writeFileSync } from "node:fs";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const sample = JSON.stringify(
  JSON.parse(read("../examples/repeated.json")),
).replaceAll("<", "\\u003c");
const script = [
  read("../dist/index.js"),
  read("../web/viewer.js"),
  `mountViewer(citationRuns, ${sample});`,
].join("\n");
const html = read("../web/viewer.html").replace(
  "<!-- inline application -->",
  () =>
    `<script type="module">\n${script.replace(/<\/script/gi, "<\\/script")}\n</script>`,
);
writeFileSync(new URL("../dist/citation-viewer.html", import.meta.url), html);
