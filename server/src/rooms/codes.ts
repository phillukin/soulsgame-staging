import { randomInt } from "node:crypto";
import { matchMaker } from "colyseus";

// Room codes, the same for every kind of room: the code IS the room's id
export const CODE = /^[A-Z0-9]{2,8}$/;
const LETTERS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no I, O, 0 or 1

export async function freshCode(): Promise<string> {
  for (;;) {
    const code = Array.from({ length: 6 }, () => LETTERS[randomInt(LETTERS.length)]).join("");
    if (!(await matchMaker.getRoomById(code))) return code;
  }
}
