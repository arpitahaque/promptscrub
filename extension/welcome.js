"use strict";
const PS = globalThis.PromptScrub;
const box = document.getElementById("try");
function run() {
  const r = PS.redact(box.value);
  document.getElementById("out").textContent = r.text || " ";
  const n = r.findings.length;
  document.getElementById("found").textContent = n ? `${n} private item${n === 1 ? "" : "s"} found and replaced` : "Nothing private found";
}
box.addEventListener("input", run);
run();
