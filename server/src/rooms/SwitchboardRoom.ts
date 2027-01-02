import { type AuthContext, type Client, Room, ServerError, validate } from "colyseus";
import { z } from "zod";
import { type Account, store } from "../db/store.js";

// SWITCHBOARD: what PeerJS does for js/net-world.js (co-op, invasions), done here. Every game keeps one line to it for as long as
// it is open. Over that line it takes names, dials names, and talks over the wires that come of it. The server passes the text on
// unread: the host's game still runs the world. The game's side is the second half of js/net-colyseus.js.

const NAMES_EACH = 8, WIRES_EACH = 64; // one game needs 4 names, and dials up to 18 signs in one search
const Name = z.string().regex(/^[A-Za-z0-9_-]{1,80}$/);
const Nonce = z.number().int().nonnegative();
const Open = z.strictObject({ id: Name, key: z.string().min(8).max(64) });
const Shut = z.strictObject({ id: Name });
const Dial = z.strictObject({ n: Nonce, to: Name });
const Say = z.strictObject({ w: Nonce, m: z.string().max(60_000) });
const Cut = z.strictObject({ w: Nonce });

type Caller = Client<{ auth: Account }>;
interface Wire { ends: [Caller, Caller] }

// Shared by all rooms of this kind, so that it never matters which one somebody is in
const names = new Map<string, { client: Caller; key: string }>();
const wires = new Map<number, Wire>();
let lastWire = 0;

export class SwitchboardRoom extends Room<{ client: Caller }> {
  maxClients = 500;
  maxMessagesPerSecond = 600; // a host with three guests sends each about 25 a second, and events on top

  static async onAuth(token: string, _options: unknown, _context: AuthContext): Promise<Account> {
    const account = store().accountByToken(token);
    if (!account) throw new ServerError(401, "Unknown account");
    return account;
  }

  messages = {
    /** Takes a name. The same key may take it back, when its old line has not been noticed to be dead yet. */
    open: validate(Open, (client: Caller, { id, key }: z.infer<typeof Open>) => {
      const held = names.get(id);
      const full = [...names.values()].filter((n) => n.client === client).length >= NAMES_EACH;
      if ((held && held.key !== key) || (full && held?.client !== client)) {
        client.send("taken", { id });
        return;
      }
      names.set(id, { client, key });
      client.send("opened", { id });
    }),
    shut: validate(Shut, (client: Caller, { id }: z.infer<typeof Shut>) => {
      if (names.get(id)?.client === client) names.delete(id);
    }),
    /** Calls a name. Both ends get the number of the wire, or the caller hears that nobody is there. */
    dial: validate(Dial, (client: Caller, { n, to }: z.infer<typeof Dial>) => {
      const other = names.get(to)?.client;
      const own = [...wires.values()].filter((w) => w.ends[0] === client).length;
      if (!other || own >= WIRES_EACH) {
        client.send("gone", { n });
        return;
      }
      const w = ++lastWire;
      wires.set(w, { ends: [client, other] });
      other.send("ring", { w, to });
      client.send("wired", { n, w });
    }),
    say: validate(Say, (client: Caller, { w, m }: z.infer<typeof Say>) => {
      otherEnd(client, w)?.send("say", { w, m });
    }),
    cut: validate(Cut, (client: Caller, { w }: z.infer<typeof Cut>) => {
      const other = otherEnd(client, w);
      if (!other) return;
      wires.delete(w);
      other.send("cut", { w });
    }),
  };

  // No seat is held for a dropped line: the game comes back with a new one, takes its names again and dials again
  onLeave(client: Caller) {
    for (const [id, n] of names) if (n.client === client) names.delete(id);
    for (const [w, { ends }] of wires) {
      if (!ends.includes(client)) continue;
      wires.delete(w);
      const other = ends[0] === client ? ends[1] : ends[0];
      if (other !== client) other.send("cut", { w });
    }
  }
}

function otherEnd(client: Caller, w: number): Caller | undefined {
  const ends = wires.get(w)?.ends;
  if (!ends || !ends.includes(client)) return undefined;
  return ends[0] === client ? ends[1] : ends[0];
}
