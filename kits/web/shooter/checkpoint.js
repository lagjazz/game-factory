// Long maps are kept room by room: when a room is cleared, what has been done and what one carries is noted; whoever falls
// later goes on from there, not from the first gate. Works maps only. Do not edit: change game.json instead.
import { done } from "./gates.js";
import { pushOut } from "./map.js";

const flags = (list, key) => list.map((x, i) => (x[key] ? i : -1)).filter((i) => i >= 0);

/** What has been done so far, as plain data; null on a map without rooms, or with someone still fighting here. */
export function checkpointOf(sim) {
  const p = sim.player;
  if (!sim.works || !p.alive) return null;
  const me = p.on ?? p; // climbed into a machine: his own guns
  return {
    at: [p.x, p.y], have: [...sim.works.have], clear: sim.fights.filter((f) => f.state === "clear" && f.room).map((f) => f.room), name: sim.fights.filter((f) => f.state === "clear").at(-1)?.name ?? null,
    guns: me.guns.map((g) => ({ name: g.name, mag: g.mag, spare: g.spare })), gun: me.gun, grenades: p.grenades, gadget: p.gadget ?? null, strikes: p.strikes ?? 0,
    switches: flags(sim.works.switches, "on"), keys: flags(sim.works.keys, "taken"), items: flags(sim.items, "taken"), arms: flags(sim.arms, "taken"),
  };
}

/** A fresh game brought to where the checkpoint was: rooms cleared, gates open, his guns in hand and not empty. */
export function resume(sim, c) {
  const p = sim.player;
  for (const f of sim.fights) if (c.clear.includes(f.room)) {
    f.state = "clear";
    f.later.forEach((l) => (l.done = true));
  }
  sim.units = sim.units.filter((u) => u.side === "us" || !c.clear.includes(u.fight?.room));
  c.switches.forEach((i) => (sim.works.switches[i].on = true));
  c.keys.forEach((i) => (sim.works.keys[i].taken = true));
  c.items.forEach((i) => sim.items[i] && (sim.items[i].taken = true));
  c.arms.forEach((i) => sim.arms[i] && (sim.arms[i].taken = true));
  c.have.forEach((what) => done(sim, what));
  sim.events = [];
  [p.x, p.y] = pushOut(sim.solids, ...c.at, p.r);
  p.guns = c.guns.map(({ name, mag, spare }) => {
    const w = sim.game.weapons[name];
    return { name, w, mag: Math.max(mag, w.mag ?? 0), spare: Math.max(spare ?? Infinity, (w.ammo ?? Infinity) / 2) }; // (Infinity does not survive JSON)
  });
  Object.assign(p, { gun: Math.min(c.gun, p.guns.length - 1), grenades: Math.max(c.grenades, 2), gadget: c.gadget, gadgetWait: 0, strikes: c.strikes });
  sim.units.filter((u) => u.side === "us" && u !== p).forEach((u, i) => ([u.x, u.y] = pushOut(sim.solids, p.x + (i ? 1.3 : -1.3), p.y - 0.8, u.r)));
  return sim;
}
