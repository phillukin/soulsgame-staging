import assert from "node:assert/strict";
import { after, before, test } from "node:test";

process.env.DB_PATH = ":memory:";
const { Client } = await import("@colyseus/sdk");
const { server } = await import("../src/app.config.js");
const { TIMES } = await import("../src/rooms/BrawlRoom.js");

const REAL = { ...TIMES };
Object.assign(TIMES, { gear: 120, ready: 60, rest: 60, over: 150, draw: 60, absent: 150, reconnect: 1 });
const PORT = 25993, URL = `http://127.0.0.1:${PORT}`, build = "test-build";
type Room = Awaited<ReturnType<InstanceType<typeof Client>["create"]>>;

before(() => server.listen(PORT, "127.0.0.1"));
after(() => server.gracefullyShutdown(false));

async function player(name: string) {
  const res = await fetch(`${URL}/account`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name }) });
  const client = new Client(URL);
  client.auth.token = (await res.json()).token;
  return client;
}
const until = async (ok: () => unknown, what: string) => {
  for (let n = 0; n < 300; n++) { if (ok()) return; await new Promise((r) => setTimeout(r, 10)); }
  throw new Error(`never happened: ${what}`);
};
const st = (r: Room) => r.state as any;
const me = (r: Room, of = r) => st(r).fighters.get(of.sessionId);
const phase = (r: Room, p: string, round?: number) => until(() => st(r).phase === p && (round === undefined || st(r).round === round), `${p} ${round ?? ""}`);
const die = (r: Room, n = st(r).round) => r.send("say", { n, m: { t: "s", s: { hp: 0 } } });
async function lobby(n: number, options = {}) {
  const host = await (await player("P0")).create("brawl", { build, ...options }), rooms: Room[] = [host];
  for (let i = 1; i < n; i++) rooms.push(await (await player(`P${i}`)).joinById(host.roomId, { build }));
  const said = rooms.map(() => [] as any[]);
  rooms.forEach((r, i) => r.onMessage("say", (m: unknown) => void said[i]!.push(m)));
  await until(() => rooms.every((r) => st(r)?.fighters?.size === n), "all here");
  return { rooms, said };
}
const leave = (rooms: Room[]) => Promise.all(rooms.map((r) => r.leave()));

test("30 seconds to pick gear, and best of 5", async () => {
  assert.equal(REAL.gear, 30_000);
  const { rooms } = await lobby(1);
  assert.equal(st(rooms[0]!).toWin, 3);
  await leave(rooms);
});

test("a lobby holds four, of the same version", async () => {
  const { rooms } = await lobby(4);
  await assert.rejects((await player("fifth")).joinById(rooms[0]!.roomId, { build }));
  await rooms.pop()!.leave();
  await assert.rejects((await player("old")).joinById(rooms[0]!.roomId, { build: "older" }), /version/);
  rooms.push(await (await player("again")).joinById(rooms[0]!.roomId, { build }));
  await leave(rooms);
});

test("only the host starts it, never alone. 2v2 without four players is a free for all", async () => {
  const { rooms } = await lobby(1, { mode: "2v2" }), [a] = rooms as [Room];
  a.send("start");
  await new Promise((r) => setTimeout(r, 80));
  assert.equal(st(a).phase, "waiting");
  for (const n of ["B", "C"]) rooms.push(await (await player(n)).joinById(a.roomId, { build }));
  rooms[1]!.send("start");
  rooms[1]!.send("settings", { mode: "ffa" });
  await new Promise((r) => setTimeout(r, 80));
  assert.deepEqual([st(a).phase, st(a).mode], ["waiting", "2v2"]);
  a.send("start");
  await phase(a, "gear");
  assert.deepEqual([st(a).playing, st(a).ms], ["ffa", TIMES.gear]);
  await assert.rejects((await player("late")).joinById(a.roomId, { build }));
  await leave(rooms);
});

test("ffa: last one standing has the round, three rounds have the match, then back to the lobby", async () => {
  const { rooms } = await lobby(3), [a, b, c] = rooms as [Room, Room, Room];
  a.send("start");
  for (const [round, losers, winner] of [[1, [b, c], a], [2, [a, b], c], [3, [b, c], a]] as [number, Room[], Room][]) {
    await phase(a, "fight", round);
    die(losers[0]!);
    await new Promise((r) => setTimeout(r, 120));
    assert.equal(st(a).phase, "fight"); // two are still standing
    die(losers[1]!);
    await phase(a, "rest", round);
    assert.equal(st(a).winner, winner.sessionId);
  }
  assert.equal(st(a).fighters.get(a.sessionId).wins, 2);
  await phase(a, "fight", 4);
  die(b); die(c);
  await phase(a, "over");
  assert.deepEqual([st(a).winner, me(a).wins, me(a, c).wins], [a.sessionId, 3, 1]);
  await phase(a, "waiting");
  rooms.push(await (await player("next")).joinById(a.roomId, { build })); // open again
  await leave(rooms);
});

