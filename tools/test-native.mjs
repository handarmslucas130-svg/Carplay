// Testa a ponte web <-> Android sem aparelho, com um AndroidBridge falso.
// Roda no Node 24+ (npm run test).
import assert from "node:assert/strict";

const calls = [];
globalThis.AndroidBridge = {
  getStatus: () =>
    JSON.stringify({ bridge: { mode: "android", running: true }, mirror: { url: "", running: false, reachable: false } }),
  getConfig: () => JSON.stringify({ mode: "android", youtube: { has_key: true } }),
  saveConfig: (body) => {
    calls.push(["saveConfig", body]);
    return JSON.stringify({ mode: "android", youtube: { has_key: true } });
  },
  getLog: () => JSON.stringify({ lines: ["a", "b"] }),
  getFavorites: () => JSON.stringify({ items: [{ id: "x", title: "t" }] }),
  searchYouTube: (q) => {
    calls.push(["searchYouTube", q]);
    return JSON.stringify({ items: [{ id: "v1", title: "video" }] });
  },
  setMirror: (action) => JSON.stringify({ ok: true, message: action }),
};

await import("../web/native.js");
const bridge = globalThis.CarPlayNative;
assert.ok(bridge, "CarPlayNative precisa existir");

const status = await bridge.request("/api/status", "GET", null);
assert.equal(status.ok, true);
assert.equal(status.data.bridge.mode, "android");

const search = await bridge.request("/api/youtube/search?q=hb20%20carplay", "GET", null);
assert.equal(search.data.items.length, 1);
assert.deepEqual(calls.at(-1), ["searchYouTube", "hb20 carplay"]);

const saved = await bridge.request("/api/config", "POST", { youtube: { api_key: "AIza" } });
assert.equal(saved.ok, true);
assert.match(calls.at(-1)[1], /AIza/);

const log = await bridge.request("/api/log?lines=10", "GET", null);
assert.deepEqual(log.data.lines, ["a", "b"]);

const unknown = await bridge.request("/api/nao-existe", "GET", null);
assert.equal(unknown.ok, false);

delete globalThis.AndroidBridge;
const offline = await bridge.request("/api/status", "GET", null);
assert.equal(offline.ok, false);

console.log("ok: ponte nativa, 6 verificações");
