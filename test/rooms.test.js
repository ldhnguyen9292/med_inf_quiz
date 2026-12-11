const test = require("node:test");
const assert = require("node:assert");
const path = require("path");
const WebSocket = require("ws");
const { createServer } = require("../server");
const { createRooms } = require("../duel/rooms");

const bank = {
  lectures: [{ slug: "x", exam: "final" }],
  questions: Array.from({ length: 30 }, (_, i) => ({
    id: "q" + i, lecture: "x", q: "Q" + i, options: ["a", "b", "c", "d"], answer: i % 4, explanation: "e" + i,
  })),
};

// Fake clock + manually fired timers.
function harness(opts = {}) {
  const clock = { t: 1000 };
  const timers = new Map(); let nextId = 1;
  const setTimer = (fn, ms) => { const id = nextId++; timers.set(id, { fn, at: clock.t + ms }); return id; };
  const clearTimer = id => timers.delete(id);
  // Fire the earliest pending timer whose time is <= limit (or the earliest at all).
  const fireNext = (pred = () => true) => {
    const list = [...timers.entries()].filter(([, v]) => pred(v)).sort((a, b) => a[1].at - b[1].at);
    if (!list.length) throw new Error("no timer");
    const [id, tm] = list[0];
    timers.delete(id); clock.t = Math.max(clock.t, tm.at); tm.fn();
  };
  const rooms = createRooms({ bank, now: () => clock.t, setTimer, clearTimer, graceMs: 30000, ...opts });
  const server = createServer({ root: path.join(__dirname, ".."), onSocket: ws => rooms.handle(ws) });
  return { clock, timers, fireNext, rooms, server };
}

function listen(server) {
  return new Promise(r => server.listen(0, () => r(`ws://127.0.0.1:${server.address().port}/ws`)));
}

function client(url) {
  const ws = new WebSocket(url);
  const inbox = [];
  const waiters = [];
  ws.on("message", raw => {
    const m = JSON.parse(raw);
    inbox.push(m);
    for (const w of waiters.slice()) if (w.pred(m)) { waiters.splice(waiters.indexOf(w), 1); w.resolve(m); }
  });
  const opened = new Promise(r => ws.on("open", r));
  return {
    ws, inbox,
    send: async o => { await opened; ws.send(JSON.stringify(o)); },
    next(pred) {
      const found = inbox.find(pred);
      if (found) { inbox.splice(inbox.indexOf(found), 1); return Promise.resolve(found); }
      return new Promise((resolve, reject) => {
        const w = { pred: m => pred(m) && (inbox.splice(inbox.indexOf(m), 1), true), resolve };
        waiters.push(w);
        setTimeout(() => reject(new Error("timeout waiting")), 2000);
      });
    },
    close: () => new Promise(r => { if (ws.readyState === WebSocket.CLOSED) return r(); ws.on("close", r); ws.close(); }),
  };
}
const isEv = type => m => m.t === "event" && m.ev.type === type;
const settle = () => new Promise(r => setTimeout(r, 50));

async function twoPlayers(h) {
  const url = await listen(h.server);
  const a = client(url), b = client(url);
  await a.send({ t: "create", name: "An", set: "final" });
  const ja = await a.next(m => m.t === "joined");
  await b.send({ t: "join", code: ja.code, name: "Binh" });
  const jb = await b.next(m => m.t === "joined");
  return { url, a, b, ja, jb };
}

async function startMatch(h, a, b) {
  await a.send({ t: "char", id: "doctor" });
  await b.send({ t: "char", id: "ninja" });
  await a.send({ t: "ready" });
  await b.send({ t: "ready" });
  await a.next(isEv("countdown"));
  await settle();
  h.fireNext(); // countdown end
  return Promise.all([a.next(isEv("question")), b.next(isEv("question"))]);
}

test("create gives a 4-letter code; second player joins; both see 2 players", async () => {
  const h = harness();
  try {
    const { a, b, ja, jb } = await twoPlayers(h);
    assert.match(ja.code, /^[ABCDEFGHJKLMNPQRSTUVWXYZ]{4}$/);
    assert.strictEqual(ja.seat, 0); assert.strictEqual(jb.seat, 1);
    assert.ok(ja.token && jb.token && ja.token !== jb.token);
    const sa = await a.next(m => m.t === "state" && m.players.length === 2);
    const sb = await b.next(m => m.t === "state" && m.players.length === 2);
    assert.strictEqual(sa.players[1].name, "Binh");
    assert.strictEqual(sb.you, 1);
    await a.close(); await b.close();
  } finally { h.server.close(); }
});

