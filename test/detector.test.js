"use strict";
const test = require("node:test");
const assert = require("node:assert");
const PS = require("../extension/detector.js");
const { run } = require("../eval/evaluate.js");

const types = (t) => PS.findAll(t).map((f) => f.type);
const values = (t) => PS.findAll(t).map((f) => f.value);

test("emails, phones, SSNs", () => {
  assert.deepStrictEqual(types("mail a.b@x.org or call (701) 555-0142, SSN 512-48-9921"), ["EMAIL", "PHONE", "SSN"]);
  assert.ok(values("ring +44 20 7946 0958 today").includes("+44 20 7946 0958"));
});

test("credit cards need a valid Luhn checksum", () => {
  assert.deepStrictEqual(types("card 4111 1111 1111 1111"), ["CREDIT_CARD"]);
  assert.deepStrictEqual(types("card 4111 1111 1111 1112"), []);
});

test("API keys, tokens, passwords and connection strings", () => {
  for (const s of ["AKIAIOSFODNN7EXAMPLE", "ghp_" + "a".repeat(36), "sk-proj-" + "b1".repeat(15), "sk_live_" + "c2".repeat(10),
    "xoxb-1234567890-abcdefghij", "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abcdefghijkl"]) {
    assert.deepStrictEqual(types("key: " + s), ["API_KEY"], s);
  }
  assert.deepStrictEqual(values("my password is Blue$Fargo7."), ["Blue$Fargo7"]);
  assert.deepStrictEqual(types("db postgres://admin:pw123@db.local:5432/app"), ["CONNECTION_STRING"]);
  assert.deepStrictEqual(types("a password-protected zip"), []);
});

test("names from context, titles, sign-offs and later mentions", () => {
  const t = "Please email my manager Kevin Okafor today. Dr. Priya Shah agreed. Okafor will reply.\nThanks,\nMaria Gomez";
  assert.deepStrictEqual(values(t).sort(), ["Kevin Okafor", "Maria Gomez", "Okafor", "Priya Shah"].sort());
});

test("medical and ID context", () => {
  const f = PS.findAll("Patient John Smith, DOB 03/14/1962, MRN 00482913, 1420 Elm Street Apt 4B, St. Cloud, MN 56301");
  assert.deepStrictEqual(f.map((x) => x.type), ["NAME", "DATE_OF_BIRTH", "ACCOUNT_ID", "ADDRESS", "ADDRESS"]);
});

test("look-alikes are left alone", () => {
  const clean = "Version 1.2.3, build 2026.11.30, order #A12345, ISBN 978-0-13-468599-1, uuid 550e8400-e29b-41d4-a716-446655440000, " +
    "pi 3.14159, Hello World, Dear Hiring Manager, Student Union, ChatGPT, New York, $1,204.50, port 5432";
  assert.deepStrictEqual(PS.findAll(clean), []);
});

test("redaction is consistent and reversible", () => {
  const t = "John Smith (john@x.com) wrote to john@x.com about John Smith.";
  const r = PS.redact(t);
  assert.strictEqual(r.text, "[NAME_1] ([EMAIL_1]) wrote to [EMAIL_1] about [NAME_1].");
  assert.strictEqual(PS.restore(r.text, r.mapping), t);
  const r2 = PS.redact("Ask john@x.com again", { mapping: r.mapping });
  assert.strictEqual(r2.text, "Ask [EMAIL_1] again");
});

test("labelled values are caught even in unusual or fake formats", () => {
  const t = "Michael Scott (m.scott@dunder.com, +1 555-0199, SSN 000-12-3456). Fax: 701.555.0143. SSN: ***-**-6789";
  assert.deepStrictEqual(types(t), ["NAME", "EMAIL", "PHONE", "SSN", "PHONE", "SSN"]);
});

test("names after a verb at the start of a sentence", () => {
  assert.deepStrictEqual(values("Call Priya Patel tomorrow. Contact John Smith too."), ["Priya Patel", "John Smith"]);
  assert.deepStrictEqual(values("Call Customer Support. Contact Hiring Manager Today."), []);
});

test("bank, legal, medical and developer identifiers", () => {
  assert.deepStrictEqual(values("SWIFT: DEUTDEFF500"), ["DEUTDEFF500"]);
  assert.deepStrictEqual(types("Case No. 2023-CV-01234 and 1:23-cv-04567"), ["ACCOUNT_ID", "ACCOUNT_ID"]);
  assert.deepStrictEqual(types("NPI: 1234567893"), ["ACCOUNT_ID"]);
  for (const s of ["whsec_" + "a1".repeat(16), "gsk_" + "Ab3".repeat(15), "lin_api_" + "x9".repeat(20), "sbp_" + "a1".repeat(20)]) {
    assert.deepStrictEqual(types("token " + s), ["API_KEY"], s);
  }
  assert.deepStrictEqual(types("post to https://hooks.slack.com/services/T0000/B0000/XXXXXXXXXXXXXXXXXXXXXXXX"), ["SECRET_URL"]);
  assert.deepStrictEqual(PS.findAll("The SWIFT network, case study 4, phone call at 3pm, +1 vote"), []);
});

test("custom words: always hide, and never-flag via skip", () => {
  const r = PS.redact("Project Bluebird for ACME; acme said Bluebirds fly. kevin@acme.io", { terms: ["Project Bluebird", "Acme"] });
  assert.strictEqual(r.text, "[CUSTOM_1] for [CUSTOM_2]; [CUSTOM_2] said Bluebirds fly. [EMAIL_1]");
  assert.deepStrictEqual(PS.findAll("Ask Jordan Peterson", { skip: (f) => f.value === "Jordan Peterson" }), []);
  assert.ok(!PS.TYPES.includes("CUSTOM"));
});

test("resume header: street direction, profile links, ORCID", () => {
  const t = "1119 19th St S, Moorhead, MN 56560 · linkedin.com/in/jane-doe · github.com/janedoe/tools · ORCID 0000-0002-1825-0097";
  assert.deepStrictEqual(values(t), ["1119 19th St S", "Moorhead, MN 56560", "linkedin.com/in/jane-doe", "github.com/janedoe/tools", "0000-0002-1825-0097"]);
  assert.deepStrictEqual(PS.findAll("See github.com/features, https://x.com/home and ORCID 0000-0002-1825-0098"), []);
});

test("types can be switched off", () => {
  assert.deepStrictEqual(PS.findAll("a@b.co 512-48-9921", { types: ["SSN"] }).map((f) => f.type), ["SSN"]);
});

test("held-out evaluation beats the simple regex baseline", () => {
  const r = run("test", 200);
  assert.ok(r.ours.recall > 0.9 && r.ours.recall > r.base.recall + 0.5);
  assert.ok(r.ours.precision >= 0.98);
});
