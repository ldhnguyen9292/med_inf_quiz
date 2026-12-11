const test = require("node:test");
const assert = require("node:assert");
const { Duel, damageFor, ANSWER_MS, PAUSE_MS, COUNTDOWN_MS, MAX_HP } = require("../duel/engine");

function makeQuestions(n) {
  return Array.from({ length: n }, (_, i) => ({
    id: "q" + i, lecture: "x", q: "Question " + i,
    options: ["A" + i, "B" + i, "C" + i, "D" + i], answer: i % 4, explanation: "Because " + i,
  }));
}
// Deterministic setup: both seats joined, picked, ready; returns helpers.
function setup(n = 40) {
  const clock = { t: 1000 };
  let seed = 42;
  const rng = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const d = new Duel({ questions: makeQuestions(n), now: () => clock.t, rng });
  d.join("An"); d.join("Binh");
  d.setCharacter(0, "doctor"); d.setCharacter(1, "robot");
  d.setReady(0); d.setReady(1);
  const startQuestion = () => { clock.t = d.nextAt(); return d.tick().find(e => e.type === "question"); };
  const q = startQuestion();
  return { d, clock, q, startQuestion };
}
// The correct option index in the shuffled order, read from engine internals for tests only.
const correctOf = d => d.round.correctIndex;
const wrongOf = d => (d.round.correctIndex + 1) % 4;
const finishPause = (d, clock) => { clock.t = d.nextAt(); return d.tick(); };

test("damage by combo", () => {
  assert.deepStrictEqual(damageFor(1), { damage: 15, shots: 1 });
  assert.deepStrictEqual(damageFor(2), { damage: 20, shots: 2 });
  assert.deepStrictEqual(damageFor(3), { damage: 30, shots: 3 });
  assert.deepStrictEqual(damageFor(5), { damage: 30, shots: 3 });
  assert.strictEqual(ANSWER_MS, 15000); assert.strictEqual(PAUSE_MS, 4000);
  assert.strictEqual(COUNTDOWN_MS, 3000); assert.strictEqual(MAX_HP, 100);
});

test("both ready -> countdown, then a 15 s question", () => {
  const clock = { t: 0 };
  const d = new Duel({ questions: makeQuestions(5), now: () => clock.t });
  d.join("An"); d.join("Binh");
  d.setCharacter(0, "ninja"); d.setCharacter(1, "wizard");
  assert.strictEqual(d.phase, "lobby");
  d.setReady(0);
  assert.strictEqual(d.phase, "lobby");
  const ev = d.setReady(1);
  assert.strictEqual(d.phase, "countdown");
  assert.deepStrictEqual(ev, [{ type: "countdown", endsAt: 3000 }]);
  clock.t = 3000;
  const q = d.tick().find(e => e.type === "question");
  assert.strictEqual(q.idx, 1);
  assert.strictEqual(q.deadline, 18000);
  assert.strictEqual(q.options.length, 4);
  assert.ok(!("correctIndex" in q));
});

test("ready needs a character", () => {
  const d = new Duel({ questions: makeQuestions(5) });
  d.join("An"); d.join("Binh");
  d.setReady(0); d.setReady(1);
  assert.strictEqual(d.phase, "lobby");
});

test("invalid character id is rejected", () => {
  const d = new Duel({ questions: makeQuestions(5) });
  d.join("An");
  assert.throws(() => d.setCharacter(0, "dragon"), /character/);
});

test("first correct answer wins the round and deals 15", () => {
  const { d } = setup();
  const ev = d.answer(0, 1, correctOf(d));
  const r = ev.find(e => e.type === "round");
  assert.strictEqual(r.winner, 0);
  assert.deepStrictEqual(r.hp, [100, 85]);
  assert.strictEqual(r.combo, 1);
  assert.strictEqual(r.shots, 1);
  assert.strictEqual(d.phase, "pause");
});

test("three wins in a row: 15 + 20 + 30, third has 3 shots", () => {
  const { d, clock } = setup();
  const shots = [];
  for (let i = 1; i <= 3; i++) {
    const r = d.answer(0, i, correctOf(d)).find(e => e.type === "round");
    shots.push(r.shots);
    finishPause(d, clock);
  }
  assert.deepStrictEqual(shots, [1, 2, 3]);
  assert.strictEqual(d.players[1].hp, 35);
  assert.strictEqual(d.players[0].combo, 3);
});

test("wrong then opponent correct: opponent wins, combo of the wrong player resets", () => {
  const { d, clock } = setup();
  d.answer(0, 1, correctOf(d)); finishPause(d, clock); // seat 0 combo 1
  const ev1 = d.answer(0, 2, wrongOf(d));
  assert.deepStrictEqual(ev1, [{ type: "answered", seat: 0 }]);
  const r = d.answer(1, 2, correctOf(d)).find(e => e.type === "round");
  assert.strictEqual(r.winner, 1);
  assert.strictEqual(d.players[0].combo, 0);
  assert.strictEqual(d.players[1].combo, 1);
  assert.deepStrictEqual(r.hp, [85, 85]);
});

