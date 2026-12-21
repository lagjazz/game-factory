import { describe, expect, it } from "vitest";
import { blockedAt, coverSpots, crossAt, LOW, makeNav, pushOut, solidsOf, walkable } from "../shooter/map.js";
import { FUSE, MUZZLE, Shooter, STEP, TORSO } from "../shooter/sim.js";
import { clearShot, playerBot, safeThrow } from "../shooter/ai.js";
import { playGame, playGames } from "../shooter/botgame.mjs";
import example from "../specs/shooter.json";

const W = { rifle: { damage: 20, rate: 10, spread: [0, 0], range: 40, speed: 80, mag: 5, reload: 1, laser: true } };
const game = ({ map = {}, ...over } = {}) => ({
  map: { size: [-20, -10, 20, 10], roads: { s: [[-25, 0], [15, 0]] }, cover: [[0, -2, 0, 2]], ...map },
  player: { unit: "p", at: [-10, 0] },
  units: { p: { hp: 100, speed: 4, weapon: "rifle", grenades: 2 }, foe: { hp: 40, speed: 3, weapon: "rifle" } },
  weapons: W,
  fights: [],
  exit: [19, 9, 0.5], // far away: a test ends only when it says so
  ...over,
});
const run = (s, it, seconds) => {
  const out = [];
  for (let i = 0; i < seconds / STEP; i++) out.push(...s.step(typeof it === "function" ? it() : it));
  return out;
};

describe("map", () => {
  const solids = solidsOf({ size: [-10, -10, 10, 10], cover: [[0, -2, 0, 2], [5, -2, 5, 2, "high"]], ruins: [[-5, 5, 2]] });
  it("low cover stops only what passes below its top", () => {
    expect(blockedAt(solids, -3, 0, 0.7, 3, 0, 0.7)?.wall.low).toBe(true);
    expect(blockedAt(solids, -3, 0, 1.4, 3, 0, 1.4)).toBe(null);
    expect(blockedAt(solids, 3, 0, 1.4, 7, 0, 1.4)?.wall.low).toBe(false); // the high wall
  });
  it("ruins stop everything", () => {
    expect(blockedAt(solids, -9, 5, 2, -1, 5, 2)?.round).toBeTruthy();
  });
  it("crossing a wall end counts its thickness", () => {
    expect(crossAt(-1, 2.1, 1, 2.1, 0, -2, 0, 2, 0.3)).not.toBe(null);
    expect(crossAt(-1, 3, 1, 3, 0, -2, 0, 2, 0.3)).toBe(null);
  });
  it("bodies are pushed out of walls and ruins", () => {
    const [x] = pushOut(solids, 0.1, 0, 0.4);
    expect(Math.abs(x)).toBeGreaterThan(0.6);
    expect(walkable(solids, -3, 0, 3, 0, 0.4)).toBe(false);
    expect(walkable(solids, -3, 3, 3, 3, 0.4)).toBe(true);
  });
  it("finds a way round a wall", () => {
    const nav = makeNav(solids, 0.4);
    const path = nav.path(-3, 0, 3, 0);
    expect(path.length).toBeGreaterThan(1);
    expect(path.at(-1)).toEqual([3, 0]);
    let [x, y] = [-3, 0];
    for (const [px, py] of path) {
      expect(walkable(solids, x, y, px, py, 0.4)).toBe(true);
      [x, y] = [px, py];
    }
  });
  it("cover spots sit on both sides of a wall", () => {
    const spots = coverSpots(solids).filter((s) => s.wall?.id === 0);
    expect(spots.some((s) => s.x < 0)).toBe(true);
    expect(spots.some((s) => s.x > 0)).toBe(true);
  });
});

