// The scenes between the fighting (kits/web/shooter/film.js plays them): where each map begins, the boss coming out, how it ends.
// Metres: [x east, y north, z up]. A line of text at most, nobody speaks, nothing is seen from close by.
import { UNITS } from "./machines.mjs";

const shot = (seconds, eye, at, more = {}) => ({ for: seconds, eye, at, ...more });
const lander = (path, more = {}) => ({ mech: "lander", scale: 1.15, clip: "idle", path, hover: true, ...more });
const wasps = (n, path, gap = 0.5) => Array.from({ length: n }, (_, i) => ({ mech: "drone", scale: 1.2, hover: true, path: path.map(([t, x, y, z]) => [t + i * gap, x + ((i * 7) % 5) - 2, y + ((i * 3) % 4) - 1.5, z + (i % 3) * 0.7]) }));

const START = {
  10: {
    shots: [shot(4.2, [[-58, -52, 34], [-20, -46, 24]], [[-10, 0, 0], [6, 2, 0]], { say: "The pipeline runs down into the gorge." }),
      shot(3.6, [[30, 30, 13], [22, 24, 11]], [[-6, 28, 1], [-14, 29, 1.5]], { say: "So did everything they had left." }),
      shot(3.6, [[-42, -44, 19], [-48, -42, 21]], [[-51, -31, 2], [-52, -31, 0]])],
    actors: [lander([[0, -120, -60, 26], [4.2, -60, -24, 16], [8.6, -52, -29, 5], [11.4, -30, -70, 34]]), { mech: "strider", tint: UNITS.boss_strider.tint, clip: "walk", rest: "idle", rate: 0.8, path: [[3.4, 8, 30, 0], [8.4, -14, 30, 0]], from: 3.4, until: 8.0 }],
  },
  11: {
    shots: [shot(4.4, [[-30, -16, 15], [-6, -13, 11]], [[-26, 0, 0], [0, 2, 0]], { say: "Under the gorge the water still runs." }),
      shot(3.4, [[2, -28, 9], [2, -20, 9]], [[0, -14, 0], [0, -4, 0]], { say: "Something keeps the pumps alive." }),
      shot(3.0, [[-40, -16, 12], [-46, -13, 15]], [[-49, 0, 1], [-51, 0, 0]])],
    actors: [{ mech: "burrower", clip: "walk", path: [[4.4, 0, -29, -0.4], [7.8, 0, -12, -0.4]], from: 4.4, until: 7.9 }],
  },
  12: {
    shots: [shot(4.6, [[-66, -40, 30], [-14, -30, 22]], [[-40, 4, 0], [14, 6, 0]], { say: "It was never a depot. It is a factory." }),
      shot(3.8, [[-24, -22, 6], [-24, 2, 6.5]], [[-32, -10, 0.6], [-32, 14, 0.6]], { say: "The lines are running. Nobody is at them." }),
      shot(3.0, [[-46, -52, 12], [-50, -48, 15]], [[-56, -34, 1], [-57, -34, 0]])],
    actors: Array.from({ length: 9 }, (_, i) => ({ mech: "smelter", clip: "idle", rate: 0, yaw: 90, path: [[0, -32.5, -34 + i * 6, 0.1], [12, -32.5, -16 + i * 6, 0.1]], from: 4.4, until: 8.6 })),
  },
  13: {
    shots: [shot(4.4, [[-20, 16, 11], [18, 17, 10]], [[-8, 31, 0], [10, 31, 1]], { say: "Row upon row of them, asleep in the ice." }),
      shot(3.4, [[2, 22, 7], [0, 24, 8]], [[-9, 31, 1.5], [-9, 31, 1.5]], { say: "One of them is not asleep." }),
      shot(3.0, [[8, -58, 12], [6, -55, 15]], [[0, -40, 1], [0, -41, 0]])],
    actors: wasps(4, [[0, 24, 30, 2.6], [8, -22, 32, 2.6]], 0.7),
    cues: [{ t: 6.2, do: "spark", at: [-9, 31, 2.2] }, { t: 6.5, do: "spark", at: [-10, 30, 2] }, { t: 6.6, do: "sound", name: "arc", at: [-9, 31] }],
  },
  14: {
    shots: [shot(4.4, [[60, -56, 48], [22, -40, 34]], [[0, 0, 0], [-6, 4, 0]], { say: "Sixty thousand mirrors, all of them listening." }),
      shot(4.2, [[4, -8, 9], [-1, -9, 6]], [[-9, 8, 9], [-9, 8, 2.4]], { say: "And one that answers." }),
      shot(3.0, [[-38, -56, 12], [-43, -53, 15]], [[-46, -38, 1], [-48, -39, 0]])],
    actors: [{ mech: "warden", clip: "fly", rest: "idle", yaw: -90, path: [[4.2, -9, 8, 24], [7.4, -9, 8, 0.1]], from: 4.2, until: 8.7 }],
    cues: [{ t: 7.3, do: "boom", at: [-9, 8, 0.2], r: 1.4 }],
  },
  15: {
    shots: [shot(4.2, [[-86, -6, 9], [10, -5, 8]], [[-60, 6, 1], [40, 6, 1]], { say: "A railway with no station on any map." }),
      shot(3.8, [[34, -16, 10], [40, -14, 9]], [[56, 4, 5], [62, 6, 5]], { say: "Something nests at the end of the line." }),
      shot(3.0, [[-62, 2, 11], [-66, 4, 14]], [[-71, 19, 1], [-72, 19, 0]])],
    actors: [{ mech: "drone", scale: 3.4, tint: UNITS.boss_hive.tint, hover: true, path: [[4, 70, 14, 7], [8, 60, 4, 5.5]], from: 4, until: 8.1 }, ...wasps(6, [[4, 62, 6, 5], [9, 38, 16, 3]], 0.3).map((a) => ({ ...a, from: 4.2, until: 8.1 }))],
  },
  16: {
    shots: [shot(4.6, [[-44, -30, 16], [10, -20, 14]], [[-20, -20, 0], [24, 0, 0]], { say: "Nothing green has grown above for years." }),
      shot(3.8, [[-8, 12, 7], [-4, 13, 7]], [[10, 29, 1], [14, 29, 1.4]], { say: "The garden has a keeper." }),
      shot(3.0, [[-36, -56, 11], [-40, -54, 14]], [[-45, -41, 1], [-46, -42, 0]])],
    actors: [{ mech: "burrower", scale: 1.4, tint: UNITS.boss_matron.tint, clip: "walk", rest: "idle", rate: 0.7, path: [[4.6, 24, 30, 0], [8.4, 11, 28, 0]], from: 4.6, until: 8.5 }],
  },
  17: {
    shots: [shot(5.0, [[52, -52, 44], [-46, -48, 36]], [[0, 0, 0], [0, 0, 0]], { say: "Three rings, and no one ever switched it off." }),
      shot(3.4, [[-14, -22, 9], [12, -22, 9]], [[0, 0, 0.5], [0, 2, 0.5]], { say: "Two of them stand guard at the heart." }),
      shot(3.0, [[10, -56, 12], [6, -54, 15]], [[1, -40, 1], [0, -41, 0]])],
    actors: [{ mech: "tracks", tint: UNITS.boss_twin_a.tint, path: [[5, -10, 6, 0], [9, 8, 8, 0]], from: 5, until: 8.5 }, { mech: "tracks", tint: UNITS.boss_twin_b.tint, path: [[5, 10, -4, 0], [9, -8, -6, 0]], from: 5, until: 8.5 }],
  },
  18: {
    shots: [shot(4.6, [[-90, -78, 30], [-40, -60, 26]], [[-10, -6, 0], [4, 0, 0]], { say: "It has come up out of the ground. It is walking.", shake: 0.12 }),
      shot(3.8, [[2, 12, 9], [6, 11, 8]], [[22, 28, 2.5], [22, 28, 2.8]], { say: "We are on its back.", shake: 0.05 }),
      shot(3.0, [[-46, -52, 12], [-52, -50, 15]], [[-58, -34, 1], [-59, -35, 0]])],
    actors: [lander([[0, -120, -80, 30], [4.6, -70, -44, 14], [9.4, -60, -36, 5], [11.6, -110, -50, 26]])],
  },
  19: {
    shots: [shot(4.8, [[0, -120, -4], [0, -86, 26]], [[0, -20, 2], [0, 0, 0]], { say: "The elevator goes all the way up." }),
      shot(4.0, [[14, -18, 9], [-10, -18, 8]], [[0, 4, 2], [0, 4, 2]], { say: "So does the thing that built it." }),
      shot(3.0, [[10, -76, 12], [7, -73, 15]], [[0, -59, 1], [0, -60, 0]])],
    actors: [lander([[7, 30, -100, 20], [9.6, 4, -66, 5], [12, 40, -110, 30]], { from: 7 })],
  },
};

