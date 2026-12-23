// What kinds.js and gear.js put on the field, drawn: riot shields, drones, robot dogs, red drums, the gear with a sign
// over it, a sniper's beam, a medic's thread, the smoke that marks an air strike. Everything is instanced and there
// from the first frame, so nothing is built in the middle of a fight. Do not edit: change game.json instead.
import * as THREE from "three";

const MOST = { shield: 6, drone: 10, dog: 10, drum: 40, item: 24 };
const NONE = new THREE.Matrix4().makeScale(0, 0, 0);
const TINT = { medkit: 0xe8493c, vest: 0x5aa0e6, stim: 0xf2c33a, radio: 0x57d68a, dome: 0x52c8ff, emp: 0xa98bff, sentry: 0x9be86a, blink: 0xff7ad0 };
const PATH = { // the sign on each box, 0..64
  medkit: "M26 12h12v14h14v12H38v14H26V38H12V26h14z",
  vest: "M20 10l6 5h12l6-5 8 8-6 8v28H18V26l-6-8z",
  stim: "M36 8L16 36h13l-3 20 22-30H34z",
  radio: "M22 26h22v30H22zM38 26V8h4v18zM27 32h12v7H27z",
  dome: "M10 46a22 22 0 0 1 44 0zM8 49h48v5H8z",
  emp: "M32 8a24 24 0 1 0 .1 0zM32 14a18 18 0 1 1-.1 0zM35 20L23 35h8l-2 10 12-15h-8z",
  sentry: "M18 22h22v12H18zM40 25h14v5H40zM28 34h6v10h-6zM18 54l10-12h8l10 12h-7l-7-8-7 8z",
  blink: "M14 20l14 12-14 12zM34 20l14 12-14 12z",
};