describe("shooting", () => {
  it("a crouching soldier behind low cover is not hit; standing up he is", () => {
    const g = game({ fights: [{ name: "f", zone: [-20, -10, 20, 10], groups: [{ unit: "foe", at: [0.9, 0] }] }] });
    const s = new Shooter(g, 1);
    const foe = s.units.find((u) => u.side === "them");
    foe.brain.next = 1e9; // stands still and never fights
    foe.alert = true; // one who knows there is a fight drops behind cover
    run(s, {}, 0.2);
    expect(foe.crouching).toBe(true); // still behind low cover: down in it
    const hp = foe.hp;
    run(s, { ax: foe.x, ay: foe.y, fire: true }, 0.5);
    expect(foe.hp).toBe(hp);
    foe.manual = false;
    foe.cover = null;
    s.nearCover = () => null; // as if out in the open
    run(s, { ax: foe.x, ay: foe.y, fire: true }, 1.5); // past the reload
    expect(foe.hp).toBeLessThan(hp);
  });
  it("muzzle and torso heights put a crouched body under the cover top", () => {
    expect(TORSO.crouch).toBeLessThan(LOW);
    expect(MUZZLE.peek).toBeGreaterThan(LOW);
  });
  it("an empty magazine reloads and fills again", () => {
    const s = new Shooter(game({ map: { cover: [] } }), 1);
    const ev = run(s, { ax: 10, ay: 0, fire: true }, 0.6);
    expect(ev.some((e) => e.type === "reload")).toBe(true);
    run(s, {}, 1.2);
    expect(s.ammo(s.player)).toBe(5);
  });
  it("a grenade flies, waits for its fuse and hurts what is near", () => {
    const g = game({ map: { cover: [] }, fights: [{ name: "f", zone: [5, -10, 20, 10], groups: [{ unit: "foe", at: [0, 5] }] }] });
    const s = new Shooter(g, 1);
    const foe = s.units.find((u) => u.side === "them");
    foe.brain.next = 1e9;
    const ev = run(s, () => (s.time < 0.05 ? { grenade: [0, 5] } : {}), FUSE + 0.3);
    expect(ev.some((e) => e.type === "boom")).toBe(true);
    expect(foe.alive).toBe(false);
    expect(s.player.grenades).toBe(1);
  });
  it("one can tell before throwing where a grenade will burst: off a wall it comes back", () => {
    const open = new Shooter(game({ map: { cover: [] } }), 1);
    const [x, y] = open.landing(open.player, [-2, 0]);
    expect(Math.hypot(x + 2, y)).toBeLessThan(2.5); // 8 m away, in the open: about there
    const walled = new Shooter(game({ map: { cover: [[-8.5, -3, -8.5, 3, "high"]] } }), 1);
    const [wx] = walled.landing(walled.player, [-2, 0]); // a wall 1.5 m ahead
    expect(wx).toBeLessThan(-8.5); // it bounced back to this side, at the thrower's feet
  });
  it("a soldier throws no grenade that would burst on itself or a friend", () => {
    const g = game({ map: { cover: [[-8.5, -3, -8.5, 3, "high"]] }, fights: [{ name: "f", zone: [-20, -10, 20, 10], groups: [{ unit: "foe", at: [-10, 0] }, { unit: "foe", at: [4, 6] }] }] });
    const s = new Shooter(g, 1);
    const [inside, other] = s.units.filter((u) => u.side === "them");
    expect(safeThrow(s, inside, [0, 0])).toBe(false); // into the wall in front of it: back at its own feet
    expect(safeThrow(s, other, [4, -6])).toBe(true); // open ground, nobody of its own near
    expect(safeThrow(s, other, [-9, 2])).toBe(false); // its friend stands there
  });
  it("a tank holds its big gun while its own men stand by the target", () => {
    const W2 = { ...W, cannon: { damage: 60, rate: 0.25, spread: [0, 0], range: 40, speed: 45, splash: 3.2, blast: 55 } };
    const units = { p: { hp: 100, speed: 4, weapon: "rifle" }, foe: { hp: 40, speed: 3, weapon: "rifle" }, tank: { hp: 500, speed: 2, radius: 2, vehicle: true, weapon: "cannon" } };
    const g = game({ map: { cover: [] }, weapons: W2, units, fights: [{ name: "f", zone: [-20, -10, 20, 10], groups: [{ unit: "tank", at: [10, 0] }, { unit: "foe", at: [-8, 2] }] }] });
    const s = new Shooter(g, 1);
    const tank = s.units.find((u) => u.def.vehicle);
    const man = s.units.find((u) => u.side === "them" && !u.def.vehicle);
    expect(clearShot(s, tank, s.player)).toBe(false); // his man is 2 m from the player: inside the blast
    man.x = 0;
    man.y = 8;
    expect(clearShot(s, tank, s.player)).toBe(true);
  });
  it("a shell's blast is a shell, not a grenade", () => {
    const s = new Shooter(game(), 1);
    s.explode([s.player.x + 1, s.player.y, 0.5], 3, 50, null);
    const hit = s.events.find((e) => e.type === "hit");
    expect(hit.weapon.name).toBe("grenade");
    s.events.length = 0;
    s.explode([s.player.x + 1, s.player.y, 0.5], 3, 50, null, false, "shell");
    expect(s.events.find((e) => e.type === "hit").weapon.name).toBe("shell");
  });
  it("a soldier throws nothing that touches a wall, nor where a wall shelters the target", () => {
    // a long room: the thrower deep inside, the foe just outside its wall. Off the wall the grenade lands near the foe
    // by distance, far from the thrower: still useless (the wall takes the blast) and it shows where he is
    const g = game({ map: { cover: [[-2, -6, -2, 6, "high"]] }, fights: [{ name: "f", zone: [-20, -10, 20, 10], groups: [{ unit: "foe", at: [-11, 0] }] }] });
    const s = new Shooter(g, 1);
    const foe = s.units.find((u) => u.side === "them");
    const [x, , , walls] = s.landing(foe, [-0.5, 0]);
    expect(walls).toBeGreaterThan(0);
    expect(x).toBeLessThan(-2); // came back inside
    expect(safeThrow(s, foe, [-0.5, 0])).toBe(false);
    expect(safeThrow(s, foe, [-6, 5])).toBe(true); // inside, in the open: fine
  });
  it("soldiers run from a grenade of their own side that comes back at them", () => {
    const g = game({ map: { cover: [] }, fights: [{ name: "f", zone: [-20, -10, 20, 10], groups: [{ unit: "foe", at: [5, 0] }] }] });
    const s = new Shooter(g, 1);
    const foe = s.units.find((u) => u.side === "them");
    Object.assign(foe, { alert: true, aware: 1 });
    s.throwGrenade(foe, [5.5, 0.5]);
    s.grenades[0].by = null; // no one to blame: only where it lands matters
    run(s, {}, FUSE + 0.3);
    expect(foe.alive).toBe(true);
    expect(Math.hypot(foe.x - 5.5, foe.y - 0.5)).toBeGreaterThan(4);
  });
  it("a fight starts when its soldiers find you, not when you walk in; it ends when the last one falls", () => {
    const g = game({ map: { cover: [] }, exit: null, fights: [{ name: "f", zone: [-12, -10, -5, 10], groups: [{ unit: "foe", at: [3, 5], face: 0 }] }] });
    const s = new Shooter(g, 1);
    run(s, {}, 0.5);
    expect(s.fights[0].state).toBe("waiting"); // it looks the other way
    run(s, { ax: 0, ay: 9, fire: true }, 0.6); // but hears the shots
    expect(s.fights[0].state).toBe("on");
    s.hurt(s.units.find((u) => u.side === "them"), 999, s.player);
    run(s, {}, STEP);
    expect(s.fights[0].state).toBe("clear");
    expect(s.result).toBe("win"); // no exit: clearing every fight wins
  });
});

