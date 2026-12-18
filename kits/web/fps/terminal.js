// Sunset-lit maritime container terminal environment for Iron Rift (kits/web/fps).
// 100% REAL Unreal Container Yard Environment Set GLB models (containers, gantry cranes,
// floodlight towers, seawall, crane rails, security fence, cargo ship hull, reach-stacker,
// military crates & drums) + Sweethome-grade sunset harbor ocean + drizzle rain.
import * as THREE from "three";
import { buildSweethomeWater } from "../td/ocean.js";

function makeConcreteTexture() {
  const S = 1024;
  const c = document.createElement("canvas");
  c.width = c.height = S;
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#545a62";
  ctx.fillRect(0, 0, S, S);
  ctx.strokeStyle = "#363b42";
  ctx.lineWidth = 4;
  for (let i = 0; i <= S; i += 256) {
    ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i, S); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, i); ctx.lineTo(S, i); ctx.stroke();
  }
  for (let i = 0; i < 16; i++) {
    const x = 64 + ((i * 173) % (S - 128));
    ctx.fillStyle = "rgba(22,25,28,0.09)";
    ctx.fillRect(x, 0, 18, S);
    ctx.fillRect(x + 34, 0, 18, S);
  }
  for (let i = 0; i < 1400; i++) {
    const x = (Math.sin(i * 19.7) * 0.5 + 0.5) * S;
    const y = (Math.cos(i * 31.3) * 0.5 + 0.5) * S;
    ctx.fillStyle = i % 2 === 0 ? "rgba(20,23,26,0.12)" : "rgba(110,116,124,0.08)";
    ctx.fillRect(x, y, 4 + (i % 5), 4 + ((i * 3) % 5));
  }
  // Faded yellow terminal safety lane markings
  ctx.fillStyle = "rgba(218, 166, 52, 0.72)";
  ctx.fillRect(0, 118, S, 10);
  ctx.fillRect(0, 896, S, 10);
  for (let x = 24; x < S; x += 96) ctx.fillRect(x, 506, 52, 8);
  ctx.fillStyle = "rgba(210, 214, 218, 0.45)";
  for (let y = 160; y < 860; y += 128) ctx.fillRect(120, y, 8, 48);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(6, 6);
  tex.anisotropy = 8;
  return tex;
}

