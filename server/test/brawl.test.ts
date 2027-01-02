import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, before, test } from "node:test";

process.env.DB_PATH = ":memory:";
const { Client } = await import("@colyseus/sdk");
const { server } = await import("../src/app.config.js");
const { TIMES } = await import("../src/rooms/BrawlRoom.js");
const { THROWS } = await import("../src/game/throws.js");

const REAL = { ...TIMES };
Object.assign(TIMES, { gear: 120, ready: 60, rest: 60, over: 150, draw: 60, absent: 150, reconnect: 1, hold: 250 });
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

// ---- Held, thrown and knocked about ----
async function fight(n: number, options = {}) {
  const { rooms, said } = await lobby(n, options), flown = rooms.map(() => [] as any[]), missed = rooms.map(() => [] as any[]);
  rooms.forEach((r, i) => {
    r.onMessage("launch", (m: any) => void flown[i]!.push({ ...m, heldThen: st(r).fighters.get(m.id)?.grabbedBy }));
    r.onMessage("miss", (m: any) => void missed[i]!.push(m));
  });
  rooms[0]!.send("start");
  await Promise.all(rooms.map((r) => phase(r, "fight", 1)));
  return { rooms, said, flown, missed };
}
const pause = (ms = 80) => new Promise((r) => setTimeout(r, ms));
const strike = (a: Room, b: Room, fate = "skewer") => a.send("say", { n: 1, to: b.sessionId, m: { t: "e", k: "blow", kind: "hit", dmg: 18, fate } });
const landed = (b: Room, a: Room, took = true) => b.send("grab", { n: 1, by: a.sessionId, took });
const letGo = (a: Room, b: Room, o = {}) => a.send("release", { n: 1, id: b.sessionId, how: "lift", f: 1, x: 900, y: 700, ...o });
const heldBy = (rooms: Room[], b: Room, a: Room | null) => until(() => rooms.every((r) => me(r, b).grabbedBy === (a ? a.sessionId : "")), "grabbedBy everywhere");

test("a grab and a throw: all four see who holds him, then one and the same launch", async () => {
  const { rooms, flown } = await fight(4), [a, b] = rooms as [Room, Room];
  strike(a, b);
  await pause(30);
  landed(b, a);
  await heldBy(rooms, b, a);
  assert.equal(me(rooms[3]!, b).grabHow, "skewer");
  letGo(a, b, { f: -1 });
  await until(() => flown.every((l) => l.length), "the launch");
  await pause();
  for (const l of flown) {
    assert.equal(l.length, 1);
    assert.deepEqual(l[0], { id: b.sessionId, q: 1, n: 1, by: a.sessionId, how: "lift", x: 900, y: 700, vx: 640, vy: -300, dmg: 26, toss: true, heldThen: "" }); // the state came first
  }
  await leave(rooms);
});

test("nobody is held without a blow, by the wrong one, or twice; only the holder lets go", async () => {
  const { rooms, flown, missed } = await fight(3), [a, b, c] = rooms as [Room, Room, Room];
  landed(b, a); // nobody struck him
  await until(() => flown[1]!.length, "down again");
  assert.deepEqual([me(a, b).grabbedBy, flown[1]![0].how], ["", "drop"]);
  strike(a, b); await pause(30); landed(b, a);
  await heldBy(rooms, b, a);
  strike(c, b); await pause(30); landed(b, c);
  letGo(c, b);
  await pause();
  assert.deepEqual([me(a, b).grabbedBy, flown[1]!.length], [a.sessionId, 1]);
  letGo(a, b);
  await heldBy(rooms, b, null);
  strike(c, b); await pause(30); landed(b, c, false); // rolled out of it
  await until(() => missed[2]!.length, "the miss");
  assert.deepEqual([missed[2]![0].id, missed[0]!.length, me(a, b).grabbedBy], [b.sessionId, 0, ""]);
  await leave(rooms);
});