describe("the example level", () => {
  it("a good computer player wins at least 3 of 8 (the gate's rule)", () => {
    const results = [1, 2, 3, 4, 5, 6, 7, 8].map((seed) => {
      const s = new Shooter(example, seed);
      while (!s.result && s.time < 600) s.step(playerBot(s));
      return { result: s.result, t: Math.round(s.time), hp: Math.round(s.player.hp), kills: s.stats.kills };
    });
    expect(results.filter((r) => r.result === "win").length, JSON.stringify(results)).toBeGreaterThanOrEqual(3);
  });
});

describe("the gate's computer games", () => {
  it("play in worker threads side by side and come out the same as one by one, in the order asked", async () => {
    const jobs = [[0.6, 2], [0.4, 1], [0.6, 1]];
    const side = await playGames(example, jobs, 2);
    expect(side).toEqual(jobs.map(([skill, seed]) => playGame(example, skill, seed)));
  }, 120000);
});

describe("friends in the way", () => {
  it("one standing still steps aside for a friend walking along a wall into it", () => {
    const g = game({ map: { cover: [[-10, 1, 10, 1, "high"]] }, player: { unit: "p", at: [3, 0.3] }, allies: [{ unit: "p", at: [0, 0.3] }] });
    const s = new Shooter(g, 1);
    const ally = s.units.find((u) => u.side === "us" && u !== s.player);
    ally.def = { ...ally.def, speed: 0 }; // it holds its place, as one at its spot does:
    run(s, () => {
      if (Math.abs(ally.y - 0.3) < 0.05) ally.x = Math.min(0, ally.x + 4 * STEP); // pushed along the wall, it walks straight back
      return { mx: -1, my: 0 };
    }, 3);
    expect(s.player.x).toBeLessThan(-2);
  });
});

describe("an enemy's ground", () => {
  it("never picks cover outside the ground it may walk (it would only press against the edge)", () => {
    // the only cover is 6 m west of its zone; it may go 3 m past the edge, not 6
    const g = game({
      map: { cover: [[-6, -3, -6, 3, "high"]] },
      fights: [{ name: "f", zone: [0, -10, 20, 10], groups: [{ unit: "foe", at: [1, 0], face: 180 }] }],
      player: { unit: "p", at: [-15, 0] },
    });
    const s = new Shooter(g, 1);
    const foe = s.units.find((u) => u.side === "them");
    Object.assign(foe, { alert: true, aware: 1 });
    foe.brain.last = { o: s.player, x: s.player.x, y: s.player.y, at: 0 };
    const spots = [];
    run(s, () => {
      if (foe.brain.spot) spots.push(foe.brain.spot.x);
      return {};
    }, 6);
    expect(spots.every((x) => x >= -3), `spots at x ${[...new Set(spots)].join(", ")}`).toBe(true);
  });
});

