"use strict";
// Binds Duel engines to WebSocket clients: room codes, seats, timers, reconnect.
const crypto = require("crypto");
const { Duel } = require("./engine");
const { pickSet } = require("./bank");

const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ";
const SETS = new Set(["final", "midterm", "all"]);
const ROOM_TTL_MS = 60 * 60 * 1000;
const EMPTY_ROOM_MS = 10 * 60 * 1000;
const MSG = {
  notFound: "Không tìm thấy phòng",
  full: "Phòng đã đủ 2 người",
  bad: "Yêu cầu không hợp lệ",
};

function createRooms({ bank, now = Date.now, setTimer = setTimeout, clearTimer = clearTimeout,
  rng = Math.random, graceMs = 30000 }) {
  const rooms = new Map();

  function newCode() {
    for (;;) {
      let c = "";
      for (let i = 0; i < 4; i++) c += CODE_ALPHABET[crypto.randomInt(CODE_ALPHABET.length)];
      if (!rooms.has(c)) return c;
    }
  }

  const send = (ws, obj) => { if (ws && ws.readyState === 1) ws.send(JSON.stringify(obj)); };

  function stateFor(room, seat) {
    return { t: "state", code: room.code, set: room.set, rematch: room.rematch.slice(),
      ...room.duel.snapshot(seat) };
  }
  function broadcastState(room) { room.seats.forEach((s, i) => send(s.ws, stateFor(room, i))); }
  function broadcastEvents(room, events) {
    for (const ev of events) room.seats.forEach(s => send(s.ws, { t: "event", ev }));
    if (events.some(e => e.type === "over")) room.rematch = [false, false];
  }

  // One timer per room, always aimed at the engine's next phase boundary.
  function schedule(room) {
    if (room.timer) clearTimer(room.timer);
    room.timer = null;
    const at = room.duel.nextAt();
    if (at == null) return;
    room.timer = setTimer(() => {
      room.timer = null;
      broadcastEvents(room, room.duel.tick());
      schedule(room);
    }, Math.max(0, at - now()));
  }

  function destroy(room) {
    if (room.timer) clearTimer(room.timer);
    clearTimer(room.ttl);
    if (room.emptyTimer) clearTimer(room.emptyTimer);
    room.seats.forEach(s => { if (s.grace) clearTimer(s.grace); });
    rooms.delete(room.code);
  }

  function attach(ws, room, seat) {
    const s = room.seats[seat];
    if (s.ws && s.ws !== ws) { s.ws.__room = null; try { s.ws.close(); } catch {} }
    s.ws = ws;
    ws.__room = room; ws.__seat = seat;
    if (s.grace) { clearTimer(s.grace); s.grace = null; }
    if (room.emptyTimer) { clearTimer(room.emptyTimer); room.emptyTimer = null; }
    room.duel.players[seat].connected = true;
    send(ws, { t: "joined", code: room.code, seat, token: s.token, set: room.set });
  }

  function onClose(ws) {
    const room = ws.__room;
    if (!room || !rooms.has(room.code)) return;
    const seat = ws.__seat, s = room.seats[seat];
    if (s.ws !== ws) return;
    s.ws = null;
    room.duel.players[seat].connected = false;
    room.seats.forEach((o, i) => { if (i !== seat) send(o.ws, { t: "peer", seat, connected: false }); });
    s.grace = setTimer(() => {
      s.grace = null;
      if (s.ws) return;
      broadcastEvents(room, room.duel.forfeit(seat));
      schedule(room);
    }, graceMs);
    if (room.seats.every(x => !x.ws)) {
      room.emptyTimer = setTimer(() => destroy(room), EMPTY_ROOM_MS);
    }
  }

  const handlers = {
    create(ws, m) {
      const set = SETS.has(m.set) ? m.set : "final";
      const questions = pickSet(bank, set);
      const code = newCode();
      const room = { code, set, duel: new Duel({ questions, now, rng }), seats: [], timer: null,
        rematch: [false, false], emptyTimer: null };
      room.ttl = setTimer(() => destroy(room), ROOM_TTL_MS);
      rooms.set(code, room);
      const seat = room.duel.join(m.name);
      room.seats[seat] = { token: crypto.randomBytes(12).toString("hex"), ws: null, grace: null };
      attach(ws, room, seat);
      broadcastState(room);
    },
    join(ws, m) {
      const room = rooms.get(String(m.code || "").toUpperCase());
      if (!room) return send(ws, { t: "error", msg: MSG.notFound });
      if (room.seats.length >= 2) return send(ws, { t: "error", msg: MSG.full });
      const seat = room.duel.join(m.name);
      room.seats[seat] = { token: crypto.randomBytes(12).toString("hex"), ws: null, grace: null };
      attach(ws, room, seat);
      broadcastState(room);
    },
    resume(ws, m) {
      const room = rooms.get(String(m.code || "").toUpperCase());
      const seat = room ? room.seats.findIndex(s => s.token === m.token) : -1;
      if (seat < 0) return send(ws, { t: "error", msg: MSG.notFound });
      attach(ws, room, seat);
      send(ws, stateFor(room, seat));
      room.seats.forEach((o, i) => { if (i !== seat) send(o.ws, { t: "peer", seat, connected: true }); });
    },
    char(ws, m, room, seat) {
      room.duel.setCharacter(seat, m.id);
      broadcastState(room);
    },
    ready(ws, m, room, seat) {
      const ev = room.duel.setReady(seat);
      broadcastState(room);
      broadcastEvents(room, ev);
      schedule(room);
    },
    answer(ws, m, room, seat) {
      const ev = room.duel.answer(seat, m.idx, m.option);
      broadcastEvents(room, ev);
      if (ev.length) schedule(room);
    },
    rematch(ws, m, room, seat) {
      if (room.duel.phase !== "over") return;
      room.rematch[seat] = true;
      if (room.rematch.every(Boolean) && room.seats.length === 2) {
        room.rematch = [false, false];
        const ev = room.duel.rematch();
        broadcastState(room);
        broadcastEvents(room, ev);
        schedule(room);
      } else {
        broadcastState(room);
      }
    },
  };
  const NEEDS_ROOM = new Set(["char", "ready", "answer", "rematch"]);

  function handle(ws) {
    ws.on("message", raw => {
      let m;
      try { m = JSON.parse(raw); } catch { return; }
      if (!m || typeof m.t !== "string") return;
      if (m.t === "ping") return send(ws, { t: "pong", c: m.c, s: now() });
      const fn = handlers[m.t];
      if (!fn) return;
      const room = ws.__room;
      if (NEEDS_ROOM.has(m.t) && (!room || !rooms.has(room.code))) return send(ws, { t: "error", msg: MSG.notFound });
      if (!NEEDS_ROOM.has(m.t) && room) onClose(ws); // switching rooms: leave the old seat
      try { fn(ws, m, room, ws.__seat); } catch (e) { send(ws, { t: "error", msg: MSG.bad }); }
    });
    ws.on("close", () => onClose(ws));
  }

  return { handle, size: () => rooms.size, peek: code => rooms.get(code) && rooms.get(code).duel };
}

module.exports = { createRooms };