function sign(kind) {
  const c = Object.assign(document.createElement("canvas"), { width: 128, height: 128 });
  const p = c.getContext("2d");
  p.scale(2, 2);
  p.fillStyle = "rgba(8,10,12,.72)";
  p.beginPath();
  p.arc(32, 32, 30, 0, 7);
  p.fill();
  p.lineWidth = 3;
  p.strokeStyle = p.fillStyle = `#${new THREE.Color(TINT[kind]).getHexString()}`;
  p.stroke();
  p.fill(new Path2D(PATH[kind]));
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Merged boxes and cylinders: [geometry, colour] pairs into one coloured geometry. */
function built(parts) {
  const pos = [], nor = [], col = [];
  const c = new THREE.Color();
  for (const [g0, hex] of parts) {
    const g = g0.index ? g0.toNonIndexed() : g0;
    pos.push(...g.attributes.position.array);
    nor.push(...g.attributes.normal.array);
    c.set(hex);
    for (let i = 0; i < g.attributes.position.count; i++) col.push(c.r, c.g, c.b);
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  out.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  return out;
}
const box = (w, h, d, x = 0, y = 0, z = 0) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);
const tube = (r, h, x = 0, y = 0, z = 0, n = 14, r2 = r) => new THREE.CylinderGeometry(r, r2, h, n).translate(x, y, z);

export function makeGearView(scene, { lift, fx, models }) {
  const paint = (rough = 0.6, metal = 0.35) => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: rough, metalness: metal });
  const many = (geo, mat, n, shadow = true) => {
    const m = new THREE.InstancedMesh(geo, mat, n);
    m.castShadow = shadow;
    m.receiveShadow = true;
    m.frustumCulled = false;
    for (let i = 0; i < n; i++) m.setMatrixAt(i, NONE);
    scene.add(m);
    return m;
  };
  // a shield: curved plate, a window, a stripe. +x is ahead
  const plate = new THREE.CylinderGeometry(0.75, 0.75, 1.42, 12, 1, true, Math.PI / 2 - 0.62, 1.24).translate(-0.45, 0.82, 0);
  const shields = many(built([[plate, 0x23272b], [box(0.035, 0.2, 0.46, 0.31, 1.28, 0), 0x6f8b96], [box(0.03, 0.09, 0.7, 0.3, 0.95, 0), 0xb9a13c], [box(0.05, 1.36, 0.05, 0.12, 0.82, 0.44), 0x111315], [box(0.05, 1.36, 0.05, 0.12, 0.82, -0.44), 0x111315]]), Object.assign(paint(0.5, 0.5), { side: THREE.DoubleSide }), MOST.shield);
  const arm = (x, z) => [box(0.62, 0.05, 0.07).rotateY(Math.atan2(-z, x)).translate(x * 0.5, 0, z * 0.5), 0x2b2f33];
  const drones = many(built([[box(0.55, 0.16, 0.34), 0x3a3f45], [box(0.22, 0.1, 0.2, 0.26, -0.1, 0), 0x15171a], [tube(0.03, 0.4, 0.42, -0.13, 0).rotateZ(0), 0x0e0f11],
    ...[[0.5, 0.5], [0.5, -0.5], [-0.5, 0.5], [-0.5, -0.5]].flatMap(([x, z]) => [arm(x, z), [tube(0.06, 0.12, x, 0.05, z), 0x15171a]])]), paint(), MOST.drone);
  const blades = many(new THREE.CircleGeometry(0.3, 20).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x9fb0ba, transparent: true, opacity: 0.22, depthWrite: false, side: THREE.DoubleSide }), MOST.drone * 4, false);
  const eyes = many(new THREE.SphereGeometry(0.06, 8, 6), new THREE.MeshBasicMaterial({ color: new THREE.Color(6, 0.4, 0.2), toneMapped: false }), MOST.drone + MOST.dog, false);
  // the drums: red, banded, a yellow sign
  const drums = many(built([[tube(0.3, 0.9, 0, 0.45, 0, 20), 0xa3231a], [tube(0.315, 0.05, 0, 0.3, 0, 20), 0x7d1a14], [tube(0.315, 0.05, 0, 0.62, 0, 20), 0x7d1a14], [tube(0.27, 0.02, 0, 0.905, 0, 20), 0x5e130f], [tube(0.312, 0.16, 0, 0.46, 0, 20), 0xd8a21c]]), paint(0.55, 0.3), MOST.drum);
  // robot dogs: the library's model, each a copy; made at the start and hidden
  const dogs = models?.has("dog") ? Array.from({ length: MOST.dog }, () => {
    const g = models.copy("dog", 0.95);
    g.visible = false;
    scene.add(g);
    return g;
  }) : [];
  const dogBox = dogs.length ? null : many(built([[box(0.8, 0.28, 0.34, 0, 0.5, 0), 0x6b7178], ...[[0.3, 0.14], [0.3, -0.14], [-0.3, 0.14], [-0.3, -0.14]].map(([x, z]) => [box(0.07, 0.45, 0.07, x, 0.22, z), 0x2a2d31])]), paint(), MOST.dog);
  // gear: a box with a lid in its colour, a ring, a sign that faces the camera
  const kinds = Object.keys(TINT);
  const boxes = Object.fromEntries(kinds.map((k) => [k, many(built([[box(0.56, 0.3, 0.4, 0, 0.17, 0), k === "medkit" ? 0xd9d6cc : 0x3d443a], [box(0.58, 0.07, 0.42, 0, 0.34, 0), TINT[k]], [box(0.2, 0.05, 0.05, 0, 0.4, 0), 0x17191b]]), paint(0.65, 0.15), MOST.item)]));
  const signs = Array.from({ length: MOST.item }, () => {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true, depthWrite: false, toneMapped: false }));
    s.scale.setScalar(0.62);
    s.visible = false;
    scene.add(s);
    return s;
  });
  const maps = Object.fromEntries(kinds.map((k) => [k, sign(k)]));
  signs.forEach((s) => (s.material.map = maps.medkit)); // a picture from the start: the shader is built for one
  const rings = many(new THREE.RingGeometry(0.5, 0.6, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.8, depthWrite: false, toneMapped: false }), MOST.item, false);
  rings.setColorAt(0, new THREE.Color(1, 1, 1));

  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const UP = new THREE.Vector3(0, 1, 0);
  const at = new THREE.Vector3();
  const one = new THREE.Vector3(1, 1, 1);
  const place = (mesh, i, x, y, z, yaw = 0, size = 1) => mesh.setMatrixAt(i, m4.compose(at.set(x, y, z), q.setFromAxisAngle(UP, yaw), one.setScalar(size)));
  const finish = (mesh, n) => {
    for (let i = n; i < mesh.count; i++) mesh.setMatrixAt(i, NONE);
    mesh.instanceMatrix.needsUpdate = true;
  };
  const flares = []; // smoke where shells are coming down
  let owed = 0;

  return {
    /** Shells called down: red smoke marks the place till they land. */
    strike(e) {
      flares.push({ x: e.at[0], y: e.at[1], left: e.wait + 1.2 });
    },
    /** line(from, to, width, colour): the view's thin glowing beams. shown(u): may u be seen? */
    draw(sim, dt, shown, line, colours) {
      const t = sim.time;
      let [ns, nd, nb, ne, ng] = [0, 0, 0, 0, 0];
      owed += dt;
      const puff = owed > 0.09;
      if (puff) owed = 0;
      for (const u of sim.units) {
        if (!shown(u)) continue;
        const ground = lift(u.x, u.y);
        if (u.alive && u.burn && puff) fx.burn(u.x, u.y, u.def.fly ?? 0.3, 0.6);
        if (u.def.boss && u.hp < u.def.hp * 0.35 && puff) fx.burn(u.x, u.y, u.def.fly ?? 1.4, 0.7);
        if (u.def.shield && (u.plate ?? 1) > 0 && ns < MOST.shield) {
          const down = u.alive ? 0 : 0.8;
          place(shields, ns++, u.x + Math.cos(u.aimYaw) * (0.42 + down), ground + (u.alive ? (sim.stance(u) === "crouch" ? -0.32 : 0) : -0.62), -u.y - Math.sin(u.aimYaw) * (0.42 + down), u.aimYaw);
        }
        if (u.def.role === "drone" && !u.def.mech && nd < MOST.drone) {
          const fell = u.alive ? 0 : Math.min(1, (t - u.diedAt) * 1.8);
          const h = ground + (u.def.fly + (u.alive ? Math.sin(t * 2.2 + u.id) * 0.12 : 0)) * (1 - fell * fell) + 0.15;
          place(drones, nd++, u.x, h, -u.y, u.aimYaw + fell * 5);
          if (u.alive) {
            for (const [x, z] of [[0.5, 0.5], [0.5, -0.5], [-0.5, 0.5], [-0.5, -0.5]]) place(blades, nb++, u.x + Math.cos(u.aimYaw) * x + Math.sin(u.aimYaw) * z, h + 0.13, -u.y - Math.sin(u.aimYaw) * x + Math.cos(u.aimYaw) * z, t * 40);
            if (Math.sin(t * 6 + u.id) > -0.2) place(eyes, ne++, u.x + Math.cos(u.aimYaw) * 0.38, h - 0.08, -u.y - Math.sin(u.aimYaw) * 0.38);
          } else if (puff) fx.burn(u.x, u.y, 0.1, 0.4);
        }
        if (u.def.role === "charger" && ng < MOST.dog) {
          const trot = u.moving ? Math.abs(Math.sin(u.stride * 5)) * 0.07 : 0;
          if (dogBox) place(dogBox, ng, u.x, ground + trot, -u.y, u.yaw);
          else {
            const g = dogs[ng];
            g.visible = true;
            g.position.set(u.x, ground + trot, -u.y);
            g.rotation.set(0, u.yaw + Math.PI / 2, u.alive ? Math.sin(u.stride * 5) * 0.05 : 1.4);
          }
          ng++;
          if (u.alive && (u.fuse !== undefined ? Math.sin(t * 60) > 0 : u.alert ? Math.sin(t * 14) > 0 : Math.sin(t * 3) > 0.6)) place(eyes, ne++, u.x, ground + 0.72 + trot, -u.y, 0, u.fuse !== undefined ? 2.2 : 1.2);
        }
        if (!u.alive) continue;
        // a sniper lining up: his beam all the way, thickening as the shot comes near
        if (u.def.lock && !u.def.vehicle && u.brain.lockedAt != null) {
          const l = sim.laser(u);
          line(l.from, l.to, 0.014 + 0.03 * Math.min(1, (t - u.brain.lockedAt) / u.def.lock), colours.lock);
        }
        const o = u.def.role === "medic" && u.brain.heal && sim.units.find((x) => x.id === u.brain.heal && x.alive);
        if (o && shown(o)) line([u.x, u.y, 1.2], [o.x, o.y, sim.chest(o)], 0.03 + 0.015 * Math.sin(t * 12), colours.heal);
      }
      for (let i = ng; i < dogs.length; i++) dogs[i].visible = false;
      finish(shields, ns);
      finish(drones, nd);
      finish(blades, nb);
      finish(eyes, ne);
      if (dogBox) finish(dogBox, ng);
      let n = 0;
      for (const d of sim.drums) if (d.hp > 0 && n < MOST.drum) place(drums, n++, d.x, lift(d.x, d.y), -d.y, d.x * 3.1);
      finish(drums, n);
      const count = Object.fromEntries(kinds.map((k) => [k, 0]));
      n = 0;
      for (const it of sim.items) {
        if (it.taken || n >= MOST.item) continue;
        const g = lift(it.x, it.y);
        place(boxes[it.kind], count[it.kind]++, it.x, g, -it.y, it.x * 1.9 + it.y);
        place(rings, n, it.x, g + 0.05, -it.y, 0, 1 + 0.08 * Math.sin(t * 4));
        rings.setColorAt(n, new THREE.Color(TINT[it.kind]).multiplyScalar(1.8));
        signs[n].material.map = maps[it.kind];
        signs[n].position.set(it.x, g + 1.05 + 0.07 * Math.sin(t * 2 + it.x), -it.y);
        signs[n++].visible = true;
      }
      for (let i = n; i < signs.length; i++) signs[i].visible = false;
      for (const k of kinds) finish(boxes[k], count[k]);
      finish(rings, n);
      rings.instanceColor.needsUpdate = true;
      for (const f of flares) {
        f.left -= dt;
        if (puff) fx.parts.puffs.emit(fx.parts.now(), fx.parts.at3([f.x, f.y, 0.2]), { vel: [(Math.random() - 0.5) * 0.6, 2 + Math.random(), (Math.random() - 0.5) * 0.6], drag: 0.5, life: 2, from: 0.3, to: 1.7, tint: [0.75, 0.08, 0.05], alpha: 0.75, turn: Math.random() * 6 });
      }
      for (let i = flares.length - 1; i >= 0; i--) if (flares[i].left <= 0) flares.splice(i, 1);
    },
  };
}