describe("the computer player at a corner", () => {
  it("goes round a corner after a foe it has not seen for a while, though the squad still reports it", () => {
    // a house corner between us: the foe hugs its east wall, we stand below its south wall
    const g = game({
      map: { cover: [[-6, -4, 0, -4, "high"], [0, -4, 0, 4, "high"], [-6, 4, 0, 4, "high"]] },
      fights: [{ name: "f", zone: [-20, -10, 20, 10], groups: [{ unit: "foe", at: [0.8, 3], face: 270 }] }],
      player: { unit: "p", at: [-0.5, -6] },
    });
    const s = new Shooter(g, 1);
    const foe = s.units.find((u) => u.side === "them");
    foe.def = { ...foe.def, speed: 0 }; // it stays behind the corner, as the stuck one did
    Object.assign(foe, { alert: true, aware: 1 });
    let saw = false;
    for (let i = 0; i < 40 / STEP && foe.alive; i++) {
      s.usIntel = { o: foe, x: foe.x, y: foe.y, at: s.time }; // an ally keeps telling us where it is
      s.step(playerBot(s));
      if (!blockedAt(s.solids, s.player.x, s.player.y, 1.4, foe.x, foe.y, 1.4)) saw = true;
    }
    expect(saw).toBe(true);
  });
});

