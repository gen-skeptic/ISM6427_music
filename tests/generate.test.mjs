import test, { afterEach } from "node:test";
import assert from "node:assert/strict";
process.env.SUNO_API = "test-key";
const { default: generate, config } = await import("../netlify/functions/generate.mjs");

const realFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = realFetch; });

const request = (headers = { origin: "https://music.example.test" }, body = { prompt: "A calm song" }) =>
  new Request("https://music.example.test/api/generate", {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
const failWith = (code) => Object.assign(new TypeError("fetch failed"), { cause: { code } });

test("only the site's own pages can spend credits", async () => {
  let calls = 0;
  globalThis.fetch = async () => { calls++; return Response.json({ code: 200, data: { taskId: "t1" } }); };
  assert.equal((await generate(request({}))).status, 403);
  assert.equal((await generate(request({ origin: "https://elsewhere.test" }))).status, 403);
  assert.equal((await generate(request({ origin: "null" }))).status, 403);
  assert.equal(calls, 0);
  const ok = await generate(request());
  assert.deepEqual([ok.status, await ok.json()], [200, { taskId: "t1" }]);
  assert.ok(config.rateLimit.windowLimit <= 10 && config.rateLimit.windowSize <= 180);
});

test("a generation that may have been received is not sent again", async () => {
  const hosts = [];
  globalThis.fetch = async (url) => { hosts.push(new URL(url).host); throw failWith("ECONNRESET"); };
  assert.equal((await generate(request())).status, 502);
  assert.equal(hosts.length, 1);
});

test("the second host is used when the first can't be reached at all", async () => {
  const hosts = [];
  globalThis.fetch = async (url) => {
    hosts.push(new URL(url).host);
    if (hosts.length === 1) throw failWith("ENOTFOUND");
    return Response.json({ code: 200, data: { taskId: "t2" } });
  };
  assert.equal((await generate(request())).status, 200);
  assert.equal(new Set(hosts).size, 2);
});

test("a body that isn't an object is refused", async () => {
  assert.equal((await generate(request(undefined, null))).status, 400);
});
