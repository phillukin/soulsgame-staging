import assert from "node:assert/strict";
import { after, before, test } from "node:test";

process.env.DB_PATH = ":memory:";
const { Client } = await import("@colyseus/sdk");
const { server } = await import("../src/app.config.js");

const PORT = 25994, URL = `http://127.0.0.1:${PORT}`; // its own port: the test files run at the same time
type Mail = { type: string; m: any };

before(() => server.listen(PORT, "127.0.0.1"));
after(() => server.gracefullyShutdown(false));

async function line() {
  const res = await fetch(`${URL}/account`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
  const client = new Client(URL);
  client.auth.token = ((await res.json()) as { token: string }).token;
  const room = await client.joinOrCreate("switchboard"), got: Mail[] = [];
  room.reconnection.enabled = false;
  for (const type of ["opened", "taken", "gone", "ring", "wired", "say", "cut"]) room.onMessage(type, (m: unknown) => void got.push({ type, m }));
  const next = async (type: string) => {
    for (let n = 0; n < 200; n++) {
      const at = got.findIndex((g) => g.type === type);
      if (at >= 0) return got.splice(at, 1)[0]!.m;
      await new Promise((r) => setTimeout(r, 10));
    }
    throw new Error(`no "${type}" came`);
  };
  return { room, next, got };
}
const settle = () => new Promise((r) => setTimeout(r, 120));

test("the switchboard needs an account", async () => {
  await assert.rejects(new Client(URL).joinOrCreate("switchboard"));
});

test("a name belongs to one game, and comes free when that one goes", async () => {
  const a = await line(), b = await line();
  a.room.send("open", { id: "SIGN_0", key: "key-of-a" });
  assert.deepEqual(await a.next("opened"), { id: "SIGN_0" });
  b.room.send("open", { id: "SIGN_0", key: "key-of-b" });
  assert.deepEqual(await b.next("taken"), { id: "SIGN_0" });
  b.room.send("shut", { id: "SIGN_0" }); // not his to give up
  b.room.send("open", { id: "SIGN_0", key: "key-of-b" });
  await b.next("taken");
  await a.room.leave();
  await settle();
  b.room.send("open", { id: "SIGN_0", key: "key-of-b" });
  await b.next("opened");
  await b.room.leave();
});

test("the same key takes its name back from a line that died unnoticed", async () => {
  const old = await line(), now = await line(), c = await line();
  old.room.send("open", { id: "DOOR_1", key: "same-key-1" });
  await old.next("opened");
  now.room.send("open", { id: "DOOR_1", key: "same-key-1" });
  await now.next("opened");
  await old.room.leave(); // noticed late: must not take the new one's name away
  await settle();
  c.room.send("dial", { n: 1, to: "DOOR_1" });
  await now.next("ring");
  await Promise.all([now.room.leave(), c.room.leave()]);
});

test("a wire carries text both ways unchanged, for its two ends only", async () => {
  const host = await line(), guest = await line(), other = await line();
  host.room.send("open", { id: "DOOR_2", key: "key-of-host" });
  await host.next("opened");
  guest.room.send("dial", { n: 7, to: "NOBODY" });
  assert.deepEqual(await guest.next("gone"), { n: 7 });
  guest.room.send("dial", { n: 8, to: "DOOR_2" });
  const { w } = await guest.next("wired");
  assert.deepEqual(await host.next("ring"), { w, to: "DOOR_2" });

  const big = JSON.stringify({ t: "w", e: "x".repeat(50_000) });
  guest.room.send("say", { w, m: big });
  assert.equal((await host.next("say")).m, big);
  host.room.send("say", { w, m: "{}" });
  assert.deepEqual(await guest.next("say"), { w, m: "{}" });

  other.room.send("say", { w, m: "listen to me" });
  other.room.send("cut", { w });
  await settle();
  assert.equal(host.got.length + guest.got.length, 0);

  await guest.room.leave();
  assert.deepEqual(await host.next("cut"), { w });
  await Promise.all([host.room.leave(), other.room.leave()]);
});