describe("sight, stealth and calls", () => {
  const quiet = (over = {}) => game({ map: { cover: [] }, units: { p: { hp: 100, speed: 4, weapon: "rifle" }, foe: { hp: 40, speed: 3, weapon: "rifle" } }, ...over });
  it("a guard sees one standing in front of it after a moment, not at once", () => {
    const s = new Shooter(quiet({ fights: [{ name: "f", zone: [-20, -10, 20, 10], groups: [{ unit: "foe", at: [2, 0], face: 180 }] }] }), 1);
    const foe = s.units.find((u) => u.side === "them");
    Object.assign(foe.brain, { glance: foe.face, glanceUntil: 1e9 }); // it keeps looking ahead
    run(s, {}, 0.3);
    expect(foe.alert).toBe(false);
    expect(foe.aware).toBeGreaterThan(0);
    run(s, {}, 3);
    expect(foe.alert).toBe(true);
  });
  it("one crouching behind its back, or far off and low, is not seen", () => {
    const s = new Shooter(quiet({ fights: [{ name: "f", zone: [-20, -10, 20, 10], groups: [{ unit: "foe", at: [2, 0], face: 0 }, { unit: "foe", at: [9, 3], face: 180 }] }] }), 1);
    run(s, { crouch: true }, STEP);
    run(s, {}, 4);
    expect(s.player.crouching).toBe(true);
    expect(s.units.filter((u) => u.side === "them").every((u) => !u.alert)).toBe(true);
  });
  it("the player drops into cover by himself when he stops there, and C crouches or stands him up", () => {
    const s = new Shooter(game({ player: { unit: "p", at: [-0.9, 0] } }), 1);
    run(s, {}, 0.3);
    expect(s.player.crouching).toBe(true); // still behind the low wall
    run(s, { crouch: true }, STEP);
    expect(s.player.crouching).toBe(false); // C: up to look over it
    run(s, {}, 0.3);
    expect(s.player.crouching).toBe(false); // and stays up till he moves
    run(s, { crouch: true }, STEP);
    expect(s.player.crouching).toBe(true);
    const open = new Shooter(game({ map: { cover: [] } }), 1);
    run(open, {}, 0.3);
    expect(open.player.crouching).toBe(false); // in the open one stands
    run(open, { crouch: true }, STEP);
    expect(open.player.crouching).toBe(true);
  });
  it("holding sprint runs much faster, with the gun down, and fires again once let go", () => {
    const open = () => new Shooter(game({ map: { cover: [] } }), 1);
    const walk = open();
    run(walk, { mx: 1 }, 1);
    const fast = open();
    run(fast, { mx: 1, sprint: true }, 1);
    expect(fast.player.x - -10).toBeGreaterThan((walk.player.x - -10) * 1.5);
    expect(fast.player.sprinting).toBe(true);
    const shots = run(open(), { mx: 1, sprint: true, fire: true, ax: 10, ay: 0 }, 0.5).filter((e) => e.type === "shot");
    expect(shots.length).toBe(0); // no shooting on the run
    const s = open();
    run(s, { mx: 1, sprint: true }, 0.5);
    expect(run(s, { fire: true, ax: 10, ay: 0 }, 0.3).filter((e) => e.type === "shot").length).toBeGreaterThan(0);
    expect(s.player.sprinting).toBe(false);
  });

  it("sprint stands a crouching soldier up, and standing still is no sprint", () => {
    const s = new Shooter(game({ map: { cover: [] } }), 1);
    run(s, { crouch: true }, STEP);
    expect(s.player.crouching).toBe(true);
    run(s, { mx: 1, sprint: true }, 0.2);
    expect(s.player.crouching).toBe(false);
    run(s, { sprint: true }, 0.2);
    expect(s.player.sprinting).toBe(false);
  });

  it("one who finds you shouts, and friends near by know where you are", () => {
    const s = new Shooter(quiet({ fights: [{ name: "f", zone: [-20, -10, 20, 10], groups: [{ unit: "foe", at: [0, 0], face: 180 }, { unit: "foe", at: [12, 8], face: 0 }] }] }), 1);
    const [a, b] = s.units.filter((u) => u.side === "them");
    for (const u of [a, b]) Object.assign(u.brain, { glance: u.face, glanceUntil: 1e9 });
    run(s, {}, 3);
    expect(a.alert).toBe(true);
    expect(b.alert).toBe(true);
    expect(b.brain.last.o).toBe(s.player);
  });
  it("gunfire brings friends near by to help, even from the next fight; those far off stay where they are", () => {
    const g = quiet({
      map: { size: [-60, -10, 70, 10], roads: {}, cover: [[-4, -2, -4, 2]] }, // a low wall for the one already fighting
      player: { unit: "p", at: [-22, 0] }, // 40 m from b: it must walk well off its own ground before it can see him
      units: { p: { hp: 1e6, speed: 4, weapon: "rifle" }, foe: { hp: 40, speed: 3, weapon: "rifle" } },
      fights: [
        { name: "a", zone: [-30, -10, 0, 10], groups: [{ unit: "foe", at: [-2, 0], face: 180 }] },
        { name: "b", zone: [16, -10, 36, 10], groups: [{ unit: "foe", at: [18, 0], face: 0 }] },
        { name: "c", zone: [50, -10, 60, 10], groups: [{ unit: "foe", at: [55, 0], face: 0 }] },
      ],
    });
    const s = new Shooter(g, 1);
    const [a, b, c] = s.units.filter((u) => u.side === "them");
    for (const u of [b, c]) Object.assign(u.brain, { glance: u.face, glanceUntil: 1e9 }); // they look away, east
    a.alert = true;
    a.aware = 1;
    a.brain.last = { o: s.player, x: s.player.x, y: s.player.y, at: 0 };
    run(s, {}, 2);
    expect(b.alert).toBe(true); // 20 m from the shooting: it hears and comes
    expect(b.brain.last.o).toBe(s.player);
    expect(c.alert).toBe(false); // 57 m off: it hears nothing worth leaving its post for
    run(s, {}, 8);
    expect(b.x).toBeLessThan(13); // off its own ground (its zone ends at 16, +3), towards the fight it came to help
    expect(b.brain.target).toBe(s.player); // and close enough now to see and fight
    expect(Math.hypot(c.x - 55, c.y)).toBeLessThan(1.5);
    expect(c.alert).toBe(false);
  });
  it("help comes only from those who can walk there: a friend close but behind a long wall stays put", () => {
    const g = quiet({
      // a high wall between two streets, open only far off at its east end
      map: { size: [-30, -20, 60, 20], roads: {}, cover: [[-4, -2, -4, 2], [-30, 5, 50, 5, "high"]] },
      player: { unit: "p", at: [-12, 0] },
      units: { p: { hp: 1e6, speed: 4, weapon: "rifle" }, foe: { hp: 40, speed: 3, weapon: "rifle" } },
      fights: [
        { name: "a", zone: [-20, -20, 0, 5], groups: [{ unit: "foe", at: [-2, 0], face: 180 }] },
        { name: "b", zone: [-20, 5, 0, 20], groups: [{ unit: "foe", at: [-2, 15], face: 90 }] },
      ],
    });
    const s = new Shooter(g, 1);
    const [a, b] = s.units.filter((u) => u.side === "them");
    Object.assign(b.brain, { glance: b.face, glanceUntil: 1e9 });
    a.alert = true;
    a.aware = 1;
    a.brain.last = { o: s.player, x: s.player.x, y: s.player.y, at: 0 };
    run(s, {}, 3);
    expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeLessThan(24); // near as the crow flies
    expect(b.alert).toBe(false); // but a 100 m walk round the wall
  });
  it("a hit staggers; a fallen foe leaves a magazine the player can pick up", () => {
    const g = quiet({ weapons: { rifle: { ...W.rifle, ammo: 40 } }, fights: [{ name: "f", zone: [-20, -10, 20, 10], groups: [{ unit: "foe", at: [-8, 0] }] }] });
    const s = new Shooter(g, 1);
    const foe = s.units.find((u) => u.side === "them");
    s.player.guns[0].spare = 0;
    s.hurt(foe, 10, s.player);
    expect(foe.flinch).toBeGreaterThan(0);
    s.hurt(foe, 99, s.player);
    const ev = run(s, { mx: 1 }, 0.6);
    expect(ev.some((e) => e.type === "ammo")).toBe(true);
    expect(s.player.guns[0].spare).toBeGreaterThan(0);
  });
  it("a bullet passing close is heard going by", () => {
    const s = new Shooter(quiet({ units: { p: { hp: 1000, speed: 4, weapon: "rifle" }, foe: { hp: 40, speed: 3, weapon: "rifle", skill: 0 } }, fights: [{ name: "f", zone: [-20, -10, 20, 10], groups: [{ unit: "foe", at: [5, 0] }] }] }), 1);
    const foe = s.units.find((u) => u.side === "them");
    foe.brain.next = 1e9;
    foe.intent = {};
    const ev = [];
    for (let i = 0; i < 60; i++) {
      s.act(foe, { ax: s.player.x, ay: s.player.y + 1, fire: true });
      ev.push(...s.step({}));
    }
    expect(ev.some((e) => e.type === "whiz")).toBe(true);
  });
});