const END = {
  10: { shots: [shot(3.4, [[-30, 14, 10], [-36, 16, 9]], [[-48, 30, 1], [-52, 31, -1]], { say: "Behind the pipehead, a stair. It goes down a long way." })] },
  11: { shots: [shot(3.6, [[40, -14, 9], [43, -12, 8]], [[50, 0, 1], [54, 0, 1]], { say: "Warm air comes up the next passage. Warm, and smelling of iron." })] },
  12: { shots: [shot(3.6, [[44, 18, 11], [48, 22, 9]], [[56, 32, 1], [58, 34, 0]], { say: "Below the furnace it is cold. Something down there must not wake." })] },
  13: { shots: [shot(3.6, [[-10, 26, 11], [-5, 30, 9]], [[0, 41, 1], [0, 44, 1]], { say: "The sleepers all face the same way. Down." })] },
  14: { shots: [shot(3.6, [[38, -28, 10], [42, -25, 8]], [[47, -14, 1], [48, -13, 1]], { say: "Every mirror goes dark at once. Then, far off, a train." })] },
  15: { shots: [shot(3.6, [[60, -34, 11], [64, -31, 9]], [[72, -19, 1], [74, -20, 0]], { say: "At the end of the line, a green light." })] },
  16: { shots: [shot(3.6, [[34, 26, 10], [38, 30, 9]], [[46, 41, 1], [47, 43, 0]], { say: "The roots all lead to one place, and it is hot." })] },
  17: { shots: [shot(4.2, [[-16, -18, 12], [-26, -34, 34]], [[0, 0, 1], [0, 0, 0]], { say: "The floor moves. All of it. Upwards.", shake: 0.25 })], cues: [{ t: 0.6, do: "boom", at: [-8, 0, 0.5], r: 3 }, { t: 1.5, do: "boom", at: [8, 0, 0.5], r: 3 }] },
  18: { shots: [shot(4.4, [[44, 44, 10], [40, 42, 13]], [[55, 14, 3], [55, 8, 34]], { say: "From its shoulders a cable climbs into the clouds." })] },
  19: {
    shots: [shot(4.2, [[-14, -16, 9], [12, -16, 9]], [[0, 4, 1.5], [0, 4, 1.5]], { shake: 0.2 }), shot(5.0, [[26, -40, 20], [60, -84, 46]], [[0, 0, 0], [0, 4, 0]], { say: "One by one, all the way down, the lights go out." }), shot(5.0, [[-24, -92, 20], [-30, -98, 16]], [[0, -58, 4], [26, -90, 24]], { say: "Nobody above ever learned what was under the depot." }), shot(4.0, [[-44, -104, 14], [-50, -110, 12]], [[0, 0, 30], [0, 10, 44]], { title: "Ashfall" })],
    actors: [lander([[8.5, 0, -56, 1.5], [10.5, 2, -58, 7], [14.5, 26, -92, 24], [18, 60, -60, 60]], { from: 8.5 })],
    cues: [...Array.from({ length: 9 }, (_, i) => ({ t: 0.3 + i * 0.42, do: "boom", at: [Math.cos(i * 2.4) * (1 + i * 0.35), 4 + Math.sin(i * 2.4) * (1 + i * 0.35), 0.8 + (i % 3)], r: 1.8 + (i % 3) })), ...Array.from({ length: 6 }, (_, i) => ({ t: 4.8 + i * 0.7, do: "boom", at: [((i * 13) % 34) - 17, ((i * 17) % 26) - 8, 0.5], r: 3 }))],
  },
};

