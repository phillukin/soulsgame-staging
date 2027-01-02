// How somebody who was held flies when he is let go. THE SERVER DECIDES THIS: a client only says which way out it was.
// The attacker's game shows the same throw at once (throwOff() in js/greatsword-arts.js, maceHeld() in js/mace-arts.js), so the
// numbers must be equal there; test/brawl.test.ts compares them.

/** vx: px/s, forwards as the attacker looks. vy: px/s, up is negative. dmg: what the landing costs. toss: he tumbles and lands flat; else he keeps his feet. */
export interface Throw { vx: number; vy: number; dmg: number; toss: boolean }

export const THROWS = {
  lift: { vx: -640, vy: -300, dmg: 26, toss: true }, // greatsword heavy: over the shoulder
  charge: { vx: 700, vy: -330, dmg: 30, toss: true }, // the blood charge
  jaws: { vx: 940, vy: -360, dmg: 34, toss: true }, // the dragon's grab
  roll: { vx: 430, vy: -340, dmg: 20, toss: true }, // off the boulder
  hook: { vx: 60, vy: 0, dmg: 0, toss: false }, // hauled in, and dazed
  drop: { vx: 0, vy: 0, dmg: 0, toss: true }, // the attacker was struck, fell or left
} as const satisfies Record<string, Throw>;
export type ThrowName = keyof typeof THROWS;

/** The blows that take hold of somebody. */
export const GRABS = ["skewer", "hook", "roll"] as const;
