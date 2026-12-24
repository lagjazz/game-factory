// node write.mjs <name> "<one sentence>" : the local model writes public/scenes/<name>.json from the guide; faults and the numbers of
// the picture go back to it in words, up to four times. The best try is kept. Needs: npx vite running, a local OpenAI-style server.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";

const [name, wish] = process.argv.slice(2);
if (!/^[\w-]+$/.test(name ?? "") || !wish || name === "monastery") { console.error('node write.mjs <name> "<what kind of place>"'); process.exit(2); }
const here = new URL(".", import.meta.url), URL_LLM = process.env.LLM_URL ?? "http://127.0.0.1:8000/v1", TRIES = 4;
const guide = readFileSync(new URL("../../../docs/guides/24-dark-arpg-scene.md", here), "utf8").split("<!-- write.mjs: from here -->")[1].split("<!-- write.mjs: to here -->")[0];
const example = readFileSync(new URL("public/scenes/monastery.json", here), "utf8"), file = new URL(`public/scenes/${name}.json`, here);
if (existsSync(file) && !process.env.AGAIN) { console.error(`${name}.json exists; AGAIN=1 writes it anew`); process.exit(2); }

const model = process.env.LLM_MODEL ?? (await (await fetch(`${URL_LLM}/models`)).json()).data[0].id;
const ask = [{ role: "user", content: `${guide}\n\n### 一个好的例子（修道院）\n\n${example}\n\n### 你的任务\n\n为这个地方写一个新的场景 JSON：「${wish}」\n\n- 布局要和例子不同：路的走向、墙和门的位置、火的位置、人的位置都重新想，适合这个地方。\n- 光和颜色按这个地方的气氛改 look。\n- 先按坐标想好背景一排、战场、火各在哪里，再写。\n- 只回答一个完整的 JSON：{"scene": {...}, "look": {...}}，不要注释，不要别的文字。` }];
const run = (tool, ...a) => { const r = spawnSync("node", [tool, ...a], { cwd: here, env: { ...process.env, SCENE: name }, encoding: "utf8" }); return { ok: r.status === 0, text: `${r.stdout}${r.stderr}`.trim() }; };
const parse = (t) => { const a = t.indexOf("{"), z = t.lastIndexOf("}"); return JSON.parse(t.slice(a, z + 1).replace(/^\s*\/\/.*$/gm, "").replace(/,(\s*[}\]])/g, "$1")); };

let best = null;
for (let n = 1; n <= TRIES; n++) {
  const t0 = Date.now(), r = await fetch(`${URL_LLM}/chat/completions`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ model, messages: ask, temperature: 0.4, max_tokens: 24000 }) });
  if (!r.ok) { console.error("the model's server said", r.status, (await r.text()).slice(0, 300)); process.exit(1); }
  const said = (await r.json()).choices[0].message.content ?? "";
  let wrong, count;
  try {
    const d = parse(said);
    writeFileSync(file, JSON.stringify({ scene: d.scene ?? {}, look: d.look ?? {} }, null, 1));
    const c = run("check.mjs");
    wrong = c.text; count = c.ok ? 0 : 10 + c.text.split("\n").length;
    if (c.ok) { const s = run("shot.mjs", `shots/${name}_${n}`); wrong = s.text.split("\n").filter((l) => /^BAD|errors \[ /.test(l)).join("\n"); count = s.ok ? 0 : wrong.split("\n").length; }
  } catch (e) { wrong = `- not a JSON that can be read: ${e.message}`; count = 99; }
  console.log(`try ${n}, ${Math.round((Date.now() - t0) / 1000)} s: ${count ? `\n${wrong}` : "good"}`);
  if (count < 90 && (!best || count < best.count)) best = { count, text: readFileSync(file, "utf8"), n };
  if (!count) break;
  ask.push({ role: "assistant", content: said }, { role: "user", content: `这一版有这些问题，逐条改正（画面数值的改法见“看到什么”：black 太多 = sky.power 加大；middle/bright90 太低 = fire.power 加大；太高 = 减小；warm 太少 = 多一个火盆；cold 太少 = moon.power 加大），其余保留，再回答完整的 JSON：\n${wrong}` });
  if (ask.length > 5) ask.splice(1, 2);
}
if (!best) { console.error("no usable scene"); process.exit(1); }
writeFileSync(file, best.text);
console.log(`kept try ${best.n}${best.count ? " (still has faults)" : ""}: public/scenes/${name}.json, picture shots/${name}_${best.n}.png, page ?scene=${name}`);
process.exit(best.count ? 1 : 0);