describe("guns found on the way", () => {
  const W2 = { ...W, shotgun: { damage: 10, pellets: 6, rate: 1, spread: [5, 5], range: 12, speed: 60, mag: 6, ammo: 18, reload: 2 } };
  it("walking over a case adds the gun, takes it in hand, and fills it if it is had already", () => {
    const s = new Shooter(game({ map: { cover: [] }, weapons: W2, pickups: [{ at: [-9, 0], weapon: "shotgun" }, { at: [-4, 0], weapon: "shotgun" }] }), 1);
    const ev = run(s, { mx: 1 }, 0.5);
    expect(ev.find((e) => e.type === "arm")).toMatchObject({ weapon: "shotgun", slot: 2 });
    expect(s.weaponOf(s.player)).toBe(W2.shotgun);
    s.player.guns[1].spare = 0;
    run(s, { mx: 1 }, 1.2); // on to the second case
    expect(s.player.guns).toHaveLength(2);
    expect(s.player.guns[1].spare).toBe(18);
  });
});

describe("what a pickup gives, said plainly", () => {
  it("a supply crate tells how many grenades and rounds it gave", () => {
    const W2 = { rifle: { ...W.rifle, ammo: 60, mag: 30, name: "Rifle" } };
    const s = new Shooter(game({ weapons: W2, supplies: [[-9, 0]] }), 1);
    const p = s.player;
    p.grenades = 0;
    p.guns[0].spare = 10;
    const e = run(s, { mx: 1 }, 0.5).find((x) => x.type === "supply");
    expect(e.got).toEqual(["+2 grenades", "Rifle +50 rounds"]);
  });
  it("a magazine off a fallen foe says which gun and how many", () => {
    const W2 = { rifle: { ...W.rifle, ammo: 60, mag: 30, name: "Rifle" } };
    const s = new Shooter(game({ weapons: W2 }), 1);
    s.player.guns[0].spare = 0;
    s.drops.push({ x: -9.5, y: 0, rounds: 30, taken: false });
    const e = run(s, { mx: 1 }, 0.3).find((x) => x.type === "ammo");
    expect(e.got).toEqual(["Rifle +30 rounds"]);
  });
});

describe("a foe who lost sight of you", () => {
  it("looks about where you were instead of staring at you through the wall", () => {
    const g = game({ map: { cover: [[0, -4, 0, 4, "high"]] }, fights: [{ name: "f", zone: [-20, -10, 20, 10], groups: [{ unit: "foe", at: [4, 0] }] }] });
    const s = new Shooter(g, 1);
    const foe = s.units.find((u) => u.side === "them");
    foe.alert = true;
    foe.brain.last = { o: s.player, x: -2, y: 3, at: 0 };
    const seen = [];
    for (let i = 0; i < 6 / STEP; i++) {
      s.step({});
      seen.push(foe.aimYaw);
    }
    expect(foe.brain.target).toBe(null);
    expect(Math.max(...seen.slice(-180)) - Math.min(...seen.slice(-180))).toBeGreaterThan(0.5); // the gaze sweeps
  });
});