/** The boss comes out: seen across his own hall, his name, and back to the fight. */
function reveal(plan) {
  for (const [id, r] of Object.entries(plan.rooms)) {
    const name = Object.keys(r.fight ?? {}).find((k) => k.startsWith("boss"));
    if (!name) continue;
    const u = UNITS[name];
    const [x, y] = r.bossAt;
    const [x0, y0, x1, y1] = r.at;
    const h = (u.fly ?? 0) + u.height * 0.5;
    const in_ = ([a, b]) => [Math.max(x0 + 1.5, Math.min(x1 - 1.5, a)), Math.max(y0 + 1.5, Math.min(y1 - 1.5, b))];
    const far = 8 + u.height * 1.3;
    const [a, b] = [in_([x - far * 0.8, y - far]), in_([x + far * 0.5, y - far])];
    const title = name === "boss_twin_a" ? "Castor and Pollux" : u.name;
    return { when: `boss:${id}`, shots: [shot(1.5, [[...a, 9], [...a, 7.5]], [[x, y, h], [x, y, h]], { shake: 0.06 }), shot(2.6, [[...a, 7.2], [...b, 6]], [[x, y, h], [x, y, h * 1.05]], { title, shake: 0.03 })], cues: [{ t: 0.2, do: "sound", name: "charge", at: [x, y] }, { t: 1.4, do: "spark", at: [x, y, h] }, { t: 1.6, do: "sound", name: "boom_far", at: [x, y] }] };
  }
  return null;
}

export const scenesOf = (plan) => [START[plan.n] && { when: "start", ...START[plan.n] }, reveal(plan), END[plan.n] && { when: "win", ...END[plan.n] }].filter(Boolean);
