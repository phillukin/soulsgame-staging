import { schema, t, type SchemaType } from "@colyseus/schema";

export const Fighter = schema({
  name: t.string().default(""),
  slot: t.uint8().default(0), // where he starts each round, from left to right
  team: t.uint8().default(0), // 0 or 1. Only counts in 2v2
  wins: t.uint8().default(0), // rounds. Both of a team always have the same
  alive: t.boolean().default(true),
  connected: t.boolean().default(true),
  grabbedBy: t.string().default(""), // the sessionId of whoever holds him. While it is set, every game hangs him on that one's blade, and nobody reads his position
  grabHow: t.string().default(""), // skewer (blade or jaws), hook, roll
}, "Fighter");
export type Fighter = SchemaType<typeof Fighter>;

export const BrawlState = schema({
  name: t.string().default(""),
  isPrivate: t.boolean().default(false),
  mode: t.string().default("ffa"), // what the host picked: ffa, 2v2
  playing: t.string().default("ffa"), // what this match is: a 2v2 started without four players is an ffa
  phase: t.string().default("waiting"), // waiting, gear, ready, fight, rest, over
  turn: t.uint16().default(0), // goes up with every change of phase
  ms: t.uint16().default(0), // how long this phase lasts, 0 = open end
  round: t.uint8().default(0),
  toWin: t.uint8().default(3),
  winner: t.string().default(""), // of the round (rest) or match (over): a sessionId, team0, team1, or '' for a draw
  hostId: t.string().default(""),
  fighters: t.map(Fighter),
}, "BrawlState");
export type BrawlState = SchemaType<typeof BrawlState>;
