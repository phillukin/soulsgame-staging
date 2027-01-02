import { type Client, matchMaker, Room, ServerError, validate } from "colyseus";
import { z } from "zod";
import { type Account, store } from "../db/store.js";
import { cleanName } from "../game/text.js";
import { GRABS, type Throw, type ThrowName, THROWS } from "../game/throws.js";
import { freshCode, CODE } from "./codes.js";
import { BrawlState, Fighter } from "./schema/BrawlState.js";

// BRAWL: a lobby of up to 4 that plays 2v2 or free for all, best of 5 (js/brawl.js is the game's side).
//   waiting -> gear (30 s, once a match) -> [ready -> fight -> rest] for every round -> over -> waiting, with the same people.
// The server owns the lobby, the teams, the clock, who is still standing and the rounds won. A round ends when one side is left; a side is
// a team in 2v2 and a single player in ffa. Nobody left is a draw: nobody gets it. The first side with 3 rounds has the match.
// As in the arena each game still judges its own hits and reports its own health, so results are unranked.
//
// WHO MOVES A BODY THAT WAS STRUCK (js/brawl.js has the other half):
//   Held: the victim's game says the grab landed ("grab"), because only it knows of his dodge or parry. The server checks that such a blow was really
//     struck, and sets `grabbedBy`. From then on every game hangs him on the attacker, and no position of his counts.
//   Let go: the attacker says which way out ("release"). The server clears `grabbedBy` and sends ONE "launch" with the velocity from THROWS.
//     If the attacker falls, leaves or takes too long, the server lets go by itself.
//   Knocked about: "knock" is the push of any other blow. The server bounds it and passes it on as the same "launch".
//   Every game flies the same curve from a launch. `q` counts a fighter's launches: positions he sent before he heard of the last one are stale.

/** ms. An object, so that the tests can shorten it. */
export const TIMES = { gear: 30_000, ready: 3000, rest: 4000, over: 7000, draw: 500, absent: 8000, reconnect: 30, hold: 2200, offer: 2000 };
const SEATS = 4, TO_WIN = 3; // best of 5

const Mode = z.enum(["ffa", "2v2"]);
const Options = z.object({
  build: z.string().max(40).default(""),
  name: z.string().max(60).optional(),
  private: z.boolean().default(false),
  code: z.string().regex(CODE, "A room code has 2 to 8 letters or digits").optional(),
  mode: Mode.default("ffa"),
});
const Settings = z.strictObject({ mode: Mode.optional(), private: z.boolean().optional() });
const Team = z.strictObject({ team: z.number().int().min(0).max(1) });
const Nothing = z.unknown();
const Say = z.strictObject({ n: z.number().int().min(0).max(255), to: z.string().max(40).optional(), m: z.looseObject({ t: z.enum(["s", "e"]) }) });

const spot = z.number().min(-4000).max(8000);
const Grab = z.strictObject({ n: z.number().int().min(0).max(255), by: z.string().max(40), took: z.boolean() });
const Release = z.strictObject({ n: z.number().int().min(0).max(255), id: z.string().max(40), how: z.enum(Object.keys(THROWS) as [ThrowName, ...ThrowName[]]), f: z.union([z.literal(1), z.literal(-1)]), x: spot, y: spot });
const Knock = z.strictObject({ n: z.number().int().min(0).max(255), by: z.string().max(40), x: spot, y: spot, vx: z.number(), vy: z.number(), toss: z.boolean(), dmg: z.number().min(0).max(100), hang: z.number().min(0).max(0.3).default(0) }); // hang: s his game stands still from the impact
const FASTEST = 1200; // px/s, more than any blow in the game gives

type Way = Throw & { how: string; by: string; x?: number; y?: number; hang?: number };
interface Offer { how: string; at: number; release?: z.infer<typeof Release> }
type BrawlClient = Client<{ auth: Account }>;
interface Metadata { name: string; host: string; mode: string; build: string }

export class BrawlRoom extends Room<{ state: BrawlState; metadata: Metadata; client: BrawlClient }> {
  maxClients = SEATS;
  maxMessagesPerSecond = 240;
  state = new BrawlState();

  private build = "";
  private mixed = 0;
  private timer: { clear(): void } | null = null;
  /** Grabs on their way to the victim's game, by "attacker>victim". */
  private offers = new Map<string, Offer>();
  /** How often each fighter was sent flying. */
  private launches = new Map<string, number>();
  private holds = new Map<string, { clear(): void }>();

