/*
 * Synthetic labeled prompts for evaluating PromptScrub.
 *
 * Every value is fake: names come from common-name lists, card numbers are
 * generated to pass the Luhn check, keys are random strings in the public
 * formats of each provider. No real person's data is used.
 *
 * Two splits:
 *   dev  - templates used while writing and tuning the rules
 *   test - different templates, wording and value formats, never used for
 *          tuning. Only test results are reported in the README.
 * Each prompt also contains "decoys": text that looks like sensitive data but
 * is not (version numbers, order numbers, ISBNs, UUIDs, prices, code).
 */
"use strict";

function rng(seed) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

const FIRST = ["Kevin", "Maria", "John", "Priya", "Ahmed", "Emily", "Carlos", "Fatima", "David", "Sofia", "Rahul", "Laura", "Omar", "Hannah", "Daniel", "Aisha", "Michael", "Elena", "Jason", "Nusrat"];
const LAST = ["Okafor", "Gomez", "Smith", "Shah", "Rahman", "Nguyen", "Johnson", "Haddad", "Martinez", "Kowalski", "Patel", "Brennan", "Lindqvist", "Osei", "Fischer", "Tanaka", "Moreno", "Hughes", "Delgado", "Chowdhury"];
const STREETS = ["Elm", "Oak", "Maple", "Cedar", "Lakeview", "Prairie Rose", "Main", "Washington", "Birch Hollow", "River"];
const SUFFIX = ["Street", "St", "Avenue", "Ave", "Road", "Drive", "Lane", "Court", "Blvd", "Way"];
const CITIES = [["Fargo", "ND", "58102"], ["Moorhead", "MN", "56560"], ["St. Cloud", "MN", "56301"], ["Austin", "TX", "78701"], ["Denver", "CO", "80203"]];
const DOMAINS = ["acme-health.com", "gmail.com", "outlook.com", "northstar.edu", "yahoo.com", "riverclinic.org"];

