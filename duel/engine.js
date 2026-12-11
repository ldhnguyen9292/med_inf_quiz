"use strict";
// Pure 1v1 duel rules. No sockets, no timers: the caller injects the clock and calls
// tick() at nextAt(). All "who was first" decisions happen here, in arrival order.

const ANSWER_MS = 10000;
const PAUSE_MS = 4000;
const COUNTDOWN_MS = 3000;
const MAX_HP = 100;
const CHARACTER_IDS = ["doctor", "wizard", "robot", "ninja"];

function damageFor(combo) {
  if (combo >= 3) return { damage: 30, shots: 3 };
  if (combo === 2) return { damage: 20, shots: 2 };
  return { damage: 15, shots: 1 };
}

function shuffle(arr, rng) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

class Duel {
  constructor({ questions, now = Date.now, rng = Math.random }) {
    if (!questions || !questions.length) throw new Error("no questions");
    this.questions = questions;
    this.now = now;
    this.rng = rng;
    this.players = [];
    this.phase = "lobby";
    this.round = null;      // { idx, question, options, correctIndex, deadline, picks, done }
    this.lastRound = null;  // last "round" event (shown during pause)
    this.review = [];
    this.winner = null;
    this.endsAt = null;     // countdown end or pause end
    this.deck = [];
    this.roundCount = 0;
  }

  join(name) {
    if (this.players.length >= 2) throw new Error("full");
    this.players.push({ name: String(name || "").slice(0, 20) || "Người chơi", char: null,
      hp: MAX_HP, combo: 0, ready: false, connected: true });
    return this.players.length - 1;
  }

  setCharacter(seat, id) {
    if (!CHARACTER_IDS.includes(id)) throw new Error("unknown character");
    if (this.phase !== "lobby") return [];
    this.players[seat].char = id;
    this.players[seat].ready = false;
    return [];
  }

  setReady(seat) {
    const p = this.players[seat];
    if (this.phase !== "lobby" || !p || !p.char) return [];
    p.ready = true;
    if (this.players.length === 2 && this.players.every(x => x.ready && x.char)) return this._startCountdown();
    return [];
  }

  _startCountdown() {
    this.phase = "countdown";
    this.endsAt = this.now() + COUNTDOWN_MS;
    return [{ type: "countdown", endsAt: this.endsAt }];
  }

  _nextQuestion() {
    if (!this.deck.length) this.deck = shuffle(this.questions, this.rng);
    const question = this.deck.pop();
    const order = shuffle(question.options.map((_, i) => i), this.rng);
    this.roundCount += 1;
    this.round = {
      idx: this.roundCount, question,
      options: order.map(i => question.options[i]),
      correctIndex: order.indexOf(question.answer),
      deadline: this.now() + ANSWER_MS,
      picks: [null, null], done: false,
    };
    this.phase = "question";
    this.endsAt = null;
    const r = this.round;
    return [{ type: "question", idx: r.idx, q: question.q, options: r.options, deadline: r.deadline }];
  }

  // Timestamp of the next phase boundary, or null when nothing is scheduled.
  nextAt() {
    if (this.phase === "question") return this.round.deadline;
    if (this.phase === "countdown" || this.phase === "pause") return this.endsAt;
    return null;
  }

  tick() {
    const t = this.now();
    if (this.phase === "countdown" && t >= this.endsAt) return this._nextQuestion();
    if (this.phase === "question" && t >= this.round.deadline) return this._resolve(null);
    if (this.phase === "pause" && t >= this.endsAt) {
      const loser = this.players.findIndex(p => p.hp <= 0);
      if (loser >= 0) return this._finish(1 - loser);
      return this._nextQuestion();
    }
    return [];
  }

  answer(seat, idx, option) {
    const r = this.round;
    if (this.phase !== "question" || !r || r.idx !== idx || this.now() >= r.deadline) return [];
    if (seat !== 0 && seat !== 1 || r.picks[seat] !== null) return [];
    if (!Number.isInteger(option) || option < 0 || option >= r.options.length) return [];
    r.picks[seat] = option;
    if (option === r.correctIndex) return this._resolve(seat);
    const ev = [{ type: "answered", seat }];
    if (r.picks.every(p => p !== null)) ev.push(...this._resolve(null));
    return ev;
  }

  _resolve(winner) {
    const r = this.round;
    r.done = true;
    let damage = 0, shots = 0, combo = 0;
    if (winner === null) {
      this.players.forEach(p => { p.combo = 0; });
    } else {
      const w = this.players[winner], l = this.players[1 - winner];
      w.combo += 1; l.combo = 0;
      ({ damage, shots } = damageFor(w.combo));
      combo = w.combo;
      l.hp = Math.max(0, l.hp - damage);
    }
    this.review.push({ q: r.question.q, options: r.options, correctIndex: r.correctIndex,
      explanation: r.question.explanation || "", picks: r.picks.slice(), winner });
    this.phase = "pause";
    this.endsAt = this.now() + PAUSE_MS;
    this.lastRound = { type: "round", idx: r.idx, winner, correctIndex: r.correctIndex,
      picks: r.picks.slice(), damage, shots, combo, hp: this.players.map(p => p.hp) };
    return [this.lastRound];
  }

  _finish(winner) {
    this.phase = "over";
    this.winner = winner;
    this.endsAt = null;
    return [{ type: "over", winner, review: this.review }];
  }

  // Lobby only: free a seat so someone else can take it (the other player moves to seat 0).
  removePlayer(seat) {
    if (this.phase !== "lobby" || !this.players[seat]) return false;
    this.players.splice(seat, 1);
    return true;
  }

  // The remaining player wins when the other one is gone for good.
  forfeit(seat) {
    if (this.phase === "lobby" || this.phase === "over") return [];
    return this._finish(1 - seat);
  }

  rematch() {
    if (this.phase !== "over") return [];
    this.players.forEach(p => { p.hp = MAX_HP; p.combo = 0; });
    this.review = [];
    this.winner = null;
    this.round = null;
    this.lastRound = null;
    this.roundCount = 0;
    this.deck = shuffle(this.questions, this.rng);
    return this._startCountdown();
  }

  snapshot(seat) {
    const s = {
      phase: this.phase, you: seat, endsAt: this.endsAt,
      players: this.players.map(p => ({ name: p.name, char: p.char, hp: p.hp, combo: p.combo,
        ready: p.ready, connected: p.connected })),
    };
    const r = this.round;
    if (r && this.phase === "question") {
      s.round = { idx: r.idx, q: r.question.q, options: r.options, deadline: r.deadline,
        answered: r.picks.map(p => p !== null), myPick: r.picks[seat] };
    }
    if (this.phase === "pause" && r) {
      s.round = { idx: r.idx, q: r.question.q, options: r.options, deadline: r.deadline };
      s.lastRound = this.lastRound;
    }
    if (this.phase === "over") { s.winner = this.winner; s.review = this.review; }
    return s;
  }
}

module.exports = { Duel, damageFor, ANSWER_MS, PAUSE_MS, COUNTDOWN_MS, MAX_HP, CHARACTER_IDS };