  static async onAuth(token: string): Promise<Account> {
    const account = store().accountByToken(token);
    if (!account) throw new ServerError(401, "Unknown account");
    return account;
  }

  messages = {
    /** n: the sender's round. What is left over from the round before must not kill anybody in this one. */
    say: validate(Say, (client: BrawlClient, { n, to, m }: z.infer<typeof Say>) => {
      const me = this.state.fighters.get(client.sessionId);
      if (!me || this.state.phase === "waiting" || n !== this.state.round) return;
      if (m.t === "s") this.watchHealth(client.sessionId, me, m.s);
      if (m.k === "blow") {
        const foe = to === undefined ? undefined : this.state.fighters.get(to);
        if (!foe || this.state.phase !== "fight" || this.sideOf(to!, foe) === this.sideOf(client.sessionId, me)) return; // no friendly fire
        if (m.kind === "hit" && (GRABS as readonly unknown[]).includes(m.fate)) this.offers.set(`${client.sessionId}>${to}`, { how: m.fate as string, at: this.clock.currentTime });
      }
      const packet = { from: client.sessionId, n, m };
      if (to !== undefined) this.clients.find((c) => c.sessionId === to)?.send("say", packet);
      else this.broadcast("say", packet, { except: client });
    }),
    /** From the victim's game: that grab landed on me, or I got out of it. */
    grab: validate(Grab, (client: BrawlClient, { n, by, took }: z.infer<typeof Grab>) => {
      const id = client.sessionId, me = this.state.fighters.get(id), foe = this.state.fighters.get(by), key = `${by}>${id}`, offer = this.offers.get(key);
      if (!me || n !== this.state.round) return;
      this.offers.delete(key);
      if (!took) { this.clients.find((c) => c.sessionId === by)?.send("miss", { id, n }); return; } // his game has him on the blade already
      if (me.grabbedBy) return;
      const fair = offer && foe?.alive && foe.connected && me.alive && this.state.phase === "fight" && this.clock.currentTime - offer.at < TIMES.offer;
      if (!fair) { this.launch(id, { ...THROWS.drop, how: "drop", by }); return; } // he hangs there on his own screen: get him down
      me.grabbedBy = by;
      me.grabHow = offer.how;
      if (offer.release) { this.letGo(id, me, offer.release); return; } // thrown before the word of the grab had made its way here
      this.holds.set(id, this.clock.setTimeout(() => this.drop(id), TIMES.hold));
      this.broadcastPatch(); // now, not with the next patch
    }),
    /** From the attacker's game: I throw him. Which way is his to say, how fast is not. */
    release: validate(Release, (client: BrawlClient, r: z.infer<typeof Release>) => {
      const held = this.state.fighters.get(r.id);
      if (!held || r.n !== this.state.round) return;
      if (held.grabbedBy === client.sessionId) { this.letGo(r.id, held, r); return; }
      const offer = this.offers.get(`${client.sessionId}>${r.id}`);
      if (offer) offer.release = r;
    }),
    /** From the victim's game: this blow pushed me, from here, this fast. */
    knock: validate(Knock, (client: BrawlClient, k: z.infer<typeof Knock>) => {
      const me = this.state.fighters.get(client.sessionId);
      if (!me || me.grabbedBy || !me.alive || k.n !== this.state.round || this.state.phase === "waiting") return;
      const within = (v: number) => Math.max(-FASTEST, Math.min(FASTEST, v));
      this.launch(client.sessionId, { how: "knock", by: k.by, x: k.x, y: k.y, vx: within(k.vx), vy: within(k.vy), toss: k.toss, dmg: k.dmg, hang: k.hang });
    }),
    settings: validate(Settings, async (client: BrawlClient, change: z.infer<typeof Settings>) => {
      if (!this.mayChange(client)) return;
      if (change.mode) this.state.mode = change.mode;
      if (change.private !== undefined) this.state.isPrivate = change.private;
      await this.publish();
    }),
    /** Everybody picks his own team, as long as there is room in it. */
    team: validate(Team, (client: BrawlClient, { team }: z.infer<typeof Team>) => {
      const me = this.state.fighters.get(client.sessionId);
      if (me && this.state.phase === "waiting" && this.inTeam(team) < SEATS / 2) me.team = team;
    }),
    /** With four players no team has room: the host goes through the three ways to pair them. */
    mix: validate(Nothing, (client: BrawlClient) => {
      if (!this.mayChange(client)) return;
      const teams = () => [...this.state.fighters.values()].map((f) => f.team).join(""), was = teams();
      for (let i = 0; i < SEATS && teams() === was; i++) this.pairUp(++this.mixed); // never the same again
    }),
    start: validate(Nothing, async (client: BrawlClient) => {
      if (!this.mayChange(client) || this.clients.length < 2) return;
      await this.lock();
      if (this.state.phase !== "waiting") return;
      if (this.state.fighters.size >= 2) this.beginMatch();
      else await this.unlock(); // somebody left this very moment
    }),
  };