function makeWetRoughnessTexture() {
  const S = 512;
  const c = document.createElement("canvas");
  c.width = c.height = S;
  const ctx = c.getContext("2d");
  ctx.fillStyle = "rgb(188,188,188)";
  ctx.fillRect(0, 0, S, S);
  for (let i = 0; i < 24; i++) {
    const x = (Math.sin(i * 43.1 + 1.2) * 0.5 + 0.5) * S;
    const y = (Math.cos(i * 27.9 + 0.7) * 0.5 + 0.5) * S;
    const rx = 28 + (i % 5) * 14;
    const ry = 20 + (i % 4) * 12;
    const g = ctx.createRadialGradient(x, y, rx * 0.15, x, y, rx);
    g.addColorStop(0, "rgb(52,52,52)");
    g.addColorStop(0.65, "rgb(88,88,88)");
    g.addColorStop(1, "rgba(188,188,188,0)");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.ellipse(x, y, rx, ry, (i * 0.7) % Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(5, 5);
  return tex;
}

function buildRainDrizzle(scene) {
  const N = 900;
  const pos = new Float32Array(N * 6);
  const seeds = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) {
    seeds[i * 3] = (Math.random() - 0.5) * 90;
    seeds[i * 3 + 1] = Math.random() * 26;
    seeds[i * 3 + 2] = (Math.random() - 0.5) * 90;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  const mat = new THREE.LineBasicMaterial({ color: 0xcbd8e6, transparent: true, opacity: 0.22, depthWrite: false });
  const lines = new THREE.LineSegments(geo, mat);
  lines.frustumCulled = false;
  scene.add(lines);

  return {
    update(dt, camPos) {
      const a = geo.attributes.position.array;
      for (let i = 0; i < N; i++) {
        let y = seeds[i * 3 + 1] - dt * 19.5;
        if (y < 0) y += 26;
        seeds[i * 3 + 1] = y;
        const x = camPos.x + ((((seeds[i * 3] - camPos.x) % 70) + 105) % 70) - 35;
        const z = camPos.z + ((((seeds[i * 3 + 2] - camPos.z) % 70) + 105) % 70) - 35;
        const k = i * 6;
        a[k] = x; a[k + 1] = y; a[k + 2] = z;
        a[k + 3] = x - 0.08; a[k + 4] = y - 0.65; a[k + 5] = z + 0.05;
      }
      geo.attributes.position.needsUpdate = true;
    },
  };
}

export async function buildTerminal(scene, renderer, loadModel, texturesCfg = {}) {
  scene.background = new THREE.Color(0x4a4350);
  scene.fog = new THREE.Fog(0x7c584c, 52, 185);

  // Sunset sky dome gradient
  const skyGeo = new THREE.SphereGeometry(230, 24, 16);
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      uTop: { value: new THREE.Color(0x23314c) },
      uMid: { value: new THREE.Color(0x6e4b52) },
      uLow: { value: new THREE.Color(0xd27a48) },
      uSunDir: { value: new THREE.Vector3(-0.55, 0.22, -0.80).normalize() },
    },
    vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `
      uniform vec3 uTop, uMid, uLow, uSunDir;
      varying vec3 vDir;
      void main(){
        float h = clamp(vDir.y, 0.0, 1.0);
        vec3 col = mix(uLow, uMid, smoothstep(0.0, 0.26, h));
        col = mix(col, uTop, smoothstep(0.22, 0.78, h));
        float sunAmt = max(dot(normalize(vDir), uSunDir), 0.0);
        col += vec3(1.0, 0.62, 0.30) * pow(sunAmt, 24.0) * 0.45;
        col += vec3(1.0, 0.85, 0.62) * pow(sunAmt, 280.0) * 0.9;
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const skyMesh = new THREE.Mesh(skyGeo, skyMat);
  scene.add(skyMesh);

  // Bake subtle Sunset PMREM Environment Map from sky dome so metallic containers, guns & wet concrete reflect sunset realistically!
  try {
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envScene = new THREE.Scene();
    envScene.add(new THREE.Mesh(new THREE.SphereGeometry(20, 16, 12), skyMat));
    scene.environment = pmrem.fromScene(envScene, 0.04).texture;
    pmrem.dispose();
  } catch {}

  // Balanced sunset key + harbor rim + sky hemisphere fill (crisp PBR readability, zero glare!)
  const sun = new THREE.DirectionalLight(0xffbd82, 2.85);
  sun.position.set(-42, 34, 26);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.left = -52;
  sun.shadow.camera.right = 52;
  sun.shadow.camera.top = 52;
  sun.shadow.camera.bottom = -52;
  sun.shadow.camera.near = 5;
  sun.shadow.camera.far = 170;
  sun.shadow.bias = -0.0004;
  scene.add(sun);

  const rimSun = new THREE.DirectionalLight(0xff8a4c, 1.45);
  rimSun.position.set(-46, 20, -68);
  scene.add(rimSun);

  const hemi = new THREE.HemisphereLight(0xa8c2e2, 0x625046, 1.5);
  scene.add(hemi);

  // Wet marked concrete terminal apron (86m x 82m) — REAL Unreal 2K photographic PBR maps (albedo + normal + roughness)!
  const texLoader = new THREE.TextureLoader();
  const loadTile = (url, isColor = false) => {
    const t = texLoader.load(url);
    if (isColor) t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(7, 7);
    t.anisotropy = 8;
    return t;
  };
  const cCfg = texturesCfg?.concrete;
  const floorMat = cCfg?.albedo
    ? new THREE.MeshStandardMaterial({
        map: loadTile(cCfg.albedo, true),
        normalMap: cCfg.normal ? loadTile(cCfg.normal, false) : null,
        normalScale: new THREE.Vector2(1.15, 1.15),
        roughnessMap: cCfg.roughness ? loadTile(cCfg.roughness, false) : makeWetRoughnessTexture(),
        roughness: 0.88,
        metalness: 0.10,
        envMapIntensity: 0.65,
      })
    : new THREE.MeshStandardMaterial({
        map: makeConcreteTexture(),
        roughnessMap: makeWetRoughnessTexture(),
        roughness: 0.92,
        metalness: 0.08,
        envMapIntensity: 0.55,
      });
  const floor = new THREE.Mesh(new THREE.BoxGeometry(86, 2.4, 82), floorMat);
  floor.position.set(0, -1.2, 3);
  floor.receiveShadow = true;
  scene.add(floor);

  // Sweethome-grade animated sunset harbor ocean!
  const ocean = buildSweethomeWater(scene, {
    river: null,
    slab: [-43, -44, 43, 38],
    height: (x, y) => (Math.abs(x) < 43.2 && y > -44 && y < 38 ? 0.0 : -5.5),
    waterY: -1.8,
    isCoast: true,
  });

  // Colliders list: [{ minX, maxX, minY, maxY, minZ, maxZ, tag }]
  const colliders = [];
  const addBoxCollider = (cx, cy, cz, w, h, d, tag = "cover") => {
    colliders.push({ minX: cx - w / 2, maxX: cx + w / 2, minY: cy - h / 2, maxY: cy + h / 2, minZ: cz - d / 2, maxZ: cz + d / 2, tag });
  };

  // Perimeter boundary colliders
  addBoxCollider(0, 3, -38.5, 90, 6, 1.5, "wall");
  addBoxCollider(0, 3, 44.5, 90, 6, 1.5, "wall");
  addBoxCollider(-43.5, 3, 3, 1.5, 6, 86, "wall");
  addBoxCollider(43.5, 3, 3, 1.5, 6, 86, "wall");

  // Preload all real Unreal Container Yard environment GLBs in parallel!
  const envKeys = [
    "container_6m", "container_12m", "container_12m_open",
    "gantry_crane_1", "gantry_crane_2", "port_floodlight",
    "security_fence", "seawall", "crane_rails", "cargo_ship_hull",
    "cargo_ship_1", "reach_stacker", "crate_stack", "oil_drum", "fuel_container",
    "harbor_warehouse", "harbor_silo",
  ];
  const loaded = {};
  await Promise.allSettled(envKeys.map(async (k) => { loaded[k] = await loadModel(k); }));

  // Load real Unreal weathered industrial PBR maps for cranes & corrugated containers (NO plastic red!)
  const indCfg = texturesCfg?.industrial || {};
  const indCraneN = indCfg.crane_normal ? loadTile(indCfg.crane_normal, false) : null;
  const indCraneOrm = indCfg.crane_orm ? loadTile(indCfg.crane_orm, false) : null;
  const indContN = indCfg.container_normal ? loadTile(indCfg.container_normal, false) : null;
  const indContOrm = indCfg.container_orm ? loadTile(indCfg.container_orm, false) : null;
  for (const t of [indCraneN, indCraneOrm, indContN, indContOrm]) {
    if (t) t.repeat.set(1, 1);
  }

  // Helper: place any real GLB grounded flush on y with weathered PBR & automatic Box3 collider!
  const placeGlb = (key, x, y, z, yaw, targetHeight, { collider = false, tint = null, tag = key, weathered = null } = {}) => {
    const src = loaded[key];
    if (!src) return null;
    const obj = src.clone(true);
    const bb0 = new THREE.Box3().setFromObject(obj);
    const sz0 = new THREE.Vector3();
    bb0.getSize(sz0);
    const sc = targetHeight / Math.max(sz0.y, 0.01);
    obj.scale.setScalar(sc);
    obj.rotation.y = yaw;
    obj.updateMatrixWorld(true);
    const bb1 = new THREE.Box3().setFromObject(obj);
    const ctr = new THREE.Vector3();
    bb1.getCenter(ctr);
    obj.position.set(x - ctr.x, y - bb1.min.y, z - ctr.z);

    obj.traverse((o) => {
      if (o.isMesh) {
        o.castShadow = true;
        o.receiveShadow = true;
        if (o.material && (tint !== null || weathered)) {
          o.material = o.material.clone();
          if (weathered === "crane") {
            // Weathered oxidized industrial steel (desaturated brick-rust, high roughness — zero toy plastic red!)
            o.material.color = new THREE.Color(0x744c44);
            if (indCraneN && !o.material.normalMap) o.material.normalMap = indCraneN;
            if (indCraneOrm && !o.material.roughnessMap) o.material.roughnessMap = indCraneOrm;
            o.material.roughness = 0.86;
            o.material.metalness = 0.34;
          } else if (weathered === "container") {
            o.material.color = new THREE.Color(tint ?? 0x5c3e38);
            if (indContN) o.material.normalMap = indContN;
            if (indContOrm) o.material.roughnessMap = indContOrm;
            o.material.roughness = 0.85;
            o.material.metalness = 0.26;
          } else if (tint !== null) {
            o.material.color = new THREE.Color(tint);
          }
        }
      }
    });
    scene.add(obj);

    if (collider) {
      obj.updateMatrixWorld(true);
      const bbf = new THREE.Box3().setFromObject(obj);
      const s = new THREE.Vector3();
      const c = new THREE.Vector3();
      bbf.getSize(s);
      bbf.getCenter(c);
      addBoxCollider(c.x, c.y, c.z, s.x * 0.94, s.y, s.z * 0.94, tag);
    }
    return obj;
  };

  // 1. REAL Unreal Shipping Container Stacks (weathered, desaturated maritime steel palette + real Unreal normal/ORM!)
  const tints = [0x5e3c36, 0x354b5c, 0x415044, 0x766144, 0x494f56, 0x545d66];
  // [key, x, z, yaw, tiers, tintIdx]
  const containerStacks = [
    ["container_12m", -24, -22, 0, 2, 0],
    ["container_6m",  -24, -9,  0, 1, 1],
    ["container_12m",  22, -22, 0, 2, 2],
    ["container_6m",   22, -9,  0, 1, 3],
    ["container_6m",  -14,  0,  Math.PI / 2, 1, 4],
    ["container_6m",   14,  2,  Math.PI / 2, 1, 0],
    ["container_12m", -28, 14,  0, 2, 1],
    ["container_6m",  -16, 24,  Math.PI / 2, 1, 3],
    ["container_12m",  18, 24,  Math.PI / 2, 2, 5],
    ["container_12m",  30, 12,  0, 2, 2],
    ["container_6m",    0, -24, Math.PI / 2, 1, 4],
    ["container_12m",   0,  30, Math.PI / 2, 2, 1],
    ["container_12m", -36, -4,  0, 2, 5],
    ["container_12m",  36, -2,  0, 2, 3],
    ["container_12m_open", -10, -14, Math.PI / 2, 1, 0],
  ];
  const C_H = 2.68;
  for (const [key, cx, cz, yaw, tiers, ti] of containerStacks) {
    for (let t = 0; t < tiers; t++) {
      placeGlb(key, cx, t * C_H, cz, yaw, C_H, {
        collider: t === 0 && key !== "container_12m_open",
        tint: tints[(ti + t * 2) % tints.length],
        weathered: "container",
        tag: "container",
      });
    }
  }

  // 2. REAL Unreal Port Gantry Cranes along the quay & harbor (weathered oxidized iron PBR!)
  placeGlb("gantry_crane_1", -12, 0, -33, 0, 26.0, { weathered: "crane" });
  placeGlb("gantry_crane_2",  22, 0, -33, 0, 25.0, { weathered: "crane" });
  placeGlb("gantry_crane_1", -62, -1.5, -72, 0.15, 28.0, { weathered: "crane" });
  placeGlb("gantry_crane_2",  56, -1.5, -78, -0.1, 27.0, { weathered: "crane" });

  // 3. REAL Unreal Quay Seawall & Crane Rails along the northern waterfront (Z = -37.5)
  for (let x = -36; x <= 36; x += 12) {
    placeGlb("seawall", x, -1.2, -38.0, 0, 2.2);
    placeGlb("crane_rails", x, 0.0, -34.0, 0, 0.25);
  }

  // 4. REAL Unreal Industrial Security Fence along the southern/side yard edges
  for (let x = -32; x <= 32; x += 8) {
    placeGlb("security_fence", x, 0, 42.5, 0, 2.7);
  }

  // 5. REAL Unreal Port Floodlight Towers + Warm Sodium Yard Lights (never blocking center lane!)
  for (const [lx, lz] of [[-26, -20], [26, -20], [-26, 20], [26, 20], [0, -32]]) {
    placeGlb("port_floodlight", lx, 0, lz, 0, 12.5);
    const pl = new THREE.PointLight(0xffb46e, 34, 42, 1.5);
    pl.position.set(lx, 11.4, lz);
    scene.add(pl);
  }

  // 6. REAL Central Reach-Stacker Cover Vehicle + Military Crates, Fuel Drums & Low Cover
  placeGlb("reach_stacker", -5.5, 0, -5.5, 0.55, 4.2, { collider: true, tag: "reach_stacker" });
  placeGlb("crate_stack", -8.5, 0, 10.5, 0.25, 1.35, { collider: true, tag: "low_cover" });
  placeGlb("crate_stack",  8.5, 0, 10.5, -0.4, 1.35, { collider: true, tag: "low_cover" });
  placeGlb("crate_stack", -7.0, 0, -11.5, 0.8, 1.35, { collider: true, tag: "low_cover" });
  placeGlb("crate_stack",  7.5, 0, -11.5, 1.2, 1.35, { collider: true, tag: "low_cover" });
  placeGlb("oil_drum", -6.2, 0, 10.8, 0, 1.05, { collider: true, tag: "oil_drum" });
  placeGlb("oil_drum",  6.2, 0, 10.8, 0, 1.05, { collider: true, tag: "oil_drum" });
  placeGlb("oil_drum",  9.4, 0, -11.0, 0, 1.05, { collider: true, tag: "oil_drum" });
  placeGlb("fuel_container", 26, 0, 26, 0.2, 2.4, { collider: true, tag: "fuel_container" });

  // 7. REAL Docked Cargo Ships & Industrial Harbor Skyline (warehouses + silos across the bay!)
  placeGlb("cargo_ship_hull", -18, -2.0, -56, 0, 16.5);
  placeGlb("cargo_ship_1", 46, -2.2, -76, -0.06, 22.0);
  placeGlb("harbor_warehouse", -76, -1.0, -58, 0.25, 16.0);
  placeGlb("harbor_warehouse",  82, -1.0, -64, -0.22, 18.0);
  placeGlb("harbor_silo",      -58, -1.0, -96, 0, 22.0);
  placeGlb("harbor_silo",       72, -1.0, -98, 0.4, 21.0);

  const rain = buildRainDrizzle(scene);

  return {
    colliders,
    bounds: { minX: -41, maxX: 41, minZ: -36, maxZ: 42 },
    spawnPoints: [
      [-28, -28], [28, -28], [-32, 0], [32, 0],
      [-28, 30], [28, 30], [0, -30], [0, 34],
    ],
    update(dt, camPos) {
      ocean.update(dt);
      rain.update(dt, camPos);
    },
  };
}
