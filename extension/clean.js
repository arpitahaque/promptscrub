// PromptScrub "Clean a file" page. Everything runs on this computer.
import * as pdfjs from "./vendor/pdfjs/pdf.min.mjs";

pdfjs.GlobalWorkerOptions.workerSrc = new URL("./vendor/pdfjs/pdf.worker.min.mjs", import.meta.url).href;

const PS = globalThis.PromptScrub;
const FILES = globalThis.PromptScrubFiles;
const $ = (id) => document.getElementById(id);
let cfg = { disabledTypes: [], customHide: [], neverFlag: [] };
try {
  chrome.storage.sync.get(cfg, (s) => { if (s) cfg = s; });
} catch (_) { /* opened outside the extension (tests) */ }
const types = () => PS.TYPES.filter((t) => !(cfg.disabledTypes || []).includes(t));
const opts = (extra) => {
  const nf = new Set((cfg.neverFlag || []).map((w) => String(w).trim().toLowerCase()));
  return Object.assign({ types: types(), terms: cfg.customHide || [], skip: (f) => nf.has(f.value.trim().toLowerCase()) }, extra);
};

async function pdfText(buf) {
  const doc = await pdfjs.getDocument({ data: new Uint8Array(buf), isEvalSupported: false, useSystemFonts: true }).promise;
  const pages = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i);
    const content = await page.getTextContent();
    let line = "", out = [], lastY = null;
    for (const item of content.items) {
      const y = item.transform ? Math.round(item.transform[5]) : null;
      if (lastY !== null && y !== null && Math.abs(y - lastY) > 2) { out.push(line); line = ""; }
      line += item.str;
      if (item.hasEOL) { out.push(line); line = ""; }
      lastY = y;
    }
    if (line) out.push(line);
    pages.push(out.join("\n").replace(/\n{3,}/g, "\n\n"));
  }
  return pages.join("\n\n");
}

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const size = (n) => n < 1024 ? n + " B" : n < 1048576 ? (n / 1024).toFixed(1) + " KB" : (n / 1048576).toFixed(1) + " MB";
const ICON_OK = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/><path d="m9 12 2 2 4-4"/></svg>';
const ICON_WARN = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/><path d="M12 8v4"/><path d="M12 16h.01"/></svg>';

function download(name, text, type) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type: (type || "text/plain") + ";charset=utf-8" }));
  a.download = name;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}

function cleanedName(name) {
  const i = name.lastIndexOf(".");
  return i > 0 ? name.slice(0, i) + ".cleaned" + name.slice(i) : name + ".cleaned";
}

async function handle(file) {
  const box = document.createElement("div");
  box.className = "file";
  box.innerHTML = `<div class="fhead"><div class="ficon">${ICON_OK}</div><div><div class="fname">${esc(file.name)}</div><div class="fmeta">${size(file.size)} · checking…</div></div></div>`;
  $("files").prepend(box);
  try {
    const r = await FILES.readFile(file, pdfText);
    const red = PS.redact(r.text, opts());
    const n = red.findings.length;
    const summary = PS.summarize(red.findings);
    const secret = red.findings.some((f) => f.secret);
    const chips = Object.entries(summary).map(([type, count]) =>
      `<span class="chip ${PS.SECRET_TYPES.includes(type) ? "secret" : ""}">${esc(PS.LABELS[type] || type)} · ${count}</span>`).join("");
    const outName = cleanedName(r.outName);
    box.innerHTML = `<div class="fhead"><div class="ficon ${secret ? "warn" : ""}">${n ? ICON_WARN : ICON_OK}</div><div>
        <div class="fname">${esc(file.name)}</div>
        <div class="fmeta">${size(file.size)} · ${n ? `${n} sensitive item${n === 1 ? "" : "s"} found` : "No sensitive data found"}</div></div></div>
      ${n ? `<div class="chips">${chips}</div>` : ""}
      <pre>${esc(red.text.slice(0, 4000))}${red.text.length > 4000 ? "\n…" : ""}</pre>
      <div class="actions">
        <button class="btn primary" data-dl>Download cleaned copy</button>
        <button class="btn secondary" data-copy>Copy cleaned text</button>
      </div>`;
    box.querySelector("[data-dl]").addEventListener("click", () => download(outName, red.text, r.outType));
    const copy = box.querySelector("[data-copy]");
    copy.addEventListener("click", async () => {
      await navigator.clipboard.writeText(red.text);
      copy.textContent = "Copied";
      setTimeout(() => { copy.textContent = "Copy cleaned text"; }, 1500);
    });
    if (n) {
      try { chrome.storage.local.get({ protectedCount: 0 }, (s) => chrome.storage.local.set({ protectedCount: (s.protectedCount || 0) + n })); } catch (_) { /* tests */ }
    }
    box.dataset.found = String(n);
  } catch (err) {
    box.querySelector(".fmeta").textContent = size(file.size);
    const e = document.createElement("div");
    e.className = "err";
    e.textContent = err && err.message ? err.message : "This file could not be read.";
    box.appendChild(e);
    box.dataset.found = "error";
  }
}

const drop = $("drop"), pick = $("pick");
drop.addEventListener("click", () => pick.click());
drop.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); pick.click(); } });
pick.addEventListener("change", () => { for (const f of pick.files) handle(f); pick.value = ""; });
for (const ev of ["dragenter", "dragover"]) drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add("over"); });
for (const ev of ["dragleave", "drop"]) drop.addEventListener(ev, () => drop.classList.remove("over"));
drop.addEventListener("drop", (e) => { e.preventDefault(); for (const f of e.dataTransfer.files) handle(f); });
document.addEventListener("dragover", (e) => e.preventDefault());
document.addEventListener("drop", (e) => { e.preventDefault(); if (e.target !== drop && !drop.contains(e.target)) for (const f of e.dataTransfer.files) handle(f); });
