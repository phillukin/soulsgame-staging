import { defineRoom, defineServer, LobbyRoom, WebSocketTransport } from "colyseus";
import { routes } from "./http/routes.js";
import { ArenaRoom } from "./rooms/ArenaRoom.js";
import { BrawlRoom } from "./rooms/BrawlRoom.js";
import { SwitchboardRoom } from "./rooms/SwitchboardRoom.js";

export const server = defineServer({
  greet: false,
  transport: new WebSocketTransport({ maxPayload: 64 * 1024 }),
  rooms: {
    lobby: defineRoom(LobbyRoom), // the public list, live
    arena: defineRoom(ArenaRoom).filterBy(["quick", "build"]).enableRealtimeListing(),
    brawl: defineRoom(BrawlRoom).enableRealtimeListing(), // lobbies of up to 4: 2v2 and free for all
    switchboard: defineRoom(SwitchboardRoom), // story co-op and invasions
  },
  routes,
});

export default server;
