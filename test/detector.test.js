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

test("types can be switched off", () => {
  assert.deepStrictEqual(PS.findAll("a@b.co 512-48-9921", { types: ["SSN"] }).map((f) => f.type), ["SSN"]);
});

test("held-out evaluation beats the simple regex baseline", () => {
  const r = run("test", 200);
  assert.ok(r.ours.recall > 0.9 && r.ours.recall > r.base.recall + 0.5);
  assert.ok(r.ours.precision >= 0.98);
});
