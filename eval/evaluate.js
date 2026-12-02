#!/usr/bin/env node
/*
 * Evaluate PromptScrub on the synthetic corpus.
 *
 *   node eval/evaluate.js            # untouched holdout split (reported)
 *   node eval/evaluate.js --test     # first test split (seen while fixing bugs)
 *   node eval/evaluate.js --dev      # development split
 *   node eval/evaluate.js --out docs/evaluation.md
 *
 * Recall: a sensitive value counts as caught only when every letter and
 * digit of it is inside a redacted span. Precision: share of redactions that
 * touch real sensitive data (anything else, such as a version number or an
 * ISBN, is a false alarm). The baseline is the kind of four-pattern regex
 * filter often used for "PII masking": email, US phone, SSN, 16-digit card.
 */
"use strict";
const fs = require("fs");
const path = require("path");
const PS = require("../extension/detector.js");
const { build } = require("./corpus.js");

const BASELINE = [
  /\b[\w.+-]+@[\w-]+\.[\w.]+\b/g,
  /\b\d{3}[-.]\d{3}[-.]\d{4}\b/g,
  /\b\d{3}-\d{2}-\d{4}\b/g,
  /\b(?:\d{4}[ -]?){3}\d{4}\b/g,
];

function baseline(text) {
  const out = [];
  for (const re of BASELINE) { re.lastIndex = 0; let m; while ((m = re.exec(text))) out.push({ start: m.index, end: m.index + m[0].length }); }
  return out;
}

function covered(g, spans, text) {
  for (let i = g.start; i < g.end; i++) {
    if (!/[A-Za-z0-9]/.test(text[i])) continue;
    if (!spans.some((s) => s.start <= i && i < s.end)) return false;
  }
  return true;
}

function score(samples, detect) {
  const byType = {};
  let caught = 0, total = 0, tp = 0, fp = 0, leaked = 0, chars = 0;
  for (const { text, gold } of samples) {
    const spans = detect(text);
    for (const g of gold) {
      const ok = covered(g, spans, text);
      byType[g.type] = byType[g.type] || [0, 0];
      byType[g.type][1]++; total++;
      if (ok) { byType[g.type][0]++; caught++; }
      for (let i = g.start; i < g.end; i++) if (/[A-Za-z0-9]/.test(text[i])) { chars++; if (!spans.some((s) => s.start <= i && i < s.end)) leaked++; }
    }
    for (const s of spans) (gold.some((g) => s.start < g.end && g.start < s.end) ? tp++ : fp++);
  }
  const recall = caught / total, precision = tp + fp ? tp / (tp + fp) : 1;
  return { recall, precision, f1: (2 * recall * precision) / (recall + precision || 1), fp, leak: leaked / chars, byType, total };
}

function run(split = "holdout", n = 300) {
  const samples = build(split, n);
  return {
    split, n,
    ours: score(samples, (t) => PS.findAll(t)),
    base: score(samples, baseline),
  };
}

function markdown(res) {
  const p = (x) => (100 * x).toFixed(1) + "%";
  const { ours, base } = res;
  const lines = [
    `## Evaluation (${res.split} split, ${res.n} synthetic prompts, ${ours.total} sensitive values)`,
    "",
    "| Method | Recall | Precision | F1 | False alarms | Sensitive characters leaked |",
    "|---|---:|---:|---:|---:|---:|",
    `| Simple regex baseline (email, US phone, SSN, card) | ${p(base.recall)} | ${p(base.precision)} | ${p(base.f1)} | ${base.fp} | ${p(base.leak)} |`,
    `| **PromptScrub** | **${p(ours.recall)}** | **${p(ours.precision)}** | **${p(ours.f1)}** | **${ours.fp}** | **${p(ours.leak)}** |`,
    "",
    "| Type | PromptScrub | Baseline |",
    "|---|---:|---:|",
  ];
  for (const t of Object.keys(ours.byType).sort()) {
    const [a, n] = ours.byType[t], [b] = base.byType[t];
    lines.push(`| ${t} | ${a}/${n} (${p(a / n)}) | ${b}/${n} (${p(b / n)}) |`);
  }
  return lines.join("\n");
}

if (require.main === module) {
  const args = process.argv.slice(2);
  const split = args.includes("--dev") ? "dev" : args.includes("--test") ? "test" : "holdout";
  const oi = args.indexOf("--out");
  const md = markdown(run(split));
  if (oi !== -1) fs.writeFileSync(path.resolve(args[oi + 1]), md + "\n");
  console.log(md);
}

module.exports = { run, markdown, baseline };
