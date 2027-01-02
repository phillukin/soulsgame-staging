import { randomInt } from "node:crypto";
import { type Client, matchMaker, Room, ServerError, validate } from "colyseus";
import { z } from "zod";
import { type Account, store } from "../db/store.js";
import { cleanName } from "../game/text.js";
import { ArenaState, Duelist } from "./schema/ArenaState.js";

// ARENA: one 1v1 match. For now it RELAYS the packets of js/net-p2p.js unchanged, so each game still judges its own hits as it
// does over PeerJS. The server owns who is in the room, who may join, the host's settings and the score. The score is counted
// from what each player reports about himself, so results stay unranked until the fight itself runs here.

const CODE = /^[A-Z0-9]{2,8}$/;
const LETTERS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no I, O, 0 or 1
const RECONNECT_SECONDS = 45; // NET.giveUp in js/net-p2p.js
const CLOSE_AFTER = 6000; // ms both players get to see the end

const FirstTo = z.number().int().min(0).max(10);
const Options = z.object({
  build: z.string().max(40).default(""),
  quick: z.boolean().default(false), // made by Find Match: always public, without settings
  name: z.string().max(60).optional(),
  private: z.boolean().default(false),
  code: z.string().regex(CODE, "A room code has 2 to 8 letters or digits").optional(),
  firstTo: FirstTo.default(0),
});
const Settings = z.strictObject({ name: z.string().max(60).optional(), private: z.boolean().optional(), firstTo: FirstTo.optional() });
const Relay = z.looseObject({ type: z.enum(["state", "event", "ping", "pong", "bye"]) });
const Ready = z.object({ build: z.string().max(40) });

type ArenaClient = Client<{ auth: Account }>;
interface Metadata {
  name: string;
  host: string;
  firstTo: number;
  build: string;
  quick: boolean;
}

export class ArenaRoom extends Room<{ state: ArenaState; metadata: Metadata; client: ArenaClient }> {
  maxClients = 2;
  maxMessagesPerSecond = 240; // the game sends about 25 states a second, and effects on top
  state = new ArenaState();

  private build = "";
  private quick = false;
  private ready = new Map<string, string>(); // who is listening, and on which build
  private down = new Set<string>(); // who is lying dead right now, so that one death counts once

  static async onAuth(token: string): Promise<Account> {
    const account = store().accountByToken(token);
    if (!account) throw new ServerError(401, "Unknown account");
    return account;
  }

  messages = {
    /** Sent once the client is listening. The match starts when both have. */
    ready: validate(Ready, (client: ArenaClient, { build }: z.infer<typeof Ready>) => {
      if (this.state.phase !== "waiting" || this.ready.has(client.sessionId)) return;
      this.ready.set(client.sessionId, build);
      if (this.ready.size === 2) this.begin();
    }),
    relay: validate(Relay, (client: ArenaClient, packet: z.infer<typeof Relay>) => {
      if (this.state.phase === "waiting") return;
      if (packet.type === "state") this.watchHealth(client.sessionId, packet.state);
      this.rivalOf(client.sessionId)?.send("relay", { ...packet, sender: client.sessionId }); // who it is from is never left to the sender
    }),
    /** The host's settings, until the match begins. */
    settings: validate(Settings, async (client: ArenaClient, change: z.infer<typeof Settings>) => {
      if (client.sessionId !== this.state.hostId || this.state.phase !== "waiting" || this.quick) return;
      if (change.name !== undefined) this.state.name = cleanName(change.name, this.state.name);
      if (change.private !== undefined) this.state.isPrivate = change.private;
      if (change.firstTo !== undefined) this.state.firstTo = change.firstTo;
      await this.publish();
    }),
  };

  async onCreate(raw: unknown) {
    const parsed = Options.safeParse(raw ?? {});
    if (!parsed.success) throw new ServerError(400, parsed.error.issues[0]?.message ?? "Bad room options");
    const o = parsed.data;
    this.build = o.build;
    this.quick = o.quick;
    if (o.quick) {
      this.state.name = "Quick Match";
      return;
    }
    if (o.code && (await matchMaker.getRoomById(o.code))) throw new ServerError(409, `Code ${o.code} is already in use`);
    this.roomId = o.code ?? (await freshCode()); // the room code IS the room's id
    this.state.name = cleanName(o.name, "");
    this.state.isPrivate = o.private;
    this.state.firstTo = o.firstTo;
    if (o.private) await this.setPrivate(true); // before anyone can hear of the room
  }