test("unknown room code -> Vietnamese error", async () => {
  const h = harness();
  try {
    const c = client(await listen(h.server));
    await c.send({ t: "join", code: "ZZZZ", name: "X" });
    const e = await c.next(m => m.t === "error");
    assert.strictEqual(e.msg, "Room not found");
    await c.close();
  } finally { h.server.close(); }
});

test("Review Focus 3: a third phone gets 'room full' and the match is unaffected", async () => {
  const h = harness();
  try {
    const { url, a, b, ja } = await twoPlayers(h);
    await settle(); a.inbox.length = 0; b.inbox.length = 0;
    const c = client(url);
    await c.send({ t: "join", code: ja.code, name: "Chi" });
    const e = await c.next(m => m.t === "error");
    assert.strictEqual(e.msg, "This room already has 2 players");
    await settle();
    assert.deepStrictEqual(a.inbox, []); assert.deepStrictEqual(b.inbox, []);
    await a.close(); await b.close(); await c.close();
  } finally { h.server.close(); }
});

test("full flow: question goes to both without the answer; answering ends the round", async () => {
  const h = harness();
  try {
    const { a, b } = await twoPlayers(h);
    const [qa, qb] = await startMatch(h, a, b);
    assert.strictEqual(qa.ev.idx, 1);
    assert.deepStrictEqual(qa.ev.options, qb.ev.options);
    assert.ok(!("correctIndex" in qa.ev));
    await a.send({ t: "answer", idx: 1, option: 0 });
    await b.send({ t: "answer", idx: 1, option: 1 });
    await a.send({ t: "answer", idx: 1, option: 2 }); // ignored: seat 0 already answered
    const r = await a.next(isEv("round"));
    assert.ok(r.ev.winner === null || r.ev.winner === 0 || r.ev.winner === 1);
    assert.ok(Number.isInteger(r.ev.correctIndex));
    await a.close(); await b.close();
  } finally { h.server.close(); }
});

test("Review Focus 4: reconnect with token resumes the seat; 30 s away -> opponent wins", async () => {
  const h = harness();
  try {
    const { url, a, b, ja, jb } = await twoPlayers(h);
    await startMatch(h, a, b);
    await b.close();
    const peer = await a.next(m => m.t === "peer");
    assert.deepStrictEqual([peer.seat, peer.connected], [1, false]);

    const b2 = client(url);
    await b2.send({ t: "resume", code: ja.code, token: jb.token });
    const s = await b2.next(m => m.t === "state");
    assert.strictEqual(s.you, 1);
    assert.strictEqual(s.phase, "question");
    assert.strictEqual((await a.next(m => m.t === "peer")).connected, true);

    await b2.close();
    await a.next(m => m.t === "peer" && !m.connected);
    h.fireNext(v => v.at - h.clock.t >= 30000 - 1); // grace timer
    const over = await a.next(isEv("over"));
    assert.strictEqual(over.ev.winner, 0);
    await a.close();
  } finally { h.server.close(); }
});

test("resume with a bad token is refused", async () => {
  const h = harness();
  try {
    const { url, a, b, ja } = await twoPlayers(h);
    const c = client(url);
    await c.send({ t: "resume", code: ja.code, token: "nope" });
    assert.strictEqual((await c.next(m => m.t === "error")).msg, "Room not found");
    await a.close(); await b.close(); await c.close();
  } finally { h.server.close(); }
});

test("rematch starts only when both players ask", async () => {
  const h = harness();
  try {
    const { a, b, ja } = await twoPlayers(h);
    await startMatch(h, a, b);
    const duel = h.rooms.peek(ja.code); // test-only peek at the answer
    let over = null;
    for (let i = 0; i < 20 && !over; i++) {
      await a.send({ t: "answer", idx: duel.round.idx, option: duel.round.correctIndex });
      await a.next(isEv("round"));
      await settle();
      h.fireNext(); // pause end
      await settle();
      over = a.inbox.find(isEv("over"));
    }
    assert.ok(over, "match should end");
    await a.send({ t: "rematch" });
    const s = await b.next(m => m.t === "state" && m.rematch && m.rematch[0]);
    assert.strictEqual(s.phase, "over");
    await b.send({ t: "rematch" });
    await a.next(isEv("countdown"));
    await a.close(); await b.close();
  } finally { h.server.close(); }
});

test("ping -> pong with server time", async () => {
  const h = harness();
  try {
    const c = client(await listen(h.server));
    await c.send({ t: "ping", c: 5 });
    const p = await c.next(m => m.t === "pong");
    assert.deepStrictEqual([p.c, p.s], [5, 1000]);
    await c.close();
  } finally { h.server.close(); }
});