test("a throw that overtakes the word of its grab still counts", async () => {
  const { rooms, flown } = await fight(2), [a, b] = rooms as [Room, Room];
  strike(a, b); letGo(a, b, { how: "charge" });
  await pause();
  assert.equal(flown[0]!.length, 0);
  landed(b, a);
  await until(() => flown[0]!.length && flown[1]!.length, "the launch");
  assert.deepEqual([flown[1]![0].how, flown[1]![0].vx, me(a, b).grabbedBy], ["charge", 700, ""]);
  await leave(rooms);
});

test("nobody hangs there for ever: too long, the holder falls, the holder leaves", async () => {
  const { rooms, flown } = await fight(4), [a, b, c, d] = rooms as [Room, Room, Room, Room];
  const grab = async (x: Room) => { strike(x, b); await pause(30); landed(b, x); await heldBy([b], b, x); };
  await grab(a);
  await until(() => flown[1]!.length === 1, "time is up");
  await grab(c); die(c);
  await until(() => flown[1]!.length === 2, "the holder fell");
  await grab(d); await d.leave();
  await until(() => flown[1]!.length === 3, "the holder left");
  assert.deepEqual(flown[1]!.map((l) => [l.how, l.q]), [["drop", 1], ["drop", 2], ["drop", 3]]);
  assert.equal(me(b).grabbedBy, "");
  await leave([a, b, c]);
});

test("knockback goes out as one launch, within bounds, and not for somebody who is held", async () => {
  const { rooms, flown } = await fight(3), [a, b, c] = rooms as [Room, Room, Room];
  const knock = (o = {}) => b.send("knock", { n: 1, by: a.sessionId, x: 500, y: 918, vx: 768, vy: -300, toss: false, dmg: 0, ...o });
  knock(); knock({ vx: 99_999 }); knock({ n: 0 });
  await until(() => flown[2]!.length === 2, "two launches");
  assert.deepEqual(flown[2]!.map((l) => [l.how, l.q, l.vx, l.vy]), [["knock", 1, 768, -300], ["knock", 2, 1200, -300]]);
  strike(a, b); await pause(30); landed(b, a);
  await heldBy(rooms, b, a);
  knock();
  await pause();
  assert.equal(flown[2]!.length, 2);
  await leave(rooms);
});

test("a new round finds nobody on a blade", async () => {
  const { rooms } = await fight(2), [a, b] = rooms as [Room, Room];
  strike(a, b); await pause(30); landed(b, a);
  await heldBy(rooms, b, a);
  die(b);
  await phase(a, "ready", 2);
  assert.equal(me(a, b).grabbedBy, "");
  await leave(rooms);
});

test("the game throws with the same numbers as the server", () => {
  const js = (f: string) => readFileSync(`${import.meta.dirname}/../../js/${f}.js`, "utf8"), arts = js("greatsword-arts"), mace = js("mace-arts");
  const line = (src: string, from: string) => { const m = src.slice(src.indexOf(from)).match(/toss\(e, (-?)d \* (\d+), (-?\d+), \{ dmg: ([\w.]+)/)!; return [Number(m[1]! + m[2]!), Number(m[3]), m[4]]; };
  const has = (t: { vx: number; vy: number; dmg: number }) => [t.vx, t.vy, String(t.dmg)];
  assert.deepEqual(line(arts, "by.state === 'gs_lift'"), has(THROWS.lift));
  assert.deepEqual(line(arts, "by.state === 'ga_burst'"), [THROWS.charge.vx, THROWS.charge.vy, "ART.charge.burst"]);
  assert.match(arts, new RegExp(`charge: \\{[^}]*burst: ${THROWS.charge.dmg} \\}`));
  assert.deepEqual(line(arts, "by.state === 'drk_grab') toss"), has(THROWS.jaws));
  assert.deepEqual(line(mace, "if (!B || (Q.him"), has(THROWS.roll));
  assert.match(js("weapons"), new RegExp(`e\\.vx = by\\.facing \\* ${THROWS.hook.vx};`));
});
