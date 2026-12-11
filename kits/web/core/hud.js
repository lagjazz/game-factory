// Health bars, damage numbers, title and end screens. Plain DOM over the canvas.
const HELP = {
  "2d": "A / D 移动　空格 跳跃　J 攻击（连按三连击）　K 重击　L 闪避",
  "2.5d": "WASD 移动　J / 左键 攻击　K / 右键 重击　空格 闪避",
  "3d": "WASD 移动　鼠标 转视角　左键 攻击　右键 重击　空格 闪避",
};

export class Hud {
  constructor(root, game) {
    this.root = root;
    this.foes = new Map();
    root.innerHTML = `<div class="vitals"><div class="name"></div><div class="bar"><i class="ghost"></i><i class="hp"></i></div></div>
      <div class="left"></div><div class="banner"></div><div class="screen"><h1></h1><p class="text"></p><p class="go"></p></div>`;
    this.q = (s) => root.querySelector(s);
    this.q(".name").textContent = game.heroName ?? "";
    this.screen = this.q(".screen");
    this.title = game.title;
    this.intro = game.intro ?? "";
    this.help = matchMedia("(pointer: coarse)").matches ? "左边摇杆移动，右边按钮战斗" : HELP[game.kind];
    document.title = game.title;
  }
  show(title, text, go) {
    this.q("h1").textContent = title;
    this.q(".text").innerText = text;
    this.q(".go").textContent = go;
    this.screen.hidden = false;
    return new Promise((done) => {
      const end = (e) => {
        if (e.type === "keydown" && (e.repeat || ["ShiftLeft", "Tab"].includes(e.code))) return;
        removeEventListener("keydown", end);
        this.screen.removeEventListener("pointerdown", end);
        this.screen.hidden = true;
        done();
      };
      addEventListener("keydown", end);
      this.screen.addEventListener("pointerdown", end);
    });
  }
  start() {
    return this.show(this.title, [this.intro, this.help].filter(Boolean).join("\n"), "按任意键开始");
  }
  end(result) {
    const win = result === "win";
    return this.show(win ? "胜利" : "你倒下了", win ? "" : "再试一次，注意敌人抬手时闪避", "按任意键再来");
  }
  banner(text) {
    const b = this.q(".banner");
    b.textContent = text;
    b.classList.add("on");
    clearTimeout(this.timer);
    this.timer = setTimeout(() => b.classList.remove("on"), 1800);
  }
  number(at, value, style) {
    if (!at) return;
    const n = document.createElement("div");
    n.className = `num ${style}`;
    n.textContent = value;
    n.style.left = `${at.x + (Math.random() - 0.5) * 24}px`;
    n.style.top = `${at.y}px`;
    this.root.append(n);
    setTimeout(() => n.remove(), 800);
  }
  hurt() {
    let v = 1;
    const fade = () => {
      v -= 0.04;
      this.root.style.setProperty("--hurt", Math.max(0, v));
      if (v > 0) requestAnimationFrame(fade);
    };
    fade();
  }
  update(sim, toScreen) {
    const life = sim.player.hp / sim.player.def.hp;
    if (life !== this.life) {
      this.life = life;
      for (const i of this.root.querySelectorAll(".vitals i")) i.style.setProperty("--v", life);
    }
    const left = sim.total - sim.stats.kills;
    if (left !== this.count) {
      this.count = left;
      this.q(".left").textContent = left > 0 ? `敌人 ${left}` : sim.world.side ? "向右前进" : "";
    }
    for (const f of sim.fighters) {
      if (f.team !== "enemy") continue;
      let bar = this.foes.get(f.id);
      if (!bar) {
        bar = document.createElement("div");
        bar.className = "foe";
        bar.innerHTML = "<i></i>";
        this.root.prepend(bar);
        this.foes.set(f.id, bar);
      }
      const at = f.hp > 0 && f.hp < f.def.hp ? toScreen(f.x, f.y, f.z + f.height + 0.25) : null;
      bar.style.opacity = at ? 1 : 0;
      if (at) {
        bar.style.transform = `translate(${at.x}px, ${at.y}px)`;
        bar.style.setProperty("--v", f.hp / f.def.hp);
      }
    }
  }
  clear() {
    for (const b of this.foes.values()) b.remove();
    this.foes.clear();
    this.count = this.life = undefined;
  }
}