// ---------------- review fixes ----------------
const within = (h, ms) => v => Math.abs(v.at - h.clock.t - ms) < 5;

test("review #2: creating again on the same socket does not leave rooms behind", async () => {
  const h = harness();
  try {
    const a = client(await listen(h.server));
    for (let i = 0; i < 5; i++) { await a.send({ t: "create", name: "An" }); await a.next(m => m.t === "joined"); }
    assert.strictEqual(h.rooms.size(), 1);
    await a.close();
  } finally { h.server.close(); }
});

test("review #2: a global room cap refuses new rooms", async () => {
  const h = harness({ maxRooms: 1 });
  try {
    const url = await listen(h.server);
    const a = client(url), b = client(url);
    await a.send({ t: "create", name: "An" }); await a.next(m => m.t === "joined");
    await b.send({ t: "create", name: "Binh" });
    assert.strictEqual((await b.next(m => m.t === "error")).msg, "Server is busy, please try again later");
    assert.strictEqual(h.rooms.size(), 1);
    await a.close(); await b.close();
  } finally { h.server.close(); }
});

test("review #3: a silent socket is dropped by the heartbeat sweep", async () => {
  const h = harness({ staleMs: 25000 });
  try {
    const { a, b } = await twoPlayers(h);
    await startMatch(h, a, b);
    h.clock.t += 26000;
    await a.send({ t: "ping", c: 1 }); await a.next(m => m.t === "pong");
    h.rooms.sweep();
    const peer = await a.next(m => m.t === "peer");
    assert.deepStrictEqual([peer.seat, peer.connected], [1, false]);
    await a.close();
  } finally { h.server.close(); }
});

test("review #4: leaving the lobby frees the seat for someone else", async () => {
  const h = harness();
  try {
    const { url, a, b, ja } = await twoPlayers(h);
    await b.send({ t: "leave" });
    await a.next(m => m.t === "state" && m.players.length === 1);
    const c = client(url);
    await c.send({ t: "join", code: ja.code, name: "Chi" });
    assert.strictEqual((await c.next(m => m.t === "joined")).seat, 1);
    await a.close(); await b.close(); await c.close();
  } finally { h.server.close(); }
});

test("review #4: a lobby player gone past the grace period frees the seat", async () => {
  const h = harness();
  try {
    const { url, a, b, ja } = await twoPlayers(h);
    await b.close();
    await a.next(m => m.t === "peer" && !m.connected);
    h.fireNext(within(h, 30000));
    await a.next(m => m.t === "state" && m.players.length === 1);
    const c = client(url);
    await c.send({ t: "join", code: ja.code, name: "Chi" });
    await c.next(m => m.t === "joined");
    await a.close(); await c.close();
  } finally { h.server.close(); }
});

test("review #4: host leaving the lobby hands seat 0 to the guest", async () => {
  const h = harness();
  try {
    const { a, b } = await twoPlayers(h);
    await a.send({ t: "leave" });
    const s = await b.next(m => m.t === "state" && m.players.length === 1);
    assert.strictEqual(s.you, 0);
    await b.send({ t: "char", id: "robot" });
    const s2 = await b.next(m => m.t === "state" && m.players[0].char === "robot");
    assert.strictEqual(s2.players[0].name, "Binh");
    await a.close(); await b.close();
  } finally { h.server.close(); }
});

test("review #4: opponent leaving the result screen is announced and blocks rematch", async () => {
  const h = harness();
  try {
    const { a, b, ja } = await twoPlayers(h);
    await startMatch(h, a, b);
    const duel = h.rooms.peek(ja.code);
    while (duel.phase !== "over") {
      await a.send({ t: "answer", idx: duel.round.idx, option: duel.round.correctIndex });
      await a.next(isEv("round")); await settle(); h.fireNext(); await settle();
    }
    await a.next(isEv("over"));
    await b.send({ t: "leave" });
    const peer = await a.next(m => m.t === "peer");
    assert.deepStrictEqual([peer.seat, peer.left], [1, true]);
    await a.send({ t: "rematch" });
    await settle();
    assert.strictEqual(duel.phase, "over");
    await a.close(); await b.close();
  } finally { h.server.close(); }
});

test("review #5: an idle room closes and tells its players", async () => {
  const h = harness({ idleMs: 30 * 60000 });
  try {
    const { a, b } = await twoPlayers(h);
    await settle();
    h.fireNext(within(h, 30 * 60000));
    const m = await a.next(x => x.t === "closed");
    assert.match(m.msg, /closed/);
    assert.strictEqual(h.rooms.size(), 0);
    await a.close(); await b.close();
  } finally { h.server.close(); }
});
