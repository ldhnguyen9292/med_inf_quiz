// 1v1 duel client: renders server state, plays skill animations. The server decides everything.
(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const C = window.CHARACTERS;
  const KEYS = ["A", "B", "C", "D", "E", "F"];
  const SCREENS = ["home", "room", "battle", "over"];
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  const S = {
    ws: null, leaving: false, offset: 0, bestRtt: Infinity, pingTimer: null,
    session: JSON.parse(sessionStorage.getItem("duel:session") || "null"),
    state: null, round: null, raf: 0, queue: Promise.resolve(), set: "final", countdownTimer: 0, lastPong: 0,
  };
  const me = () => (S.state ? S.state.you : 0);
  const opp = () => 1 - me();
  const serverNow = () => Date.now() + S.offset;

  function show(id) { SCREENS.forEach(s => $(s).classList.toggle("hidden", s !== id)); window.scrollTo(0, 0); }
  function toast(msg, ms = 2200) {
    const t = $("toast"); t.textContent = msg; t.classList.remove("hidden");
    clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.add("hidden"), ms);
  }

  // ---------------- connection ----------------
  function wsUrl() { return (location.protocol === "https:" ? "wss://" : "ws://") + location.host + "/ws"; }
  function send(o) { if (S.ws && S.ws.readyState === 1) S.ws.send(JSON.stringify(o)); }
  function connect(first) {
    S.leaving = false;
    if (S.ws) { const old = S.ws; S.ws = null; old.onclose = null; try { old.close(); } catch {} }
    const ws = new WebSocket(wsUrl());
    S.ws = ws;
    ws.onopen = () => {
      if (S.ws !== ws) return;
      $("conn").classList.add("hidden");
      S.lastPong = Date.now();
      ping(); clearInterval(S.pingTimer); S.pingTimer = setInterval(heartbeat, 5000);
      first && first();
    };
    ws.onmessage = e => { if (S.ws !== ws) return; let m; try { m = JSON.parse(e.data); } catch { return; } onMessage(m); };
    ws.onclose = () => {
      clearInterval(S.pingTimer);
      if (S.ws !== ws || S.leaving) return;
      if (S.session) {
        $("conn").classList.remove("hidden");
        setTimeout(() => connect(() => send({ t: "resume", ...S.session })), 1500);
      }
    };
  }
  function ping() { send({ t: "ping", c: Date.now() }); }
  // A socket that stopped answering (phone slept, network switched) is closed so onclose reconnects.
  function heartbeat() {
    if (S.ws && S.ws.readyState === 1 && Date.now() - S.lastPong > 20000) S.ws.close();
    else ping();
  }
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState !== "visible" || !S.session) return;
    if (!S.ws || S.ws.readyState !== 1 || Date.now() - S.lastPong > 12000) connect(() => send({ t: "resume", ...S.session }));
    else ping();
  });
  function setBusy(busy) { ["createBtn", "joinBtn", "joinInviteBtn"].forEach(id => { $(id).disabled = busy; }); }
  function resetToHome(msg) {
    S.leaving = true; S.session = null; S.state = null;
    sessionStorage.removeItem("duel:session");
    if (S.ws) { try { S.ws.close(); } catch {} }
    clearInterval(S.countdownTimer); stopTimer(); setBusy(false);
    show("home"); setupHome(); $("homeErr").textContent = msg || "";
  }
  function leave() { send({ t: "leave" }); resetToHome(); }

  function onMessage(m) {
    switch (m.t) {
      case "pong": {
        const t = Date.now(), rtt = t - m.c;
        S.lastPong = t;
        if (rtt <= S.bestRtt * 1.5) { S.bestRtt = Math.min(S.bestRtt, rtt); S.offset = m.s - (m.c + t) / 2; }
        break;
      }
      case "joined":
        S.session = { code: m.code, token: m.token };
        sessionStorage.setItem("duel:session", JSON.stringify(S.session));
        if (location.search) history.replaceState(null, "", location.pathname);
        break;
      case "error":
        if (m.resume) resetToHome("That match has ended or the room no longer exists. Create a new one!");
        else if (!S.state) resetToHome(m.msg);
        else toast(m.msg);
        break;
      case "closed": resetToHome(m.msg); break;
      case "state": S.state = m; setBusy(false); renderState(); break;
      case "peer":
        if (S.state && S.state.players[m.seat]) {
          S.state.players[m.seat].connected = m.connected;
          if (m.left) (S.state.left = S.state.left || [false, false])[m.seat] = true;
        }
        $("peerWarn").textContent = m.left ? "Opponent left the match" : "Opponent disconnected…";
        $("peerWarn").classList.toggle("hidden", m.connected);
        if (S.state && S.state.phase === "lobby") renderLobby();
        if (S.state && S.state.phase === "over") renderOver(S.state.winner, S.state.review);
        if (!m.connected) toast(m.left ? "Your opponent left." : "Opponent disconnected. Waiting 30 s…");
        break;
      case "event": S.queue = S.queue.then(() => onEvent(m.ev)).catch(console.error); break;
    }
  }

  // ---------------- home ----------------
  function setupHome() {
    const params = new URLSearchParams(location.search);
    const code = (params.get("room") || "").toUpperCase();
    $("nameInput").value = localStorage.getItem("duel:name") || "";
    $("createBox").classList.toggle("hidden", !!code);
    $("joinBox").classList.toggle("hidden", !code);
    $("joinCode").textContent = code;
  }
  function getName() {
    const n = $("nameInput").value.trim();
    if (!n) { $("homeErr").textContent = "Enter your name first!"; $("nameInput").focus(); return null; }
    localStorage.setItem("duel:name", n); $("homeErr").textContent = ""; return n;
  }
  $("setSeg").onclick = e => {
    const b = e.target.closest("button"); if (!b) return;
    S.set = b.dataset.set;
    [...$("setSeg").children].forEach(x => x.classList.toggle("active", x === b));
  };
  $("createBtn").onclick = () => { const n = getName(); if (n) { setBusy(true); connect(() => send({ t: "create", name: n, set: S.set })); } };
  const joinWith = code => {
    const n = getName(); if (!n) return;
    if (!/^[A-Z]{4}$/.test(code)) { $("homeErr").textContent = "Room codes are 4 letters."; return; }
    setBusy(true);
    connect(() => send({ t: "join", code, name: n }));
  };
  $("joinBtn").onclick = () => joinWith($("codeInput").value.trim().toUpperCase());
  $("codeInput").onkeydown = e => { if (e.key === "Enter") $("joinBtn").click(); };
  $("joinInviteBtn").onclick = () => joinWith($("joinCode").textContent);

  // ---------------- lobby ----------------
  function inviteUrl() { return location.origin + location.pathname + "?room=" + S.state.code; }
  function renderLobby() {
    const st = S.state, mine = st.players[me()], other = st.players[opp()];
    show("room");
    $("roomCode").textContent = st.code;
    $("inviteBox").classList.toggle("hidden", st.players.length >= 2);
    if (st.players.length < 2 && $("qr").dataset.code !== st.code) {
      const q = qrcode(0, "M"); q.addData(inviteUrl()); q.make();
      $("qr").innerHTML = q.createSvgTag({ cellSize: 5, margin: 2, scalable: true });
      $("qr").dataset.code = st.code;
    }
    const who = (p, label) => p
      ? `<div class="who ${p.ready ? "ready" : ""}"><div class="mini">${p.char ? C[p.char].svg() : ""}</div>
          <div class="nm">${esc(p.name)}${label}</div>
          <div class="st">${!p.connected ? "disconnected" : p.ready ? "✓ ready" : p.char ? C[p.char].name : "choosing…"}</div></div>`
      : `<div class="who"><div class="mini"></div><div class="nm">?</div><div class="st">Waiting for an opponent to scan…</div></div>`;
    $("vsRow").innerHTML = who(mine, " (you)") + `<div class="vs">VS</div>` + who(other, "");
    $("charGrid").innerHTML = Object.entries(C).map(([id, c]) => `
      <button class="char ${mine.char === id ? "sel" : ""}" data-id="${id}" ${mine.ready ? "disabled" : ""}>
        <div class="art">${c.svg()}</div>
        <div class="cname">${c.name}<span class="skill">${c.emoji} ${c.skill}</span></div>
      </button>`).join("");
    $("readyBtn").disabled = !mine.char || mine.ready || st.players.length < 2;
    $("readyBtn").textContent = mine.ready ? "✓ Ready" : "Ready";
    $("lobbyHint").textContent = st.players.length < 2 ? "Pick a character while you wait."
      : mine.ready ? "Waiting for your opponent to get ready…" : mine.char ? `Skill: ${C[mine.char].skill} — ${C[mine.char].desc}` : "Pick a character to start.";
  }
  $("charGrid").onclick = e => { const b = e.target.closest(".char"); if (b && !b.disabled) send({ t: "char", id: b.dataset.id }); };
  $("readyBtn").onclick = () => send({ t: "ready" });
  $("leaveBtn").onclick = leave;
  $("shareBtn").onclick = async () => {
    const url = inviteUrl();
    try {
      if (navigator.share) await navigator.share({ title: "Medical Informatics 1v1 Duel", url });
      else { await navigator.clipboard.writeText(url); toast("Invite link copied"); }
    } catch {}
  };

  // ---------------- battle rendering ----------------
  function renderState() {
    const st = S.state;
    if (st.phase === "lobby") return renderLobby();
    if (st.phase === "over") return renderOver(st.winner, st.review);
    setupBattle();
    if (st.phase === "countdown") startCountdown(st.endsAt);
    if (st.phase === "question" && st.round) {
      showQuestion(st.round);
      if (st.round.answered[opp()]) $("oppChip").classList.remove("hidden");
    }
    if (st.phase === "pause" && st.round && st.lastRound) { showQuestion(st.round, true); reveal(st.lastRound); }
  }

  function setupBattle() {
    const st = S.state, L = st.players[me()], R = st.players[opp()];
    show("battle");
    ["fLeft", "fRight"].forEach(id => $(id).className = "fighter " + (id === "fLeft" ? "left" : "right"));
    renderCharacter($("fLeft").querySelector(".body"), L.char);
    renderCharacter($("fRight").querySelector(".body"), R.char);
    $("nameLeft").textContent = L.name + " (you)";
    $("nameRight").textContent = R.name;
    $("peerWarn").classList.toggle("hidden", R.connected !== false);
    updateHud();
  }
  function updateHud() {
    const st = S.state;
    [["Left", me()], ["Right", opp()]].forEach(([side, seat]) => {
      const p = st.players[seat];
      $("hp" + side).style.width = p.hp + "%";
      $("hp" + side).classList.toggle("low", p.hp <= 30);
      $("hp" + side + "Txt").textContent = p.hp;
      const c = $("combo" + side);
      c.classList.toggle("hidden", p.combo < 2);
      c.textContent = `🔥 Combo x${p.combo}`;
    });
  }

  function startCountdown(endsAt) {
    const ov = $("countdown");
    clearInterval(S.countdownTimer);
    $("qcard").classList.add("hidden");
    const step = () => {
      const left = Math.ceil((endsAt - serverNow()) / 1000);
      if (left <= 0) { ov.textContent = "Fight!"; clearInterval(S.countdownTimer); setTimeout(() => ov.classList.add("hidden"), 500); return; }
      ov.textContent = left; ov.classList.remove("hidden");
    };
    step(); S.countdownTimer = setInterval(step, 200);
  }

  function showQuestion(r, done = false) {
    clearInterval(S.countdownTimer); $("countdown").classList.add("hidden");
    $("qcard").classList.remove("hidden");
    S.round = { idx: r.idx, deadline: r.deadline, options: r.options, picked: r.myPick ?? null, done };
    $("qNum").textContent = "Question " + r.idx;
    $("oppChip").classList.add("hidden");
    $("qText").textContent = r.q;
    $("opts").innerHTML = r.options.map((o, i) =>
      `<button class="opt" data-i="${i}"><span class="k">${KEYS[i]}</span><span>${esc(o)}</span></button>`).join("");
    if (S.round.picked !== null) lockPick(S.round.picked);
    if (done) [...$("opts").children].forEach(b => b.disabled = true);
    else startTimer();
  }
  function lockPick(i) {
    [...$("opts").children].forEach((b, j) => { b.disabled = true; b.classList.toggle("mine", j === i); b.classList.toggle("locked", j !== i); });
  }
  $("opts").onclick = e => {
    const b = e.target.closest(".opt"); const r = S.round;
    if (!b || !r || r.done || r.picked !== null) return;
    r.picked = +b.dataset.i; lockPick(r.picked);
    send({ t: "answer", idx: r.idx, option: r.picked });
  };
  document.addEventListener("keydown", e => {
    if ($("battle").classList.contains("hidden")) return;
    const i = "1234".indexOf(e.key) >= 0 ? +e.key - 1 : "abcd".indexOf(e.key.toLowerCase());
    if (i >= 0 && $("opts").children[i]) $("opts").children[i].click();
  });

  function startTimer() {
    cancelAnimationFrame(S.raf);
    const loop = () => {
      const r = S.round; if (!r || r.done) return;
      const left = Math.max(0, r.deadline - serverNow());
      $("clock").textContent = (left / 1000).toFixed(1);
      $("clock").classList.toggle("urgent", left < 3000);
      $("tbarFill").style.width = (left / 100) + "%";
      $("tbarFill").classList.toggle("urgent", left < 3000);
      if (left > 0) S.raf = requestAnimationFrame(loop);
    };
    loop();
  }
  function stopTimer() { cancelAnimationFrame(S.raf); if (S.round) S.round.done = true; }

  function reveal(ev) {
    stopTimer();
    const btns = [...$("opts").children];
    btns.forEach(b => { b.disabled = true; b.classList.remove("locked"); });
    if (btns[ev.correctIndex]) btns[ev.correctIndex].classList.add("correct");
    const mp = ev.picks[me()], op = ev.picks[opp()];
    if (mp !== null && mp !== ev.correctIndex && btns[mp]) btns[mp].classList.add("wrong");
    if (op !== null && btns[op]) btns[op].insertAdjacentHTML("beforeend", `<span class="tag">◀ ${esc(S.state.players[opp()].name)}</span>`);
  }

  // ---------------- events ----------------
  async function onEvent(ev) {
    const st = S.state; if (!st) return;
    switch (ev.type) {
      case "countdown":
        st.phase = "countdown"; st.endsAt = ev.endsAt;
        setupBattle(); startCountdown(ev.endsAt);
        break;
      case "question":
        st.phase = "question";
        $("fLeft").classList.remove("hit", "lunge"); $("fRight").classList.remove("hit", "lunge");
        showQuestion({ idx: ev.idx, q: ev.q, options: ev.options, deadline: ev.deadline, myPick: null });
        break;
      case "answered":
        if (ev.seat === opp()) $("oppChip").classList.remove("hidden");
        else if (S.round && S.round.picked !== null) $("opts").children[S.round.picked].classList.add("wrong");
        break;
      case "round": {
        st.phase = "pause";
        reveal(ev);
        st.players.forEach((p, i) => { p.combo = i === ev.winner ? ev.combo : 0; });
        if (ev.winner === null) {
          banner(ev.picks.every(p => p === null) ? "⏰ Time's up!" : "Nobody scored!");
          updateHud();
          break;
        }
        const fromLeft = ev.winner === me();
        if (ev.combo >= 2) banner(ev.combo >= 3 ? `COMBO x${ev.combo}!` : "Combo x2!");
        await castSkill(st.players[ev.winner].char, fromLeft, ev.shots, ev.combo);
        st.players.forEach((p, i) => { p.hp = ev.hp[i]; });
        const target = fromLeft ? $("fRight") : $("fLeft");
        damageText(target, ev.damage);
        target.classList.remove("hit"); void target.offsetWidth; target.classList.add("hit");
        updateHud();
        if (ev.hp[1 - ev.winner] <= 0) {
          await sleep(300);
          target.classList.add("ko");
          (fromLeft ? $("fLeft") : $("fRight")).classList.add("win");
          banner("K.O.!");
        }
        break;
      }
      case "over":
        stopTimer();
        st.phase = "over"; st.winner = ev.winner; st.review = ev.review; st.rematch = [false, false];
        await sleep(900);
        renderOver(ev.winner, ev.review);
        break;
    }
  }

  function banner(text) {
    const b = $("banner"); b.textContent = text; b.classList.remove("hidden");
    b.style.animation = "none"; void b.offsetWidth; b.style.animation = "";
  }
  function centerOf(el) {
    const a = $("arena").getBoundingClientRect(), r = el.getBoundingClientRect();
    return { x: r.left - a.left + r.width / 2, y: r.top - a.top + r.height * 0.45 };
  }
  function damageText(target, dmg) {
    const p = centerOf(target), d = document.createElement("div");
    d.className = "dmg"; d.textContent = "-" + dmg;
    d.style.left = (p.x - 20) + "px"; d.style.top = (p.y - 60) + "px";
    $("fx").appendChild(d); setTimeout(() => d.remove(), 1000);
  }
  function burst(p, color) {
    const b = document.createElement("div");
    b.className = "burst"; b.style.left = p.x + "px"; b.style.top = p.y + "px";
    b.style.background = `radial-gradient(${color}, transparent 70%)`;
    $("fx").appendChild(b); setTimeout(() => b.remove(), 500);
  }

  // ---------------- skills ----------------
  // Resolves when the last projectile lands.
  async function castSkill(charId, fromLeft, shots, combo) {
    const caster = fromLeft ? $("fLeft") : $("fRight"), target = fromLeft ? $("fRight") : $("fLeft");
    caster.classList.remove("lunge"); void caster.offsetWidth; caster.classList.add("lunge");
    const from = centerOf(caster), to = centerOf(target);
    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const fn = SKILLS[charId] || SKILLS.doctor;
    await sleep(180);
    const hits = [];
    for (let i = 0; i < shots; i++) {
      const dy = shots === 1 ? 0 : (i - (shots - 1) / 2) * 22;
      hits.push(fn({ x: from.x, y: from.y + dy }, { x: to.x, y: to.y + dy }, combo, i));
      await sleep(reduce ? 60 : 160);
    }
    await Promise.all(hits);
    if (combo >= 3 && !reduce) {
      const a = $("arena"); a.classList.remove("shake"); void a.offsetWidth; a.classList.add("shake");
      const f = document.createElement("div"); f.className = "flash"; $("fx").appendChild(f); setTimeout(() => f.remove(), 350);
    }
  }
  function fly(el, from, to, ms, arc = 0) {
    const mid = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 - arc };
    return el.animate([
      { left: from.x + "px", top: from.y + "px" },
      { left: mid.x + "px", top: mid.y + "px" },
      { left: to.x + "px", top: to.y + "px" },
    ], { duration: ms, easing: "ease-in" }).finished;
  }
  function addFx(cls, html = "") {
    const el = document.createElement("div"); el.className = "proj " + cls; el.innerHTML = html;
    $("fx").appendChild(el); return el;
  }
  const SKILLS = {
    // FHIR Fireball: flaming balls on an arc, ember trail, orange blast.
    async doctor(from, to, combo) {
      const el = addFx("fireball");
      el.style.scale = 1 + 0.18 * (combo - 1);
      const trail = setInterval(() => {
        const a = $("arena").getBoundingClientRect(), r = el.getBoundingClientRect();
        const e = document.createElement("div"); e.className = "ember";
        e.style.left = (r.left - a.left + r.width / 2) + "px"; e.style.top = (r.top - a.top + r.height / 2) + "px";
        $("fx").appendChild(e); setTimeout(() => e.remove(), 500);
      }, 35);
      await fly(el, from, to, 620, 40);
      clearInterval(trail); el.remove(); burst(to, "#ffb02e");
    },
    // Double Helix Beam: two intertwined beams (DNA) stretching from caster to target.
    async wizard(from, to, combo) {
      const W = Math.abs(to.x - from.x), H = 46, el = addFx("beam");
      const wave = (sign) => { let d = ""; for (let x = 0; x <= W; x += 4) d += (x ? "L" : "M") + x + " " + (H / 2 + sign * 15 * Math.sin(x / 16)).toFixed(1); return d; };
      let rungs = ""; for (let x = 8; x < W; x += 25) { const y = 15 * Math.sin(x / 16); rungs += `<line class="rung" x1="${x}" x2="${x}" y1="${H / 2 - y}" y2="${H / 2 + y}"/>`; }
      el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">${rungs}<path class="s1" d="${wave(1)}"/><path class="s2" d="${wave(-1)}"/></svg>`;
      el.style.width = W + "px"; el.style.left = Math.min(from.x, to.x) + "px"; el.style.top = from.y + "px";
      el.style.height = H * (1 + 0.15 * (combo - 1)) + "px";
      el.style.transformOrigin = from.x < to.x ? "left center" : "right center";
      await el.animate([{ transform: "scaleX(0)" }, { transform: "scaleX(1)" }], { duration: 320, easing: "ease-out" }).finished;
      burst(to, "#c77dff");
      await el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 300, delay: 150 }).finished;
      el.remove();
    },
    // RAG Tornado: spinning funnel carrying document pages; pages scatter on impact.
    async robot(from, to, combo) {
      const rings = [62, 50, 40, 30, 22, 14].map((w, i) => `<div class="ring" style="width:${w}px;height:14px;top:${i * 14}px"></div>`).join("");
      const pages = [0, 1, 2].map(i => `<span class="page" style="top:${10 + i * 26}px;left:24px;animation-delay:${-i * 0.2}s">📄</span>`).join("");
      const el = addFx("tornado", `<div class="funnel">${rings}</div>${pages}`);
      el.style.scale = 1 + 0.15 * (combo - 1);
      const ground = { y: Math.max(from.y, to.y) + 30 };
      const start = from.x + Math.sign(to.x - from.x) * 45; // spawn in front of the caster
      await fly(el, { x: start, y: ground.y }, { x: to.x, y: ground.y }, 850);
      el.remove(); burst(to, "#7fc4ff");
      for (let i = 0; i < 5; i++) {
        const p = document.createElement("div"); p.className = "proj"; p.textContent = "📄"; p.style.fontSize = "18px";
        $("fx").appendChild(p);
        const ang = Math.random() * Math.PI * 2, r = 50 + Math.random() * 40;
        p.animate([{ left: to.x + "px", top: to.y + "px", opacity: 1, transform: "rotate(0)" },
          { left: to.x + Math.cos(ang) * r + "px", top: to.y + Math.sin(ang) * r + "px", opacity: 0, transform: "rotate(270deg)" }],
          { duration: 700, easing: "ease-out" }).finished.then(() => p.remove());
      }
    },
    // BLAST Shuriken: fast spinning stars with lightning sparks, electric flash on hit.
    async ninja(from, to, combo) {
      const star = `<svg viewBox="-20 -20 40 40"><path d="M0 -19 L5 -5 L19 0 L5 5 L0 19 L-5 5 L-19 0 L-5 -5Z" fill="#dfe6ee" stroke="#2b2b2b" stroke-width="2"/><circle r="4" fill="#2b2b2b"/></svg>`;
      const el = addFx("shuriken", star + `<span class="spark" style="left:-12px;top:-14px">⚡</span><span class="spark" style="right:-12px;bottom:-12px;animation-delay:.15s">⚡</span>`);
      el.style.scale = 1 + 0.15 * (combo - 1);
      await fly(el, from, to, 420, 10);
      el.remove(); burst(to, "#ffe066");
      const z = document.createElement("div"); z.className = "proj"; z.textContent = "⚡"; z.style.fontSize = "40px";
      z.style.left = (to.x - 18) + "px"; z.style.top = (to.y - 50) + "px"; $("fx").appendChild(z);
      z.animate([{ opacity: 1, transform: "scale(1.4)" }, { opacity: 0, transform: "scale(.6)" }], { duration: 400 }).finished.then(() => z.remove());
    },
  };

  // ---------------- over ----------------
  function renderOver(winner, review) {
    const st = S.state; show("over");
    const w = st.players[winner], youWon = winner === me();
    $("winnerArt").innerHTML = w.char ? C[w.char].svg() : "";
    $("winnerText").textContent = youWon ? "🏆 You win!" : `🏆 ${w.name} wins!`;
    const wins = s => review.filter(r => r.winner === s).length;
    const forfeit = st.players[1 - winner].hp > 0;
    $("scoreLine").textContent = (forfeit ? (youWon ? "Your opponent left. " : "You left the match. ") : "") +
      `${review.length} questions · You scored ${wins(me())} · ${st.players[opp()].name} scored ${wins(opp())}`;
    const rm = st.rematch || [false, false], gone = st.left && st.left[opp()];
    $("rematchBtn").disabled = rm[me()] || !!gone;
    $("rematchBtn").textContent = gone ? "Opponent left" : rm[me()] ? "Waiting for opponent…" : rm[opp()] ? "Opponent wants a rematch!" : "Rematch";
    const myName = "You", oppName = esc(st.players[opp()].name);
    $("review").innerHTML = review.map(r => `
      <li><div class="rq">${esc(r.q)}</div>
        ${r.options.map((o, i) => {
          const who = [r.picks[me()] === i ? myName : "", r.picks[opp()] === i ? oppName : ""].filter(Boolean).join(", ");
          const cls = i === r.correctIndex ? "c" : who ? "w" : "";
          return `<div class="ro ${cls}"><b>${KEYS[i]}.</b> <span>${esc(o)}</span>${who ? `<span class="who">${who}</span>` : ""}</div>`;
        }).join("")}
        ${r.explanation ? `<div class="rx">💡 ${esc(r.explanation)}</div>` : ""}
      </li>`).join("");
  }
  $("rematchBtn").onclick = () => send({ t: "rematch" });
  $("homeBtn").onclick = leave;

  // ---------------- boot ----------------
  setupHome();
  if (S.session) connect(() => send({ t: "resume", ...S.session }));
})();
