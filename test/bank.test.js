const test = require("node:test");
const assert = require("node:assert");
const { loadBank, pickSet } = require("../duel/bank");

const FINAL = new Set(["genome", "infrastructure", "bioinformatics", "data_analysis", "sequencing", "alphagenome"]);

test("loadBank keeps only valid MCQs", () => {
  const bank = loadBank();
  assert.ok(bank.questions.length >= 479); // 208 midterm MCQ + 271 final MCQ
  for (const q of bank.questions) {
    assert.ok(Array.isArray(q.options) && q.options.length >= 2, q.id);
    assert.ok(q.answer >= 0 && q.answer < q.options.length, q.id);
    assert.ok(!("type" in q) || q.type === "mcq", q.id);
  }
});

test("pickSet final has the 287 final-exam questions", () => {
  const final = pickSet(loadBank(), "final");
  assert.strictEqual(final.length, 287);
  for (const q of final) assert.ok(FINAL.has(q.lecture), q.lecture);
});

test("pickSet all = final + midterm", () => {
  const b = loadBank();
  assert.strictEqual(pickSet(b, "all").length, pickSet(b, "final").length + pickSet(b, "midterm").length);
});
