const test = require("node:test");
const assert = require("node:assert");
const path = require("path");
const { createServer } = require("../server");

function listen(server) {
  return new Promise(r => server.listen(0, () => r(`http://127.0.0.1:${server.address().port}`)));
}

test("static server serves the quiz and blocks traversal", async () => {
  const server = createServer({ root: path.join(__dirname, ".."), onSocket() {} });
  const base = await listen(server);
  try {
    const home = await fetch(base + "/");
    assert.strictEqual(home.status, 200);
    assert.match(home.headers.get("content-type"), /text\/html/);
    assert.match(await home.text(), /Med Informatics Quiz/);

    const js = await fetch(base + "/app.js");
    assert.match(js.headers.get("content-type"), /javascript/);

    assert.strictEqual((await fetch(base + "/%2e%2e/%2e%2e/package.json")).status, 404);
    assert.strictEqual((await fetch(base + "/nope.html")).status, 404);
    assert.strictEqual((await fetch(base + "/server.js")).status, 404);
    assert.strictEqual((await fetch(base + "/.git/config")).status, 404);
    // Review fix #1: a NUL byte must not crash the process.
    assert.strictEqual((await fetch(base + "/a%00.html")).status, 404);
    assert.strictEqual((await fetch(base + "/")).status, 200);
  } finally {
    server.close();
  }
});
