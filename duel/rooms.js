"use strict";
// Binds Duel engines to WebSocket clients: room codes, seats, timers, reconnect, limits.
const crypto = require("crypto");
const { Duel } = require("./engine");
const { pickSet } = require("./bank");

const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ";
const SETS = new Set(["final", "midterm", "all"]);
const EMPTY_ROOM_MS = 10 * 60 * 1000;
const MSG = {
  notFound: "Room not found",
  full: "This room already has 2 players",
  busy: "Server is busy, please try again later",
  bad: "Invalid request",
  idle: "The room was closed after 30 minutes of inactivity",
};

function createRooms({ bank, now = Date.now, setTimer = setTimeout, clearTimer = clearTimeout,
  rng = Math.random, graceMs = 30000, maxRooms = 300, idleMs = 30 * 60 * 1000, staleMs = 25000 }) {
  const rooms = new Map();
  const sockets = new Set();

  function newCode() {
    for (let tries = 0; tries < 50; tries++) {
      let c = "";
      for (let i = 0; i < 4; i++) c += CODE_ALPHABET[crypto.randomInt(CODE_ALPHABET.length)];
      if (!rooms.has(c)) return c;
    }
    return null;
  }

  const send = (ws, obj) => { if (ws && ws.readyState === 1) ws.send(JSON.stringify(obj)); };
  const others = (room, seat, obj) => room.seats.forEach((o, i) => { if (i !== seat) send(o.ws, obj); });

  function stateFor(room, seat) {
    return { t: "state", code: room.code, set: room.set, rematch: room.rematch.slice(), left: room.left.slice(),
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

  // Rooms close after idleMs without any player message.
  function touch(room) {
    if (room.idle) clearTimer(room.idle);
    room.idle = setTimer(() => closeRoom(room, MSG.idle), idleMs);
  }

  function destroy(room) {
    if (room.timer) clearTimer(room.timer);
    if (room.idle) clearTimer(room.idle);
    if (room.emptyTimer) clearTimer(room.emptyTimer);
    room.seats.forEach(s => { if (s.grace) clearTimer(s.grace); });
    rooms.delete(room.code);
  }

  function closeRoom(room, msg) {
    room.seats.forEach(s => {
      if (!s.ws) return;
      send(s.ws, { t: "closed", msg });
      s.ws.__room = null;
      try { s.ws.close(); } catch {}
    });
    destroy(room);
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

  function maybeEmpty(room) {
    if (!rooms.has(room.code) || room.seats.some(x => x.ws) || room.emptyTimer) return;
    room.emptyTimer = setTimer(() => destroy(room), EMPTY_ROOM_MS);
  }

  // A player is gone for good (explicit leave, switching rooms, or grace expired).
  function leaveSeat(room, seat) {
    const s = room.seats[seat];
    if (!s || !rooms.has(room.code)) return;
    if (s.grace) { clearTimer(s.grace); s.grace = null; }
    if (s.ws) { s.ws.__room = null; s.ws = null; }
    if (room.duel.phase === "lobby") {
      room.duel.removePlayer(seat);
      room.seats.splice(seat, 1);
      room.left = [false, false];
      room.seats.forEach((o, i) => { if (o.ws) o.ws.__seat = i; });
      if (!room.seats.length) return destroy(room);
      broadcastState(room);
      return maybeEmpty(room);
    }
    room.duel.players[seat].connected = false;
    room.left[seat] = true;
    room.rematch = [false, false];
    broadcastEvents(room, room.duel.forfeit(seat)); // [] when already over
    schedule(room);
    others(room, seat, { t: "peer", seat, connected: false, left: true });
    if (room.left.every(Boolean)) return destroy(room);
    maybeEmpty(room);
  }

  function onClose(ws) {
    sockets.delete(ws);
    const room = ws.__room;
    if (!room || !rooms.has(room.code)) return;
    const seat = ws.__seat, s = room.seats[seat];
    if (!s || s.ws !== ws) return;
    s.ws = null;
    room.duel.players[seat].connected = false;
    others(room, seat, { t: "peer", seat, connected: false });
    s.grace = setTimer(() => { s.grace = null; if (!s.ws) leaveSeat(room, room.seats.indexOf(s)); }, graceMs);
    maybeEmpty(room);
  }

  function newSeat(room, name) {
    const seat = room.duel.join(name);
    room.seats[seat] = { token: crypto.randomBytes(12).toString("hex"), ws: null, grace: null };
    return seat;
  }

  const handlers = {
    create(ws, m) {
      const code = rooms.size < maxRooms ? newCode() : null;
      if (!code) return send(ws, { t: "error", msg: MSG.busy });
      const set = SETS.has(m.set) ? m.set : "final";
      const room = { code, set, duel: new Duel({ questions: pickSet(bank, set), now, rng }), seats: [], timer: null,
        rematch: [false, false], left: [false, false], emptyTimer: null, idle: null };
      rooms.set(code, room);
      touch(room);
      attach(ws, room, newSeat(room, m.name));
      broadcastState(room);
    },
    join(ws, m) {
      const room = rooms.get(String(m.code || "").toUpperCase());
      if (!room) return send(ws, { t: "error", msg: MSG.notFound });
      if (room.seats.length >= 2 || room.duel.phase !== "lobby") return send(ws, { t: "error", msg: MSG.full });
      touch(room);
      attach(ws, room, newSeat(room, m.name));
      broadcastState(room);
    },
    resume(ws, m) {
      const room = rooms.get(String(m.code || "").toUpperCase());
      const seat = room ? room.seats.findIndex(s => s.token === m.token) : -1;
      if (seat < 0 || room.left[seat]) return send(ws, { t: "error", msg: MSG.notFound, resume: true });
      touch(room);
      attach(ws, room, seat);
      send(ws, stateFor(room, seat));
      others(room, seat, { t: "peer", seat, connected: true });
    },
    leave(ws, m, room, seat) { leaveSeat(room, seat); },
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
      if (room.duel.phase !== "over" || room.left.some(Boolean)) return;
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
  const NEEDS_ROOM = new Set(["char", "ready", "answer", "rematch", "leave"]);

  function handle(ws) {
    sockets.add(ws);
    ws.__seen = now();
    ws.on("message", raw => {
      ws.__seen = now();
      let m;
      try { m = JSON.parse(raw); } catch { return; }
      if (!m || typeof m.t !== "string") return;
      if (m.t === "ping") return send(ws, { t: "pong", c: m.c, s: now() });
      if (!Object.prototype.hasOwnProperty.call(handlers, m.t)) return;
      const room = ws.__room && rooms.has(ws.__room.code) ? ws.__room : null;
      if (NEEDS_ROOM.has(m.t) && !room) return m.t === "leave" ? undefined : send(ws, { t: "error", msg: MSG.notFound });
      if (!NEEDS_ROOM.has(m.t) && room) leaveSeat(room, ws.__seat); // switching rooms: give up the old seat
      if (room) touch(room);
      try { handlers[m.t](ws, m, room, ws.__seat); } catch (e) { send(ws, { t: "error", msg: MSG.bad }); }
    });
    ws.on("close", () => onClose(ws));
  }

  // Drop sockets that went silent (phone asleep, network switched without a FIN).
  function sweep() {
    const t = now();
    for (const ws of sockets) if (t - ws.__seen > staleMs) { sockets.delete(ws); try { ws.terminate(); } catch {} }
  }

  return { handle, sweep, size: () => rooms.size, peek: code => rooms.get(code) && rooms.get(code).duel };
}

module.exports = { createRooms };