describe("a foe who lost you long ago", () => {
  it("comes looking for you while its fight goes on, instead of standing where it lost you", () => {
    // a house between us; it last saw us half a minute ago and has stood still since
    const g = game({
      map: { cover: [[0, -5, 0, 5, "high"], [0, -5, 8, -5, "high"], [0, 5, 8, 5, "high"]] },
      fights: [{ name: "f", zone: [-20, -10, 20, 10], groups: [{ unit: "foe", at: [4, 0], face: 0 }] }],
      player: { unit: "p", at: [-12, 0] },
    });
    const s = new Shooter(g, 1);
    const foe = s.units.find((u) => u.side === "them");
    Object.assign(foe, { alert: true, aware: 1 });
    run(s, {}, 1);
    foe.brain.last = { o: s.player, x: 2, y: 0, at: s.time - 30 };
    foe.fight.intel = foe.brain.last;
    const start = Math.hypot(foe.x - s.player.x, foe.y - s.player.y);
    let saw = false;
    for (let i = 0; i < 40 / STEP && !saw; i++) {
      s.step({});
      saw = !blockedAt(s.solids, s.player.x, s.player.y, 1.4, foe.x, foe.y, 1.4);
    }
    expect(saw || Math.hypot(foe.x - s.player.x, foe.y - s.player.y) < start - 6).toBe(true);
  });
});

describe("a live grenade on the way", () => {
  it("a foe hunting you, whose way passes where a grenade will burst, waits out the fuse instead of walking into it", () => {
    // a wall between us; it lost us long ago and comes looking, straight down y = 0
    const g = game({
      map: { cover: [[-8, -6, -8, 6, "high"]] },
      fights: [{ name: "f", zone: [-20, -10, 20, 10], groups: [{ unit: "foe", at: [12, 0], face: Math.PI }] }],
      player: { unit: "p", at: [-12, 0] },
    });
    const s = new Shooter(g, 1);
    const foe = s.units.find((u) => u.side === "them");
    Object.assign(foe, { alert: true, aware: 1, grenades: 0 });
    run(s, {}, 0.5);
    foe.brain.last = { o: s.player, x: -12, y: 0, at: s.time - 30 };
    foe.fight.intel = foe.brain.last;
    run(s, {}, 0.5); // it sets off
    s.grenades.push({ x: 4, y: 0, z: 0.1, vx: 0, vy: 0, vz: 0, fuse: 2, by: foe, lands: [4, 0, 0.1] });
    let closest = Infinity;
    for (let i = 0; i < 1.9 / STEP; i++) {
      s.step({});
      closest = Math.min(closest, Math.hypot(foe.x - 4, foe.y));
    }
    expect(closest).toBeGreaterThan(5.5);
  });
});

describe("a tank and a live grenade on its way", () => {
  const drive = (side) => {
    const g = game({
      units: { p: { hp: 1e6, speed: 4, weapon: "rifle", grenades: 2 }, foe: { hp: 4000, speed: 3, weapon: "rifle", vehicle: "tank", radius: 1.6 } },
      map: { cover: [] },
      fights: [{ name: "f", zone: [-20, -10, 20, 10], groups: [{ unit: "foe", at: [18, 0], face: Math.PI }] }],
      player: { unit: "p", at: [-12, 0] },
    });
    const s = new Shooter(g, 1);
    const tank = s.units.find((u) => u.side === "them");
    Object.assign(tank, { alert: true, aware: 1 });
    s.grenades.push({ x: 8, y: 0, z: 0.1, vx: 0, vy: 0, vz: 0, fuse: 7, by: side === "them" ? tank : s.player, side, lands: [8, 0, 0.1] });
    let closest = Infinity;
    for (let i = 0; i < 6.9 / STEP; i++) {
      s.step({});
      closest = Math.min(closest, Math.hypot(tank.x - 8, tank.y));
    }
    return closest;
  };
  it("waits short of one its own side threw", () => expect(drive("them")).toBeGreaterThan(5.5));
  it("does not see one of yours coming: it drives on", () => expect(drive("us")).toBeLessThan(5));
});

describe("the computer player creeping up", () => {
  it("keeps going for the foe it set out for when it loses sight of it a moment, not off to another and back", () => {
    const g = game({
      map: { cover: [[-14, 3, -6, 3, "high"]] },
      fights: [{ name: "f", zone: [-20, -10, 20, 10], groups: [{ unit: "foe", at: [9, 0], face: 0 }, { unit: "foe", at: [-10, 6], face: Math.PI / 2 }] }],
    });
    const s = new Shooter(g, 1);
    const [far] = s.units.filter((u) => u.side === "them");
    s.step(playerBot(s));
    expect(s.player.brain.move?.goal).toEqual([far.x, far.y]); // seen, unaware, far: creep up on it
    s.solids.walls.push({ id: 99, ax: -2, ay: -1, bx: -2, by: 1, kind: "high", top: 2.8, low: false }); // a doorway's edge hides it
    s.player.brain.next = 0;
    s.step(playerBot(s));
    expect(s.player.brain.move?.goal).toEqual([far.x, far.y]);
  });
});