function pick(r, a) { return a[Math.floor(r() * a.length)]; }
function digits(r, n) { let s = ""; for (let i = 0; i < n; i++) s += Math.floor(r() * 10); return s; }
function alnum(r, n, set = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789") { let s = ""; for (let i = 0; i < n; i++) s += set[Math.floor(r() * set.length)]; return s; }

function luhnCard(r, prefix, len) {
  let d = prefix + digits(r, len - prefix.length - 1);
  for (let c = 0; c < 10; c++) {
    const t = d + c;
    let sum = 0, alt = false;
    for (let i = t.length - 1; i >= 0; i--) { let n = +t[i]; if (alt) { n *= 2; if (n > 9) n -= 9; } sum += n; alt = !alt; }
    if (sum % 10 === 0) return t;
  }
}

function iban(r) {
  const bban = "NWBK" + digits(r, 14);
  const moved = bban + "GB00";
  let rem = 0;
  for (const ch of moved) { const v = /[A-Z]/.test(ch) ? String(ch.charCodeAt(0) - 55) : ch; for (const d of v) rem = (rem * 10 + +d) % 97; }
  const check = String(98 - rem).padStart(2, "0");
  const raw = "GB" + check + bban;
  return raw.match(/.{1,4}/g).join(" ");
}

// Value generators: each returns the exact text that must be redacted.
function makeValues(r, split) {
  const first = pick(r, FIRST), last = pick(r, LAST);
  const first2 = pick(r, FIRST.filter((x) => x !== first)), last2 = pick(r, LAST.filter((x) => x !== last));
  const [city, st, zip] = pick(r, CITIES);
  const area = String(200 + Math.floor(r() * 700));
  const v = {
    NAME: `${first} ${last}`,
    NAME2: `${first2} ${last2}`,
    FIRSTNAME: first,
    EMAIL: `${first.toLowerCase()}.${last.toLowerCase()}${Math.floor(r() * 90)}@${pick(r, DOMAINS)}`,
    PHONE: split === "dev" ? `${area}-555-${digits(r, 4)}` : pick(r, [`(${area}) 555-${digits(r, 4)}`, `+1 ${area}.555.${digits(r, 4)}`, `+44 20 7946 ${digits(r, 4)}`]),
    SSN: `${String(100 + Math.floor(r() * 560)).padStart(3, "0")}-${String(10 + Math.floor(r() * 89))}-${String(1000 + Math.floor(r() * 8999))}`,
    CARD: split === "dev" ? luhnCard(r, "4", 16).match(/.{4}/g).join(" ") : pick(r, [luhnCard(r, "5", 16), luhnCard(r, "37", 15), luhnCard(r, "6011", 16).match(/.{4}/g).join("-")]),
    DOB: split === "dev" ? `${1 + Math.floor(r() * 12)}/${1 + Math.floor(r() * 28)}/19${50 + Math.floor(r() * 49)}` : pick(r, [`March ${1 + Math.floor(r() * 28)}, 19${60 + Math.floor(r() * 39)}`, `19${60 + Math.floor(r() * 39)}-0${1 + Math.floor(r() * 9)}-1${Math.floor(r() * 9)}`]),
    MRN: digits(r, 8),
    ADDRESS: `${1 + Math.floor(r() * 9000)} ${pick(r, STREETS)} ${pick(r, SUFFIX)}`,
    CITYLINE: `${city}, ${st} ${zip}`,
    IP: `10.${Math.floor(r() * 255)}.${Math.floor(r() * 255)}.${1 + Math.floor(r() * 250)}`,
    AWS: "AKIA" + alnum(r, 16, "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"),
    OPENAI: "sk-proj-" + alnum(r, 40),
    GITHUB: "ghp_" + alnum(r, 36),
    JWT: "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiI" + alnum(r, 20) + "." + alnum(r, 30),
    STRIPE: "sk_live_" + alnum(r, 24),
    PASSWORD: pick(r, ["Hunter2024!", "Winter#Sun88", "p@ssW0rd-92", "Blue$Fargo7", "Tr0ub4dor&3"]),
    CONN: `postgres://admin:${alnum(r, 10)}@db.internal.${pick(r, ["acme", "clinic"])}.net:5432/prod`,
    IBAN: iban(r),
    GITLAB: "glpat-" + alnum(r, 20),
    HF: "hf_" + alnum(r, 34),
    SLACK: "xoxb-" + digits(r, 11) + "-" + alnum(r, 24),
    BEARER: alnum(r, 32),
    ENVPW: pick(r, ["Gr33n!Tea", "Summer_2026x", "c0rnfield#9"]),
    PASSPORT: pick(r, ["X", "K", "P"]) + digits(r, 8),
    ETH: "0x" + alnum(r, 40, "0123456789abcdef"),
    AWSURL: `https://${pick(r, ["acme", "clinic"])}-files.s3.amazonaws.com/report.pdf?X-Amz-Signature=${alnum(r, 32, "0123456789abcdef")}`,
    MAC: Array.from({ length: 6 }, () => alnum(r, 2, "0123456789ABCDEF")).join(":"),
  };
  return v;
}

// [template, {SLOT: TYPE}] -- TYPE is the expected redaction type.
const T = { GITLAB: "API_KEY", HF: "API_KEY", SLACK: "API_KEY", BEARER: "API_KEY", ENVPW: "PASSWORD", PASSPORT: "GOVERNMENT_ID", ETH: "CRYPTO_WALLET", AWSURL: "SECRET_URL", MAC: "IP_ADDRESS", NAME: "NAME", NAME2: "NAME", FIRSTNAME: "NAME", EMAIL: "EMAIL", PHONE: "PHONE", SSN: "SSN", CARD: "CREDIT_CARD", DOB: "DATE_OF_BIRTH", MRN: "ACCOUNT_ID", ADDRESS: "ADDRESS", CITYLINE: "ADDRESS", IP: "IP_ADDRESS", AWS: "API_KEY", OPENAI: "API_KEY", GITHUB: "API_KEY", JWT: "API_KEY", STRIPE: "API_KEY", PASSWORD: "PASSWORD", CONN: "CONNECTION_STRING", IBAN: "IBAN" };

const DEV_TEMPLATES = [
  "Can you make this email more polite? Hi {FIRSTNAME}, I still haven't received the report. Please send it to {EMAIL} or call {PHONE}. Thanks, me. (ref: version 2.4.1)",
  "Summarize this note: Patient {NAME}, DOB {DOB}, MRN {MRN}, presented with chest pain. Follow up in 2 weeks. Room 214.",
  "Why does my script fail? AWS key {AWS} and the error is on line 42 of app.py (Python 3.11).",
  "Write a cover letter. My name is {NAME}, I live at {ADDRESS}, {CITYLINE}, phone {PHONE}, email {EMAIL}.",
  "Help me dispute a charge. My card {CARD} was billed $49.99 twice on order #A10442.",
  "Fix this config:\nDB_URL={CONN}\nTIMEOUT=30\nRETRIES=3",
  "My SSN is {SSN}, is it safe to put on the W-4? Also my employer EIN starts with 41-.",
  "Draft a reply to my coworker {NAME} about the server at {IP} being down since 9:30.",
  "Translate to Spanish: Dear {NAME}, your appointment is confirmed for 3:15 pm. Thanks, front desk.",
  "Debug: curl -H 'Authorization: Bearer {OPENAI}' https://api.example.com/v1/models returns 401",
  "The wifi password: {PASSWORD} doesn't work for guests, how do I reset the router (model AX3000)?",
  "Rewrite: Thanks,\n{NAME}\nSenior Analyst, Building 7",
];

const TEST_TEMPLATES = [
  "Please proofread this message before I send it to {NAME2}: \"Hello, I'm following up on invoice 2026-118. You can reach me at {PHONE} or {EMAIL}.\"",
  "Convert this intake form to a table. Name: {NAME}. Date of birth: {DOB}. Medical record number: {MRN}. Address: {ADDRESS}, {CITYLINE}.",
  "My GitHub action is failing, here is the token I used: {GITHUB} - the workflow runs on ubuntu-22.04.",
  "Explain this JWT and whether it's expired: {JWT}",
  "Is this Stripe setup right? stripe.api_key = \"{STRIPE}\" and price is 19.00 USD.",
  "I wired money to IBAN {IBAN} last week and it bounced, what should I tell the bank? Reference 7781-22.",
  "Write a reference letter for my student {NAME}. She can be contacted at {EMAIL}. Reply with 3 paragraphs.",
  "Our app logs show logins from {IP} at 03:12 UTC, ISBN 978-0-13-468599-1 was the book being searched. Is that suspicious?",
  "Help me write to Dr. {NAME} asking to move my appointment. My social security number is {SSN} if they need it.",
  "Format this receipt: Visa ending 4417, full number {CARD}, total $1,204.50, uuid 550e8400-e29b-41d4-a716-446655440000.",
  "Our staging DB is {CONN}, and the password is {PASSWORD}. Why can't the app connect on port 5432?",
  "Make this sound more professional:\nhey can u send the docs to my wife {NAME} at {EMAIL}, thx\nBest regards,\n{NAME2}",
  "I'm {FIRSTNAME}... wait, how many tokens is this prompt? Version 3.2.0 of the SDK is installed, build 2026.11.30.",
];

// Written after the rules were finished and run once; never used for tuning.
const HOLDOUT_TEMPLATES = [
  "Can you help me reply to {NAME}? She wrote from {EMAIL} asking if we can meet Tuesday at 4.",
  "Clean up this CSV row: {NAME},{EMAIL},{PHONE},{ADDRESS},{CITYLINE}",
  "My .env has:\nGITLAB_TOKEN={GITLAB}\nDB_PASSWORD={ENVPW}\nPORT=8080\nWhat's wrong with the CI job?",
  "curl -H \"Authorization: Bearer {BEARER}\" https://api.internal.example/v2/users?page=3 returns 403",
  "Write a short bio. I'm {FIRSTNAME}, a nurse in {CITYLINE}, phone {PHONE}.",
  "Why does this fail? from huggingface_hub import login; login(\"{HF}\") # python 3.12",
  "Our Slack bot token {SLACK} stopped working after we rotated secrets on 2026-11-02.",
  "I need to renew my passport number {PASSPORT} before the trip on June 3. What documents do I need?",
  "Send 0.5 ETH to {ETH} or should I wait? Gas is 12 gwei.",
  "This signed link expires soon, can you summarize the PDF? {AWSURL}",
  "The device with MAC {MAC} and IP {IP} keeps dropping off the network (switch port 14).",
  "Please review: Patient {NAME} (DOB {DOB}) called about refill #4471. Callback {PHONE}. -- {NAME2}, RN",
  "Translate to Bengali: Hello {NAME}, your card ending 4417 was charged $25.00 for order 2026-0419.",
];

function fill(template, values) {
  const gold = [];
  let out = "", last = 0;
  const re = /\{([A-Z0-9]+)\}/g;
  let m;
  while ((m = re.exec(template))) {
    out += template.slice(last, m.index);
    const val = values[m[1]];
    gold.push({ type: T[m[1]], start: out.length, end: out.length + val.length, value: val });
    out += val;
    last = m.index + m[0].length;
  }
  out += template.slice(last);
  return { text: out, gold };
}

function build(split = "test", n = 300, seed) {
  const SPLITS = { dev: [DEV_TEMPLATES, 1], test: [TEST_TEMPLATES, 2], holdout: [HOLDOUT_TEMPLATES, 3] };
  if (!SPLITS[split]) throw new Error("split must be dev, test or holdout");
  const [templates, defSeed] = SPLITS[split];
  const r = rng(seed != null ? seed : defSeed);
  const out = [];
  for (let i = 0; i < n; i++) {
    const t = templates[i % templates.length];
    out.push(fill(t, makeValues(r, split)));
  }
  return out;
}

module.exports = { build, DEV_TEMPLATES, TEST_TEMPLATES, HOLDOUT_TEMPLATES };
