# Med Informatics Quiz

Exam practice for TMU Medical Informatics — midterm (weeks 2–8) & final (weeks 10–15).
Question formats match the exam: **multiple choice, fill in the blank, short answer**.

## Usage
Open `index.html` in a browser (no server needed). Each round defaults to 30 random questions.
Progress (seen / wrong questions) is stored in the browser (localStorage).

Shortcuts: `1–4` / `A–D` pick an option, `Enter` / `→` next question, `←` previous.

## Adding / editing questions
1. Edit or add `data/<lecture>.json` (see existing files for the format).
2. For a new lecture (e.g. final topics), declare it in `LECTURES` in `build.py`.
3. Run `python3 build.py` to regenerate `questions.js`.

## ⚔️ Duel mode (Đấu 1v1)
Two players battle on their phones: one creates a room and shows a QR code, the other scans it.
Each question has 15 s; the first correct answer casts the character's skill at the opponent
(combo 1/2/3+ → 15/20/30 damage, more projectiles). 100 HP each; K.O. ends the match and both see
a review of every question with the explanation. Questions come from `questions.js` (MCQ only).

Run locally:
```bash
npm install
npm start            # http://localhost:3000  (duel at /duel.html)
npm test             # engine, rooms/websocket and server tests
```

### Deploy on Render
1. New → **Web Service** → connect the GitHub repo `med_inf_quiz`, branch `dev`.
2. Runtime **Node**, Build command `npm install`, Start command `npm start`. Free plan is fine.
3. After the first deploy, put the service URL in `DUEL_URL` at the top of `app.js` so the
   "⚔️ Đấu 1v1" link also works when `index.html` is opened as a local file.

The free plan sleeps after ~15 min without traffic: the first visit then takes ~50 s to wake up.
Rooms live in memory, so a redeploy or restart ends running matches.

Code map: `server.js` (static files + `/ws`), `duel/engine.js` (rules, pure), `duel/rooms.js`
(rooms, sockets, timers, reconnect), `duel.html` + `duel/duel.js|css|characters.js` (client),
`vendor/qrcode.js` (QR generator, MIT).
