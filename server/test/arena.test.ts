import assert from "node:assert/strict";
import { after, before, test } from "node:test";

process.env.DB_PATH = ":memory:";
const { Client } = await import("@colyseus/sdk");
const { server } = await import("../src/app.config.js");

const PORT = 25991, URL = `http://127.0.0.1:${PORT}`, BUILD = "test-build"; // never 2567: a real server may be running there
type Room = Awaited<ReturnType<InstanceType<typeof Client>["create"]>>;
type Listing = { roomId: string; metadata?: { name?: string; firstTo?: number } };

before(() => server.listen(PORT, "127.0.0.1"));
after(() => server.gracefullyShutdown(false));

async function call(path: string, token = "", method = "GET", body?: unknown) {
  const res = await fetch(URL + path, { method, headers: { ...(token && { authorization: `Bearer ${token}` }), ...(body !== undefined && { "content-type": "application/json" }) }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, body: await res.json().catch(() => null) };
}
async function player(name: string) {
  const { body } = await call("/account", "", "POST", { name }), client = new Client(URL);
  client.auth.token = body.token;
  return { client, token: body.token as string };
}
/** Collects messages, so that none is missed between two waits. */
function inbox(room: Room, ...types: string[]) {
  const got: Record<string, any[]> = {};
  for (const type of types) room.onMessage(type, (m: unknown) => void (got[type] ??= []).push(m));
  return async (type: string, fits: (m: any) => boolean = () => true) => {
    for (let n = 0; n < 200; n++) {
      const at = (got[type] ?? []).findIndex(fits);
      if (at >= 0) return got[type]!.splice(at, 1)[0];
      await new Promise((r) => setTimeout(r, 10));
    }
    throw new Error(`no "${type}" message came`);
  };
}
const until = async (ok: () => boolean, what: string) => {
  for (let n = 0; n < 200; n++) { if (ok()) return; await new Promise((r) => setTimeout(r, 10)); }
  throw new Error(`never happened: ${what}`);
};
async function pair(a: Room, b: Room) {
  const ina = inbox(a, "matched", "relay", "rival", "over"), inb = inbox(b, "matched", "relay", "rival", "over");
  a.send("ready", { build: BUILD });
  b.send("ready", { build: BUILD });
  return { ina, inb, ma: await ina("matched"), mb: await inb("matched") };
}

test("saves over HTTP: no way in without a token, and no way to write stats", async () => {
  assert.equal((await call("/characters")).status, 401);
  assert.equal((await call("/characters", "made-up")).status, 401);
  const { token } = await player("Saver");
  assert.equal((await call("/characters", token, "POST", { slot: 0, head: "orc" })).status, 200);
  assert.equal((await call("/characters/0/equip", token, "POST", { sword: 30 })).status, 400); // not owned
  assert.equal((await call("/characters/0/equip", token, "POST", { sword: 0, cinder: 99999 })).status, 400); // smuggled
  assert.equal((await call("/characters/0/level", token, "POST", { stat: "str" })).status, 400); // no cinder
  assert.equal((await call("/characters/9/level", token, "POST", { stat: "str" })).status, 404);
  assert.equal((await call("/characters/0/equip", token, "POST", { shield: "none" })).body.gear.shield, "none");
  const [c] = (await call("/characters", token)).body.characters;
  assert.deepEqual([c.level, c.cinder, c.owned.swords], [1, 0, [0]]);
});

test("rooms need an account", async () => {
  await assert.rejects(new Client(URL).create("arena", { build: BUILD }));
});

test("the lobby lists public rooms only, and follows the host's settings", async () => {
  const a = await player("Host"), lobby = await a.client.joinOrCreate("lobby", { filter: { name: "arena" } });
  const next = inbox(lobby, "rooms", "+", "-");
  await next("rooms");
  const hidden = await a.client.create("arena", { build: BUILD, private: true, code: "HIDE1", name: "Secret" });
  const open = await a.client.create("arena", { build: BUILD, name: "Open  Pit", firstTo: 3 });
  const shown: [string, Listing] = await next("+", ([, r]) => r.metadata?.name === "Open Pit");
  assert.equal(shown[1].metadata?.firstTo, 3);
  assert.match(open.roomId, /^[A-Z2-9]{6}$/);
  await assert.rejects(next("+", ([id]) => id === "HIDE1"));
  open.send("settings", { private: true });
  assert.equal(await next("-"), open.roomId);
  hidden.send("settings", { private: false });
  await next("+", ([id]) => id === "HIDE1");
  await Promise.all([lobby.leave(), hidden.leave(), open.leave()]);
});

test("a private code: joined by code, never by quick match, never twice", async () => {
  const a = await player("A"), b = await player("B"), c = await player("C");
  const ra = await a.client.create("arena", { build: BUILD, private: true, code: "DUEL" });
  assert.equal(ra.roomId, "DUEL");
  await assert.rejects(b.client.create("arena", { build: BUILD, code: "DUEL" }), /in use/);
  await assert.rejects(b.client.create("arena", { build: BUILD, code: "no" }), /2 to 8/);
  await assert.rejects(b.client.joinById("NOPE"));
  const quick = await c.client.joinOrCreate("arena", { quick: true, build: BUILD });
  assert.notEqual(quick.roomId, "DUEL");
  const rb = await b.client.joinById("DUEL", { build: BUILD });
  await assert.rejects(c.client.joinById("DUEL", { build: BUILD }), /locked/);
  await Promise.all([ra.leave(), rb.leave(), quick.leave()]);
});

test("quick match pairs two players on the same build only", async () => {
  const [a, b, c] = await Promise.all([player("A"), player("B"), player("C")]);
  const ra = await a.client.joinOrCreate("arena", { quick: true, build: BUILD });
  const rc = await c.client.joinOrCreate("arena", { quick: true, build: "older" });
  const rb = await b.client.joinOrCreate("arena", { quick: true, build: BUILD });
  assert.equal(rb.roomId, ra.roomId);
  assert.notEqual(rc.roomId, ra.roomId);
  await Promise.all([ra.leave(), rb.leave(), rc.leave()]);
});

test("a match: packets arrive unchanged, the sender cannot be faked, rounds are counted, the match ends", async () => {
  const a = await player("A"), b = await player("B");
  const ra = await a.client.create("arena", { build: BUILD, firstTo: 2 }), rb = await b.client.joinById(ra.roomId, { build: BUILD });
  const { ina, inb, ma, mb } = await pair(ra, rb);
  assert.deepEqual([ma.role, mb.role, ma.sender, mb.rival], ["p1", "p2", rb.sessionId, "A"]);

  const blow = { type: "event", event: { seq: 1, kind: "hit", dmg: 18, heavy: false }, sentAt: 5 };
  ra.send("relay", { ...blow, sender: "somebody else" });
  assert.deepEqual(await inb("relay"), { ...blow, sender: ra.sessionId });

  for (const hp of [50, 0, 0, 100]) rb.send("relay", { type: "state", state: { hp } });
  await until(() => (ra.state as any).duelists.get(ra.sessionId)?.score === 1, "first round");
  rb.send("relay", { type: "state", state: { hp: 0 } });
  assert.equal((await ina("over")).winner, ra.sessionId);
  await Promise.all([ra.leave(), rb.leave()]);
});

test("a dropped line: the other is told, and the match goes on", async () => {
  const a = await player("A"), b = await player("B");
  const ra = await a.client.joinOrCreate("arena", { quick: true, build: BUILD }), rb = await b.client.joinOrCreate("arena", { quick: true, build: BUILD });
  const { ina } = await pair(ra, rb);
  rb.reconnection.minUptime = 0;
  rb.connection.transport.close(4010);
  assert.deepEqual(await ina("rival"), { connected: false });
  assert.deepEqual(await ina("rival"), { connected: true });
  rb.send("relay", { type: "ping", hidden: false });
  await ina("relay", (m) => m.type === "ping");
  await rb.leave();
  assert.equal((await ina("relay", (m) => m.type === "bye")).sender, rb.sessionId);
  await ra.leave();
});