test("2v2: a round ends when both of a team are down, no friendly fire, and both get the win", async () => {
  const { rooms, said } = await lobby(4, { mode: "2v2" }), a = rooms[0]!;
  a.send("start");
  await phase(a, "fight", 1);
  const t0 = rooms.filter((r) => me(r).team === 0), t1 = rooms.filter((r) => me(r).team === 1);
  assert.deepEqual([t0.length, t1.length, st(a).playing], [2, 2, "2v2"]);
  const blow = { t: "e", k: "blow", kind: "hit", dmg: 18 }, got = (r: Room) => said[rooms.indexOf(r)]!.filter((m) => m.m.k === "blow");
  t0[0]!.send("say", { n: 1, to: t0[1]!.sessionId, m: blow });
  t0[0]!.send("say", { n: 1, to: t1[1]!.sessionId, m: blow });
  await until(() => got(t1[1]!).length, "the blow");
  assert.deepEqual(got(t1[1]!)[0], { from: t0[0]!.sessionId, n: 1, m: blow });
  assert.deepEqual([got(t0[1]!).length, got(t1[0]!).length], [0, 0]);
  for (let round = 1; round <= 3; round++) {
    await phase(a, "fight", round);
    die(t0[0]!); die(t1[0]!);
    await new Promise((r) => setTimeout(r, 120));
    assert.equal(st(a).phase, "fight");
    die(t1[1]!);
    await until(() => st(a).phase !== "fight", "the end of the round");
  }
  await phase(a, "over");
  assert.deepEqual([st(a).winner, me(a, t0[0]!).wins, me(a, t0[1]!).wins, me(a, t1[0]!).wins], ["team0", 3, 3, 0]);
  await leave(rooms);
});

test("all down at once is a draw, and a late packet from the last round kills nobody", async () => {
  const { rooms } = await lobby(2), [a, b] = rooms as [Room, Room];
  a.send("start");
  await phase(a, "fight", 1);
  die(a); die(b);
  await phase(a, "rest", 1);
  assert.deepEqual([st(a).winner, me(a).wins, me(a, b).wins], ["", 0, 0]);
  await phase(a, "fight", 2);
  die(b, 1);
  await new Promise((r) => setTimeout(r, 120));
  assert.deepEqual([st(a).phase, me(a, b).alive], ["fight", true]);
  await leave(rooms);
});

test("leaving: the others play on, the last side has the match, the host's place is passed on", async () => {
  const { rooms } = await lobby(3), [a, b, c] = rooms as [Room, Room, Room];
  a.send("start");
  await phase(b, "fight", 1);
  await a.leave();
  await until(() => st(b).fighters.size === 2, "gone");
  assert.deepEqual([st(b).phase, st(b).hostId], ["fight", b.sessionId]);
  await c.leave();
  await phase(b, "over");
  assert.equal(st(b).winner, b.sessionId);
  await b.leave();
});

test("a dropped line: he may come back, but does not hold up the round", async () => {
  const { rooms } = await lobby(2), [a, b] = rooms as [Room, Room];
  a.send("start");
  await phase(a, "fight", 1);
  b.reconnection.enabled = false;
  b.connection.transport.close(4010);
  await phase(a, "rest", 1);
  assert.equal(st(a).winner, a.sessionId);
  await phase(a, "over"); // he never came back
  await a.leave();
});

test("players of the same name can be told apart", async () => {
  const host = await (await player("Ashen One")).create("brawl", { build });
  const other = await (await player("Ashen One")).joinById(host.roomId, { build });
  await until(() => st(host)?.fighters?.size === 2, "both here");
  assert.deepEqual([me(host).name, me(host, other).name], ["Ashen One", "Ashen One 2"]);
  await leave([host, other]);
});

test("four players: the host goes through all three pairings", async () => {
  const { rooms } = await lobby(4, { mode: "2v2" }), a = rooms[0]!, seen = new Set<string>();
  for (let i = 0; i < 3; i++) {
    const was = rooms.map((r) => me(a, r).team).join("");
    a.send("mix");
    await until(() => rooms.map((r) => me(a, r).team).join("") !== was, "new teams");
    seen.add(rooms.map((r) => me(a, r).team).join(""));
  }
  assert.deepEqual([...seen].sort(), ["0011", "0101", "0110"]);
  await leave(rooms);
});
