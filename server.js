"use strict";
// Static files for the quiz + WebSocket endpoint (/ws) for the 1v1 duel.
const http = require("http");
const fs = require("fs");
const path = require("path");

const MIME = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8", ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml", ".png": "image/png", ".ico": "image/x-icon",
};
// Never served: server-side code and tooling.
const BLOCKED_DIRS = new Set(["node_modules", "test", "docs", "__pycache__"]);
const BLOCKED_FILES = new Set(["server.js", "duel/bank.js", "duel/engine.js", "duel/rooms.js",
  "package.json", "package-lock.json", "build.py"]);

function resolveStatic(root, urlPath) {
  let rel;
  try { rel = decodeURIComponent(urlPath.split("?")[0]); } catch { return null; }
  if (rel.includes("\0")) return null;
  if (rel.endsWith("/")) rel += "index.html";
  rel = path.posix.normalize(rel).replace(/^\/+/, "");
  const parts = rel.split("/");
  if (!rel || parts.some(p => p === ".." || p.startsWith("."))) return null;
  if (BLOCKED_DIRS.has(parts[0]) || BLOCKED_FILES.has(rel)) return null;
  if (!MIME[path.extname(rel)]) return null;
  const abs = path.join(root, rel);
  if (!abs.startsWith(root + path.sep)) return null;
  return abs;
}

function createServer({ root = __dirname, onSocket }) {
  const server = http.createServer((req, res) => {
    const file = req.method === "GET" || req.method === "HEAD" ? resolveStatic(root, req.url) : null;
    if (!file) { res.writeHead(404, { "content-type": "text/plain" }); return res.end("Not found"); }
    const notFound = () => { res.writeHead(404, { "content-type": "text/plain" }); res.end("Not found"); };
    try {
      fs.stat(file, (err, st) => {
        if (err || !st.isFile()) return notFound();
        res.writeHead(200, { "content-type": MIME[path.extname(file)], "cache-control": "no-cache" });
        if (req.method === "HEAD") return res.end();
        fs.createReadStream(file).on("error", () => res.destroy()).pipe(res);
      });
    } catch { notFound(); }
  });
  if (onSocket) {
    const { WebSocketServer } = require("ws");
    const wss = new WebSocketServer({ noServer: true, maxPayload: 4096 });
    server.on("upgrade", (req, socket, head) => {
      if (req.url.split("?")[0] !== "/ws") return socket.destroy();
      wss.handleUpgrade(req, socket, head, ws => onSocket(ws, req));
    });
    server.on("close", () => wss.close());
  }
  return server;
}

module.exports = { createServer };

if (require.main === module) {
  const port = Number(process.env.PORT) || 3000;
  const { loadBank } = require("./duel/bank");
  const { createRooms } = require("./duel/rooms");
  const rooms = createRooms({ bank: loadBank() });
  const server = createServer({ root: __dirname, onSocket: ws => rooms.handle(ws) });
  setInterval(rooms.sweep, 5000); // heartbeat: drop sockets silent for 25 s
  server.listen(port, () => console.log(`Med Informatics Quiz on http://localhost:${port}`));
}
