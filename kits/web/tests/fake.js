// A character with a simple overhead-to-forward chop, so the rules can be tested without baked art.
export function fakeChar(name = "dummy") {
  const fps = 30;
  const n = 24;
  const base = [];
  const tip = [];
  for (let i = 0; i < n; i++) {
    const a = Math.PI / 2 - Math.max(0, Math.min(1, (i - 9) / 5)) * (Math.PI / 2);
    base.push([0.3, 0, 1.2]);
    tip.push([0.3 + 1.4 * Math.cos(a), 0, 1.2 + 1.4 * Math.sin(a)]);
  }
  const swing = { duration: 0.8, window: [0.3, 0.5], fps, base, tip, reach: 1.7, root: base.map(() => [0, 0]) };
  const plain = (duration, loop) => ({ duration, loop });
  return {
    name, height: 1.8,
    clips: {
      idle: plain(1, true), run: plain(0.7, true), jump: plain(0.8), dodge: plain(0.6), hurt: plain(0.4), death: plain(1),
      attack1: swing, attack2: swing, attack3: swing, heavy: swing,
    },
  };
}

export function fakeGame(level, over = {}) {
  return {
    kind: level.ground ? "2d" : "3d", title: "t", player: "hero", level,
    fighters: {
      hero: { char: "dummy", hp: 100, speed: 5, attacks: ["attack1", "attack2", "attack3"].map((clip) => ({ clip, damage: 20 })), heavy: { clip: "heavy", damage: 45, knock: 7 }, ...over.hero },
      grunt: { char: "dummy", hp: 60, speed: 2.5, attacks: [{ clip: "attack1", damage: 10 }], ...over.grunt },
    },
  };
}
