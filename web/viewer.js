export function mountViewer(resolve, sample) {
  const byId = (id) => document.getElementById(id);
  const file = byId("file");
  let selection = 0;
  function clear() {
    for (const id of ["answer", "sources", "problems"])
      byId(id).replaceChildren();
    byId("diagnostics").hidden = true;
  }
  function show(response, name) {
    clear();
    const result = resolve(response);
    const used = new Set();
    for (const part of result.parts) {
      const p = document.createElement("p");
      for (const run of part.runs) {
        p.append(run.text);
        if (!run.sourceIndices.length) continue;
        const sup = document.createElement("sup");
        sup.textContent = `[${run.sourceIndices.map((i) => i + 1).join(", ")}]`;
        p.append(sup);
        for (const id of run.sourceIndices) used.add(id);
      }
      byId("answer").append(p);
    }
    const chunks =
      response.candidates[result.candidateIndex].groundingMetadata
        ?.groundingChunks ?? [];
    for (const id of [...used].sort((a, b) => a - b)) {
      const details = chunks[id].web ?? chunks[id].retrievedContext ?? {};
      const li = document.createElement("li");
      li.value = id + 1;
      const fields = [details.title, details.uri].filter(
        (v) => typeof v === "string" && v.length,
      );
      li.textContent = fields.join(" · ") || `Grounding chunk ${id}`;
      byId("sources").append(li);
    }
    for (const problem of result.problems) {
      const li = document.createElement("li");
      li.textContent = `Support ${problem.supportIndex}: ${problem.code}`;
      byId("problems").append(li);
    }
    byId("diagnostics").hidden = !result.problems.length;
    byId("status").textContent =
      `${name} · Candidate 0 · ${used.size} sources · ${result.problems.length} unplaced`;
  }
  function demo() {
    selection++;
    file.value = "";
    show(sample, "Example");
  }
  file.addEventListener("change", async () => {
    const chosen = file.files[0];
    if (!chosen) return;
    const ticket = ++selection;
    try {
      if (chosen.size > 16 * 1024 * 1024)
        throw new Error("Input exceeds 16 MiB.");
      const data = await chosen.arrayBuffer();
      if (ticket !== selection) return;
      let response;
      try {
        response = JSON.parse(
          new TextDecoder("utf-8", { fatal: true }).decode(data),
        );
      } catch {
        throw new Error("Input must be UTF-8 JSON.");
      }
      show(response, chosen.name);
    } catch (error) {
      if (ticket !== selection) return;
      clear();
      byId("status").textContent = error.message;
    }
  });
  byId("demo").addEventListener("click", demo);
  demo();
}