test("both wrong: round ends at once, nobody moves, combos reset", () => {
  const { d, clock } = setup();
  d.answer(1, 1, correctOf(d)); finishPause(d, clock); // seat 1 combo 1
  d.answer(0, 2, wrongOf(d));
  const r = d.answer(1, 2, wrongOf(d)).find(e => e.type === "round");
  assert.strictEqual(r.winner, null);
  assert.strictEqual(r.damage, 0);
  assert.deepStrictEqual(r.hp, [85, 100]); // unchanged since round 1
  assert.deepStrictEqual(d.players.map(p => p.combo), [0, 0]);
  assert.deepStrictEqual(r.picks, [wrongOf(d), wrongOf(d)]);
});

test("timeout: nobody answers within 10 s", () => {
  const { d, clock } = setup();
  clock.t += 15000;
  const r = d.tick().find(e => e.type === "round");
  assert.strictEqual(r.winner, null);
  assert.deepStrictEqual(r.picks, [null, null]);
});

test("Review Focus 1: two correct answers in one round -> only the first wins", () => {
  const { d } = setup();
  const first = d.answer(0, 1, correctOf(d));
  const second = d.answer(1, 1, correctOf(d));
  assert.strictEqual(first.filter(e => e.type === "round").length, 1);
  assert.deepStrictEqual(second, []);
  assert.deepStrictEqual(d.players.map(p => p.hp), [100, 85]);
});

test("Review Focus 2: stale round, pause, or late answers are ignored", () => {
  const { d, clock } = setup();
  assert.deepStrictEqual(d.answer(0, 2, correctOf(d)), []); // wrong round idx
  clock.t += 15000; // deadline passed, not yet ticked
  assert.deepStrictEqual(d.answer(0, 1, correctOf(d)), []);
  d.tick(); // -> pause
  assert.strictEqual(d.phase, "pause");
  assert.deepStrictEqual(d.answer(1, 1, correctOf(d)), []);
  assert.deepStrictEqual(d.players.map(p => p.hp), [100, 100]);
});

test("Review Focus 5: a second answer from the same player is ignored", () => {
  const { d } = setup();
  d.answer(0, 1, wrongOf(d));
  assert.deepStrictEqual(d.answer(0, 1, correctOf(d)), []);
  assert.deepStrictEqual(d.players.map(p => p.hp), [100, 100]);
  assert.strictEqual(d.phase, "question");
});

test("K.O.: after the pause an over event with the full review", () => {
  const { d, clock } = setup();
  let rounds = 0, over;
  while (!over) {
    d.answer(1, d.round.idx, correctOf(d)); rounds++;
    over = finishPause(d, clock).find(e => e.type === "over");
  }
  assert.strictEqual(over.winner, 1);
  assert.strictEqual(d.players[0].hp, 0);
  assert.strictEqual(d.phase, "over");
  assert.strictEqual(over.review.length, rounds);
  assert.ok(over.review.every(r => r.explanation.startsWith("Because")));
  assert.ok(over.review.every(r => r.options.length === 4 && r.correctIndex >= 0));
});

test("questions do not repeat until the bank is exhausted, then reshuffle", () => {
  const { d, clock } = setup(5);
  const ids = [d.round.question.id];
  for (let i = 0; i < 6; i++) {
    clock.t = d.nextAt(); d.tick(); // timeout -> pause
    clock.t = d.nextAt(); d.tick(); // next question
    ids.push(d.round.question.id);
  }
  assert.strictEqual(new Set(ids.slice(0, 5)).size, 5);
  assert.strictEqual(ids.length, 7);
});

test("snapshot during a question hides the answer", () => {
  const { d } = setup();
  const s = d.snapshot(0);
  assert.strictEqual(s.phase, "question");
  assert.strictEqual(s.round.idx, 1);
  assert.ok(!("correctIndex" in s.round));
  assert.strictEqual(JSON.stringify(s).includes("explanation"), false);
  assert.strictEqual(s.players[1].name, "Binh");
});

test("a third seat cannot join", () => {
  const d = new Duel({ questions: makeQuestions(3) });
  assert.strictEqual(d.join("An"), 0);
  assert.strictEqual(d.join("Binh"), 1);
  assert.throws(() => d.join("Chi"), /full/);
});

test("rematch resets HP, combo and review, keeps characters", () => {
  const { d, clock } = setup();
  let over;
  while (!over) { d.answer(0, d.round.idx, correctOf(d)); over = finishPause(d, clock).find(e => e.type === "over"); }
  const ev = d.rematch();
  assert.strictEqual(ev[0].type, "countdown");
  assert.deepStrictEqual(d.players.map(p => [p.hp, p.combo, p.char]), [[100, 0, "doctor"], [100, 0, "robot"]]);
  assert.strictEqual(d.review.length, 0);
});