  async onCreate(raw: unknown) {
    const parsed = Options.safeParse(raw ?? {});
    if (!parsed.success) throw new ServerError(400, parsed.error.issues[0]?.message ?? "Bad room options");
    const o = parsed.data;
    if (o.code && (await matchMaker.getRoomById(o.code))) throw new ServerError(409, `Code ${o.code} is already in use`);
    this.roomId = o.code ?? (await freshCode());
    this.build = o.build;
    this.state.name = cleanName(o.name, "");
    this.state.isPrivate = o.private;
    this.state.mode = o.mode;
    this.state.toWin = TO_WIN;
    if (o.private) await this.setPrivate(true); // before anyone can hear of the room
  }

  async onJoin(client: BrawlClient, options?: { build?: unknown }) {
    if (options?.build !== this.build) throw new ServerError(409, "This lobby runs another version of the game. Reload the page");
    const who = new Fighter();
    who.name = this.freeName(client.auth?.name ?? "Ashen One");
    who.team = this.inTeam(0) <= this.inTeam(1) ? 0 : 1;
    who.slot = this.state.fighters.size;
    this.state.fighters.set(client.sessionId, who);
    if (this.state.hostId) return;
    this.state.hostId = client.sessionId;
    if (!this.state.name) this.state.name = `${who.name}'s Lobby`;
    await this.publish();
  }

  onDrop(client: BrawlClient) {
    const who = this.state.fighters.get(client.sessionId);
    if (!who || this.state.phase === "waiting") return; // nothing to come back to: let the seat go
    who.connected = false;
    this.dropAll(client.sessionId);
    this.allowReconnection(client, TIMES.reconnect);
    const round = this.state.round;
    this.clock.setTimeout(() => { // nobody can hit him, so he may not hold up the round
      if (who.connected || this.state.round !== round || this.state.phase !== "fight") return;
      who.alive = false;
      this.judge();
    }, TIMES.absent);
  }

  onReconnect(client: BrawlClient) {
    const who = this.state.fighters.get(client.sessionId);
    if (who) who.connected = true;
  }

  async onLeave(client: BrawlClient) {
    this.dropAll(client.sessionId);
    this.free(client.sessionId);
    this.launches.delete(client.sessionId);
    this.state.fighters.delete(client.sessionId);
    if (!this.state.fighters.size) return;
    if (this.state.hostId === client.sessionId) { // the longest here takes over
      this.state.hostId = [...this.state.fighters.keys()][0]!;
      await this.publish();
    }
    if (this.state.phase === "waiting" || this.state.phase === "over") return;
    if (this.sides(() => true).length < 2) this.endMatch(this.sides(() => true)[0] ?? "");
    else this.judge();
  }

  // ---- The match ----
  private beginMatch() {
    const four = this.state.fighters.size === SEATS;
    this.state.playing = this.state.mode === "2v2" && four ? "2v2" : "ffa";
    if (this.state.playing === "2v2" && this.inTeam(0) !== SEATS / 2) this.pairUp(this.mixed);
    const all = [...this.state.fighters.values()];
    if (this.state.playing === "2v2") all.sort((a, b) => a.team - b.team); // a team starts side by side
    all.forEach((f, i) => { f.slot = i; f.wins = 0; f.alive = true; });
    this.state.round = 0;
    this.state.winner = "";
    this.go("gear", TIMES.gear, () => this.beginRound());
  }

  private beginRound() {
    this.state.round++;
    this.state.winner = "";
    this.freeAll();
    for (const f of this.state.fighters.values()) f.alive = true;
    this.go("ready", TIMES.ready, () => {
      this.go("fight", 0);
      for (const f of this.state.fighters.values()) if (!f.connected) f.alive = false; // gone before it began
      this.judge();
    });
  }