  async onJoin(client: ArenaClient) {
    const host = !this.state.hostId, who = new Duelist();
    who.name = client.auth?.name ?? "Ashen One";
    who.role = host ? "p1" : "p2";
    this.state.duelists.set(client.sessionId, who);
    if (!host) return;
    this.state.hostId = client.sessionId;
    if (!this.state.name) this.state.name = `${who.name}'s Arena`;
    await this.publish();
  }

  onDrop(client: ArenaClient) {
    if (this.state.phase !== "fighting") return; // nothing to come back to: let the seat go
    const who = this.state.duelists.get(client.sessionId);
    if (who) who.connected = false;
    this.allowReconnection(client, RECONNECT_SECONDS);
    this.rivalOf(client.sessionId)?.send("rival", { connected: false });
  }

  onReconnect(client: ArenaClient) {
    const who = this.state.duelists.get(client.sessionId);
    if (who) who.connected = true;
    const rival = this.rivalOf(client.sessionId);
    rival?.send("rival", { connected: true });
    client.send("rival", { connected: Boolean(rival) }); // he may have dropped meanwhile
  }

  async onLeave(client: ArenaClient) {
    const was = this.state.phase, rival = this.rivalOf(client.sessionId);
    this.state.duelists.delete(client.sessionId);
    this.ready.delete(client.sessionId);
    if (was === "fighting") {
      this.state.phase = "over";
      rival?.send("relay", { type: "bye", sender: client.sessionId });
      this.closeSoon();
    } else if (was === "waiting" && client.sessionId === this.state.hostId) { // the host left before it began: whoever is there takes over
      const heir = rival && this.state.duelists.get(rival.sessionId);
      this.state.hostId = heir ? rival.sessionId : "";
      if (!heir) return;
      heir.role = "p1";
      await this.publish();
    }
  }

  private rivalOf(id: string): ArenaClient | undefined {
    return this.clients.find((c) => c.sessionId !== id);
  }

  private begin() {
    this.state.phase = "fighting";
    void this.lock();
    for (const c of this.clients) {
      const rival = this.rivalOf(c.sessionId);
      if (!rival) continue;
      c.send("matched", {
        role: this.state.duelists.get(c.sessionId)?.role ?? "p1",
        sender: rival.sessionId,
        build: this.ready.get(rival.sessionId) ?? "",
        rival: this.state.duelists.get(rival.sessionId)?.name ?? "",
      });
    }
  }

  /** Counts a round for the rival each time a player's own health reaches zero. */
  private watchHealth(id: string, state: unknown) {
    const hp = (state as { hp?: unknown } | null | undefined)?.hp;
    if (this.state.phase !== "fighting" || typeof hp !== "number") return;
    if (hp > 0) {
      this.down.delete(id);
      return;
    }
    if (this.down.has(id)) return;
    this.down.add(id);
    for (const [sessionId, winner] of this.state.duelists.entries()) {
      if (sessionId === id || winner.score >= 255) continue;
      winner.score++;
      if (!this.state.firstTo || winner.score < this.state.firstTo) continue;
      this.state.phase = "over";
      this.broadcast("over", { winner: sessionId });
      this.closeSoon();
    }
  }

  private closeSoon() {
    void this.lock();
    this.clock.setTimeout(() => void this.disconnect(), CLOSE_AFTER);
  }

  /** What the lobby shows. Private rooms never appear there. */
  private publish() {
    return this.setMatchmaking({
      private: this.state.isPrivate,
      metadata: {
        name: this.state.name,
        host: this.state.duelists.get(this.state.hostId)?.name ?? "",
        firstTo: this.state.firstTo,
        build: this.build,
        quick: this.quick,
      },
    });
  }
}

async function freshCode(): Promise<string> {
  for (;;) {
    const code = Array.from({ length: 6 }, () => LETTERS[randomInt(LETTERS.length)]).join("");
    if (!(await matchMaker.getRoomById(code))) return code;
  }
}