describe("the computer player out of rounds", () => {
  it("goes for the magazines the dead left, or a supply crate, though a foe it cannot kill is in sight", () => {
    const g = game({
      weapons: { rifle: { ...W.rifle, ammo: 20 } },
      supplies: [[-10, 7]],
      fights: [{ name: "f", zone: [-20, -10, 20, 10], groups: [{ unit: "foe", at: [8, 0], face: Math.PI }] }],
    });
    const s = new Shooter(g, 1);
    const foe = s.units.find((u) => u.side === "them");
    Object.assign(foe, { alert: true, aware: 1, hp: 1e6 });
    Object.assign(s.player.guns[0], { mag: 0, spare: 0 });
    s.drops.push({ x: -4, y: -6, rounds: 10, taken: false });
    run(s, () => playerBot(s), 20);
    expect(s.drops[0].taken || s.supplies[0].taken).toBe(true);
    expect(s.player.guns[0].mag + s.player.guns[0].spare).toBeGreaterThan(0);
  });
});

describe("a foe hunting you", () => {
  it("plans its way at most every few seconds, though you keep moving (paths are dear on a big map)", () => {
    const g = game({
      map: { cover: [[0, -5, 0, 5, "high"], [0, -5, 8, -5, "high"], [0, 5, 8, 5, "high"]] },
      fights: [{ name: "f", zone: [-20, -10, 20, 10], groups: [{ unit: "foe", at: [4, 0], face: 0 }] }],
      player: { unit: "p", at: [-12, 0] },
    });
    const s = new Shooter(g, 1);
    const foe = s.units.find((u) => u.side === "them");
    Object.assign(foe, { alert: true, aware: 1 });
    foe.brain.last = { o: s.player, x: 2, y: 0, at: -30 };
    let paths = 0;
    const path = s.nav.path.bind(s.nav);
    s.nav.path = (...a) => (paths++, path(...a));
    // the player runs up and down out of its sight, 10 m each way
    run(s, () => ({ move: [0, Math.sin(s.time * 1.5) > 0 ? 1 : -1] }), 12);
    expect(paths).toBeLessThanOrEqual(6);
  });
});

describe("the muzzle of a gun model", () => {
  it("is the middle of the barrel's far end, not the middle of the gun", async () => {
    const THREE = await import("three");
    const { tipOf } = await import("../shooter/troops.js");
    const gun = new THREE.Group();
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.6, 0.2).translate(0, 0.3, -0.05)); // stock and magazine hang low
    const barrel = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.4, 0.02).translate(0, 0.8, 0.04)); // the barrel runs on top
    gun.add(body, barrel);
    gun.position.set(5, 5, 5); // where the gun stands does not matter: the muzzle is in its own frame
    const tip = tipOf(gun);
    expect(tip.y).toBeCloseTo(1, 3);
    expect(tip.z).toBeCloseTo(0.04, 3);
    expect(tipOf(gun)).toBe(tip); // worked out once
  });
});

describe("a group spread out", () => {
  it("never puts a soldier on the far side of a wall from where the group stands", () => {
    // a long high wall 1 m north of the group: spread 2.5 m, some would land behind it
    const g = game({ map: { cover: [[-15, 6, 15, 6, "high"]] } });
    for (let seed = 1; seed <= 20; seed++) {
      const s = new Shooter(g, seed);
      const out = s.spawnGroup({ unit: "foe", count: 6, spread: 2.5 }, null, [5, 5]);
      for (const u of out) expect(u.y).toBeLessThan(6);
    }
  });
});

describe("cover spots", () => {
  it("leaves out the inside of a closed box: no one can get there", () => {
    const box = [[2, 2, 8, 2, "high"], [8, 2, 8, 8, "high"], [8, 8, 2, 8, "high"], [2, 8, 2, 2, "high"]];
    const s = new Shooter(game({ map: { size: [-20, -10, 20, 10], cover: box } }), 1);
    expect(s.spots.some((p) => p.x > 2.3 && p.x < 7.7 && p.y > 2.3 && p.y < 7.7)).toBe(false);
    expect(s.spots.some((p) => p.y < 2)).toBe(true); // the outside faces still count
  });
});