  private watchHealth(id: string, f: Fighter, state: unknown) {
    const hp = (state as { hp?: unknown } | null | undefined)?.hp;
    if (this.state.phase !== "fight" || !f.alive || typeof hp !== "number" || hp > 0) return;
    f.alive = false;
    this.free(id);
    this.dropAll(id);
    this.judge();
  }

  // ---- Held and thrown ----
  private letGo(id: string, f: Fighter, r: z.infer<typeof Release>) {
    const t = THROWS[r.how];
    this.launch(id, { ...t, vx: t.vx * r.f, how: r.how, by: f.grabbedBy, x: r.x, y: r.y });
  }
  private drop(id: string) {
    const by = this.state.fighters.get(id)?.grabbedBy;
    if (by) this.launch(id, { ...THROWS.drop, how: "drop", by });
  }
  /** Whoever hangs on him falls off. */
  private dropAll(holder: string) {
    for (const [id, f] of this.state.fighters.entries()) if (f.grabbedBy === holder) this.drop(id);
    for (const key of this.offers.keys()) if (key.split(">").includes(holder)) this.offers.delete(key);
  }
  /** The one and only word on how somebody flies. The state goes first: nobody may hear of the throw while `grabbedBy` still says he is held. */
  private launch(id: string, way: Way) {
    this.free(id);
    const q = (this.launches.get(id) ?? 0) + 1;
    this.launches.set(id, q);
    this.broadcastPatch();
    this.broadcast("launch", { id, q, n: this.state.round, ...way });
  }
  private free(id: string) {
    this.holds.get(id)?.clear();
    this.holds.delete(id);
    const f = this.state.fighters.get(id);
    if (f?.grabbedBy) f.grabbedBy = f.grabHow = "";
  }
  private freeAll() {
    for (const id of this.state.fighters.keys()) this.free(id);
    this.offers.clear();
  }

  /** One side left: wait a moment, because two may have struck each other down, then give the round away. */
  private judge() {
    if (this.state.phase !== "fight" || this.timer || this.sides((f) => f.alive).length > 1) return;
    this.timer = this.clock.setTimeout(() => {
      this.timer = null;
      const side = this.sides((f) => f.alive)[0] ?? "";
      let wins = 0;
      for (const [id, f] of this.state.fighters.entries()) if (this.sideOf(id, f) === side) wins = ++f.wins;
      if (wins >= TO_WIN) { this.endMatch(side); return; }
      this.state.winner = side;
      this.go("rest", TIMES.rest, () => this.beginRound());
    }, TIMES.draw);
  }

  private endMatch(side: string) {
    this.state.winner = side;
    this.go("over", TIMES.over, () => {
      this.freeAll();
      this.state.round = 0;
      this.go("waiting", 0);
      void this.unlock();
    });
  }

  private go(phase: string, ms: number, then?: () => void) {
    this.timer?.clear();
    this.timer = null;
    this.state.phase = phase;
    this.state.ms = ms;
    this.state.turn = (this.state.turn + 1) % 65_536;
    if (then) this.timer = this.clock.setTimeout(() => { this.timer = null; then(); }, ms);
  }

  // ---- Sides and teams ----
  private sideOf(id: string, f: Fighter) {
    return this.state.playing === "2v2" ? `team${f.team}` : id;
  }
  private sides(fits: (f: Fighter) => boolean) {
    return [...new Set([...this.state.fighters.entries()].filter(([, f]) => fits(f)).map(([id, f]) => this.sideOf(id, f)))];
  }
  /** Guests all have the same name: the second one is "Ashen One 2". */
  private freeName(name: string) {
    const taken = new Set([...this.state.fighters.values()].map((f) => f.name));
    for (let n = 1; ; n++) {
      const free = n === 1 ? name : `${name} ${n}`;
      if (!taken.has(free)) return free;
    }
  }
  private inTeam(team: number) {
    return [...this.state.fighters.values()].filter((f) => f.team === team).length;
  }
  private pairUp(n: number) {
    const all = [...this.state.fighters.values()], mate = 1 + (n % Math.max(1, all.length - 1));
    all.forEach((f, i) => { f.team = i === 0 || i === mate ? 0 : 1; });
  }
  private mayChange(client: BrawlClient) {
    return client.sessionId === this.state.hostId && this.state.phase === "waiting";
  }

  private publish() {
    return this.setMatchmaking({
      private: this.state.isPrivate,
      metadata: { name: this.state.name, host: this.state.fighters.get(this.state.hostId)?.name ?? "", mode: this.state.mode, build: this.build },
    });
  }
}
