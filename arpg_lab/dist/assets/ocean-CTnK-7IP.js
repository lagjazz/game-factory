import{n as e}from"./index-DtDwA1QG.js";import{$ as t,A as n,G as r,It as i,St as a,W as o,b as s,ct as c,d as l,f as u,g as d,vt as f}from"./meshopt_decoder.module-B7_dvgQx.js";var p=class{constructor(e){this.points=e,this.legs=[];let t=0;for(let n=0;n+1<e.length;n++){let[r,i]=e[n],[a,o]=e[n+1],s=Math.hypot(a-r,o-i);this.legs.push({ax:r,ay:i,d:t,len:s,ux:(a-r)/s,uy:(o-i)/s}),t+=s}this.length=t}at(e,t=0){let n=Math.max(0,Math.min(this.length,e)),r=this.legs.findLast(e=>e.d<=n)??this.legs[0],i=n-r.d;return{x:r.ax+r.ux*i-r.uy*t,y:r.ay+r.uy*i+r.ux*t,yaw:Math.atan2(r.uy,r.ux)}}distance(e,t){let n=1/0;for(let r of this.legs){let i=Math.max(0,Math.min(r.len,(e-r.ax)*r.ux+(t-r.ay)*r.uy));n=Math.min(n,Math.hypot(e-r.ax-r.ux*i,t-r.ay-r.uy*i))}return n}};function m(e,t=3,n=6){let r=[e[0]];for(let i=1;i+1<e.length;i++){let[a,o,s]=[e[i-1],e[i],e[i+1]],c=Math.hypot(a[0]-o[0],a[1]-o[1]),l=Math.hypot(s[0]-o[0],s[1]-o[1]),u=Math.min(typeof t==`function`?t(i):t,c/2,l/2),d=[o[0]+(a[0]-o[0])*u/c,o[1]+(a[1]-o[1])*u/c],f=[o[0]+(s[0]-o[0])*u/l,o[1]+(s[1]-o[1])*u/l];for(let e=0;e<=n;e++){let t=e/n,[i,a,s]=[(1-t)**2,2*t*(1-t),t*t];r.push([i*d[0]+a*o[0]+s*f[0],i*d[1]+a*o[1]+s*f[1]])}}return r.push(e.at(-1)),r.filter((e,t)=>t===0||e[0]!==r[t-1][0]||e[1]!==r[t-1][1])}function h(t,n=1){let r=e(n*7919+13),i=[t[0]];for(let e=0;e+1<t.length;e++){let[n,a]=[t[e],t[e+1]],o=Math.hypot(a[0]-n[0],a[1]-n[1]),s=Math.floor(o/5),[c,l]=[-(a[1]-n[1])/o,(a[0]-n[0])/o],u=(r()-.5)*Math.min(1.2,o*.06);for(let d=1;d<s;d++){let f=d/s,p=Math.min(1,e===0?f*o/6:1,e===t.length-2?(1-f)*o/6:1),m=(Math.sin(f*Math.PI)*u+(r()-.5)*.35)*p;i.push([n[0]+(a[0]-n[0])*f+c*m,n[1]+(a[1]-n[1])*f+l*m])}i.push(a)}let a=i.map(()=>2.4+r()*1.8);return m(i,e=>a[e])}function g(e){let t={};for(let[n,[r,i]]of Object.entries(Object.entries(e.roads)))t[r]=new p(h(i,Number(n)+1)),t[`${r}/air`]=new p([i[0],i.at(-1)]);return t}var _=3;function v(e,t){let n=e.waves[t]?.boss;return n?typeof n==`string`?{enemy:n}:{...n}:null}function y(e,t,n,r){if(!t)return e;let i=n.boss?.room??_,a=e.map(e=>e.at),o=a.length?(Math.min(...a)+Math.max(...a))/2:0,s=e.map(e=>e.at>=o-i?{...e,at:e.at+2*i}:e);return s.push({at:o,g:{enemy:t.enemy,hp:t.hp??1,boss:!0},road:r}),s}var b=e=>3+(e.def.size??1)*1.5;function x(e,t){let n=e.def.speed;if(e.def.air||e.boss)return n;for(let r of t)r.route===e.route&&r.d>e.d&&r.d-e.d<b(r)&&(n=Math.min(n,r.def.speed*.95));return n}function S(e,t,n){let{regen:r,escort:i}=t.def.boss??{};if(r&&(t.hp=Math.min(t.max,t.hp+t.max*r*n)),i&&(t.escortDue=(t.escortDue??i.every)-n,!(t.escortDue>0))){t.escortDue=i.every;for(let n=0;n<i.count;n++){let r=e.spawn({g:{enemy:i.enemy},road:t.road});r.escort=!0,r.d=Math.max(0,t.d-b(t)-.5-n*1.2),Object.assign(r,r.route.at(r.d,r.side)),e.waveSize+=1}}}var C=1/60,w=.7,T=5,E=2,D=4,O=.14,k=.15,A=[`first`,`strong`,`near`],j=new WeakMap;function M(e,t){if(!j.has(e)){let t=[{turn:4,pierce:0,splash:0,minRange:0,muzzle:1.1,...e}];for(let{cost:n,name:r,...i}of e.upgrades??[])t.push({...t.at(-1),...i});j.set(e,t)}return j.get(e)[t]}function N(e,t,n){return Math.max(t*k,t-Math.max(0,(e.armor??0)-n))}var P=(e,t)=>e.targets.includes(t.air?`air`:`ground`),F=e=>({ok:!1,why:e}),I=(e,t)=>Math.atan2(Math.sin(t-e),Math.cos(t-e)),L=class{constructor(t,n=1){Object.assign(this,{game:t,random:e(n),routes:g(t.map),time:0,money:t.money,lives:t.lives}),Object.assign(this,{wave:-1,rest:null,queue:[],enemies:[],towers:[],shots:[],strikes:[],strikeReady:0,result:null,events:[],ids:0,waveSize:0}),this.stats={kills:0,leaked:0,damage:Object.fromEntries(Object.keys(t.towers).map(e=>[e,0])),built:{}},this.roads=Object.entries(this.routes).filter(([e])=>!e.endsWith(`/air`)).map(([,e])=>e),this.ends=this.roads.map(e=>e.at(e.length)),this.river=t.map.river?new p(t.map.river):null}get remaining(){return this.queue.length+this.enemies.length}cellAt(e,t){let n=this.game.map.cell;return[(Math.floor(e/n)+.5)*n,(Math.floor(t/n)+.5)*n]}whyNot(e,t){let{size:[n,r,i,a],blocked:o=[],woods:s=[],ruins:c=[],cell:l}=this.game.map;if(e<n||e>i||t<r||t>a)return`outside`;if(this.ends.some(n=>Math.hypot(n.x-e,n.y-t)<D))return`blocked`;if(this.roads.some(n=>n.distance(e,t)<E+l/2))return`road`;if(this.river&&this.river.distance(e,t)<2+l/2)return`water`;if(s.some(([n,r,i])=>Math.hypot(e-n,t-r)<i))return`trees`;if(c.some(([n,r,i])=>Math.hypot(e-n,t-r)<i))return`ruins`;let u=l/2-.01;return o.some(n=>e+u>n[0]&&e-u<n[2]&&t+u>n[1]&&t-u<n[3])?`blocked`:this.towers.some(n=>n.x===e&&n.y===t)?`taken`:null}build(e,t,n){let r=this.game.towers[e],[i,a]=this.cellAt(t,n),o=this.whyNot(i,a);if(o)return F(o);if(this.money<r.cost)return F(`money`);this.money-=r.cost;let s={id:++this.ids,type:e,def:r,x:i,y:a,level:0,yaw:this.yawToRoad(i,a),aim:`first`,wait:0,recoil:0,spent:r.cost,kills:0,target:null};return this.towers.push(s),this.stats.built[e]=(this.stats.built[e]??0)+1,this.events.push({type:`build`,tower:s}),{ok:!0,tower:s}}yawToRoad(e,t){let n=[1/0,0];for(let r of this.roads)for(let i=0;i<=r.length;i+=1){let a=r.at(i),o=Math.hypot(a.x-e,a.y-t);o<n[0]&&(n=[o,Math.atan2(a.y-t,a.x-e)])}return n[1]}tower(e){return this.towers.find(t=>t.id===e)}upgrade(e){let t=this.tower(e),n=t?.def.upgrades?.[t.level];return n?this.money<n.cost?F(`money`):(this.money-=n.cost,t.spent+=n.cost,t.level+=1,this.events.push({type:`upgrade`,tower:t}),{ok:!0}):F(`top`)}sell(e){let t=this.tower(e);if(!t)return F(`gone`);let n=Math.round(t.spent*w);return this.money+=n,this.towers=this.towers.filter(e=>e!==t),this.events.push({type:`sell`,tower:t}),{ok:!0,refund:n}}nextAim(e){let t=this.tower(e);t&&(t.aim=A[(A.indexOf(t.aim)+1)%A.length])}get canCall(){return!this.result&&this.wave+1<this.game.waves.length&&(this.wave<0||this.rest!==null)}callWave(){if(!this.canCall)return F(`busy`);let e=Math.floor((this.rest??0)*2);return this.money+=e,this.startWave(),{ok:!0,pay:e}}callStrike(e,t){let n=this.game.strike;return!n||this.result?F(`none`):this.strikeReady>0?F(`cooldown`):(this.strikeReady=n.cooldown,this.strikes.push({x:e,y:t,left:n.delay}),this.events.push({type:`strike`,x:e,y:t}),{ok:!0})}startWave(){this.wave+=1,this.rest=null;let e=Object.keys(this.game.map.roads)[0],t=[];for(let n of this.game.waves[this.wave].groups)for(let r=0;r<n.count;r++)t.push({at:this.time+(n.delay??0)+r*n.every,g:n,road:n.road??e});let n=v(this.game,this.wave);t=y(t,n,n&&this.game.enemies[n.enemy],e),this.queue.push(...t),this.queue.sort((e,t)=>e.at-t.at),this.waveSize=this.remaining,this.events.push({type:`wave`,n:this.wave})}spawn({g:e,road:t}){let n=this.game.enemies[e.enemy],r=Math.round(n.hp*(e.hp??1)),i=this.routes[n.air?`${t}/air`:t],a=(n.lane??0)+(this.random()*2-1)*(n.spread??.4),o={id:++this.ids,type:e.enemy,def:n,hp:r,max:r,route:i,road:t,boss:!!e.boss,d:0,side:a,z:n.air?T:0,phase:this.random(),...i.at(0,a)};return o.model=Array.isArray(n.model)?n.model[o.id%n.model.length]:n.model,this.enemies.push(o),o.boss&&this.events.push({type:`boss`,e:o}),o}step(){if(this.result)return[];for(this.time+=C,this.strikeReady=Math.max(0,this.strikeReady-C);this.queue.length&&this.queue[0].at<=this.time;)this.spawn(this.queue.shift());let e=this.enemies.filter(e=>e.boss&&e.hp>0);for(let t of e)S(this,t,C);for(let t of this.enemies)this.drive(t,e);for(let e of this.towers)this.man(e);for(let e of this.shots)this.fly(e);for(let e of this.strikes)(e.left-=.016666666666666666)<=0&&this.bomb(e);this.shots=this.shots.filter(e=>!e.done),this.strikes=this.strikes.filter(e=>e.left>0),this.enemies=this.enemies.filter(e=>e.hp>0&&!e.left),this.referee();let t=this.events;return this.events=[],t}drive(e,t=[]){e.d+=x(e,t)*C,Object.assign(e,e.route.at(e.d,e.side)),e.d<e.route.length||(e.left=!0,this.lives=Math.max(0,this.lives-(e.def.leak??1)),this.stats.leaked+=1,this.events.push({type:`leak`,e}))}pick(e,t){let n=null,r=-1/0;for(let i of this.enemies){if(i.left||i.hp<=0||!P(t,i.def))continue;let a=Math.hypot(i.x-e.x,i.y-e.y);if(a>t.range||a<t.minRange)continue;let o=e.aim===`strong`?i.hp*1e3-(i.route.length-i.d):e.aim===`near`?-a:-(i.route.length-i.d);o>r&&([n,r]=[i,o])}return n}man(e){let t=M(e.def,e.level);e.wait-=C,e.recoil=Math.max(0,e.recoil-C*4);let n=e.target=this.pick(e,t);if(!n)return;let r=t.weapon===`shell`?Math.hypot(n.x-e.x,n.y-e.y)/t.speed:0,i=r?n.route.at(n.d+n.def.speed*r,n.side):n,a=I(e.yaw,Math.atan2(i.y-e.y,i.x-e.x));e.yaw+=Math.max(-t.turn*C,Math.min(t.turn*C,a)),e.wait>0||Math.abs(a)>O||(e.wait=1/t.rate,e.recoil=1,this.shoot(e,t,n,[i.x,i.y,n.z],r))}shoot(e,t,n,r,i){let a=[e.x+Math.cos(e.yaw)*t.muzzle,e.y+Math.sin(e.yaw)*t.muzzle,1.5];this.events.push({type:`shot`,tower:e,weapon:t.weapon,from:a,to:r,flight:i}),t.weapon===`bullet`?this.hurt(n,t,e):t.weapon===`flak`?this.blast(r,t,e):this.shots.push({id:++this.ids,weapon:t.weapon,s:t,t:e,e:n,from:a,to:r,x:a[0],y:a[1],z:a[2],age:0,flight:i,yaw:e.yaw})}fly(e){if(e.age+=C,e.weapon===`shell`){let t=Math.min(1,e.age/e.flight);e.x=e.from[0]+(e.to[0]-e.from[0])*t,e.y=e.from[1]+(e.to[1]-e.from[1])*t,e.z=e.from[2]*(1-t)+4*t*(1-t)*4,t>=1&&this.land(e);return}e.e.hp>0&&!e.e.left&&(e.to=[e.e.x,e.e.y,e.e.z+.5]);let t=e.to.map((t,n)=>t-[e.x,e.y,e.z][n]),n=Math.hypot(...t),r=e.s.speed*Math.min(1,.35+e.age*1.5)*C;if(n<=r)return this.land(e);e.x+=t[0]/n*r,e.y+=t[1]/n*r,e.z+=t[2]/n*r,e.yaw=Math.atan2(t[1],t[0])}land(e){if(e.done=!0,e.s.splash)return this.blast(e.to,e.s,e.t);this.events.push({type:`boom`,at:e.to,r:1,weapon:e.weapon}),e.e.hp>0&&!e.e.left&&this.hurt(e.e,e.s,e.t)}blast(e,t,n){this.events.push({type:`boom`,at:e,r:t.splash,weapon:t.weapon});for(let r of this.enemies)r.hp>0&&P(t,r.def)&&Math.hypot(r.x-e[0],r.y-e[1])<=t.splash+(r.def.size??.4)&&this.hurt(r,t,n)}bomb(e){let{radius:t,damage:n}=this.game.strike;this.blast([e.x,e.y,0],{splash:t,damage:n,pierce:999,targets:[`ground`],weapon:`strike`},null)}hurt(e,t,n){if(e.hp<=0)return;let r=Math.min(e.hp,N(e.def,t.damage,t.pierce));e.hp-=r,n&&(this.stats.damage[n.type]+=r),e.hp>0||(this.stats.kills+=1,n&&(n.kills+=1),this.money+=e.def.bounty,this.events.push({type:`kill`,e}))}referee(){if(this.lives<=0)return this.finish(`lose`);if(this.wave<0||this.queue.length||this.enemies.length)return;let e=this.wave+1>=this.game.waves.length;if(this.rest===null){let t=this.game.waves[this.wave].bonus??0;if(this.money+=t,e)return this.finish(`win`);this.rest=this.game.rest,this.events.push({type:`clear`,n:this.wave,bonus:t})}else(this.rest-=.016666666666666666)<=0&&this.startWave()}finish(e){this.result=e,this.events.push({type:e})}},R=1.8,z=null;function B(){if(z)return z;let e=new Uint8Array(262144),t=(e,t)=>{let n=Math.sin(e*127.1+t*311.7)*43758.5453123,r=Math.sin(e*269.5+t*183.3)*43758.5453123;return[n-Math.floor(n),r-Math.floor(r)]},n=(e,n,r)=>{let i=Math.floor(e),a=Math.floor(n),o=e-i,s=n-a,c=8,l=8;for(let e=-1;e<=1;e++)for(let n=-1;n<=1;n++){let u=((i+n)%r+r)%r,d=((a+e)%r+r)%r,[f,p]=t(u,d),m=Math.hypot(n+f-o,e+p-s);m<c?(l=c,c=m):m<l&&(l=m)}return[c,l]},i=(e,t,n)=>{let r=Math.max(0,Math.min(1,(n-e)/(t-e)));return r*r*(3-2*r)};for(let t=0;t<256;t++){let r=t/256;for(let a=0;a<256;a++){let o=a/256,[s,c]=n(o*8,r*8,8),[l,u]=n(o*19+.5,r*19+.5,19),d=1-i(0,.22,c-s),f=1-i(0,.16,u-l),p=(1-s)*.25,m=Math.min(1,Math.max(0,(d*.58+f*.34+p)*.92)),h=Math.sqrt(Math.min(1,Math.max(0,(c-s)*2.2))),g=(t*256+a)*4;e[g]=m*255,e[g+1]=h*255,e[g+2]=128,e[g+3]=255}}let a=new s(e,256,256);return a.wrapS=a.wrapT=f,a.generateMipmaps=!0,a.minFilter=r,a.magFilter=o,a.needsUpdate=!0,z=a,a}var V=`
precision highp float;
attribute float aDepth;
uniform float uTime;
uniform float uWaveScale;
uniform float uWaterY;

varying vec3 vWorldPos;
varying vec2 vBaseXZ;
varying float vDepth;
varying float vWaveH;
varying float vCrest;
varying float vCamDist;

// 4-octave Gerstner wave sum with shoreline damping
vec3 gerstner(vec2 xz, float t, float damp, out float crest) {
  vec3 disp = vec3(0.0);
  crest = 0.0;
  // dir, wavelength, steepness, speed
  const vec2 d0 = vec2(0.82, 0.57);
  const vec2 d1 = vec2(-0.42, 0.91);
  const vec2 d2 = vec2(0.95, -0.31);
  const vec2 d3 = vec2(-0.74, -0.67);

  float p0 = dot(d0, xz) * 0.36 + t * 1.15;
  float p1 = dot(d1, xz) * 0.68 + t * 1.55;
  float p2 = dot(d2, xz) * 1.25 + t * 2.05;
  float p3 = dot(d3, xz) * 2.10 + t * 2.60;

  float a0 = 0.19 * damp;
  float a1 = 0.11 * damp;
  float a2 = 0.055 * damp;
  float a3 = 0.025 * damp;

  disp.y += sin(p0) * a0 + sin(p1) * a1 + sin(p2) * a2 + sin(p3) * a3;
  disp.xz += d0 * cos(p0) * a0 * 0.45 + d1 * cos(p1) * a1 * 0.40 + d2 * cos(p2) * a2 * 0.35;
  crest = clamp((sin(p0) * 0.5 + sin(p1) * 0.35 + sin(p2) * 0.25) * damp, 0.0, 1.0);
  return disp;
}

void main() {
  vec4 wp0 = modelMatrix * vec4(position, 1.0);
  vBaseXZ = wp0.xz;
  float dist = length(cameraPosition.xz - wp0.xz);
  vCamDist = dist;
  vDepth = aDepth;

  // Damp wave height smoothly in very shallow water & far field
  float shoreDamp = smoothstep(0.05, 1.6, aDepth);
  float farDamp = smoothstep(220.0, 55.0, dist);
  float damp = uWaveScale * shoreDamp * farDamp;

  float crest = 0.0;
  vec3 d = gerstner(wp0.xz, uTime, damp, crest);
  vec3 wp = vec3(wp0.x + d.x, uWaterY + d.y, wp0.z + d.z);
  vWorldPos = wp;
  vWaveH = max(0.0, d.y);
  vCrest = crest;
  gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
}
`,H=`
precision highp float;
#define PI 3.14159265359

uniform sampler2D uFoamTex;
uniform float uTime;
uniform float uWaveScale;
uniform float uFoamStrength;
uniform float uClarity;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uSkyColor;
uniform vec3 uHorizonColor;
uniform vec3 uScatterColor;
uniform vec3 uShallowColor;
uniform vec3 uBedColor;
uniform float uFogNear;
uniform float uFogFar;

varying vec3 vWorldPos;
varying vec2 vBaseXZ;
varying float vDepth;
varying float vWaveH;
varying float vCrest;
varying float vCamDist;

float ggx(float NoH, float r) {
  float a = r * r;
  float a2 = a * a;
  float d = NoH * NoH * (a2 - 1.0) + 1.0;
  return a2 / (PI * d * d + 1e-5);
}

// Analytical multi-octave wave slope (4 directional cascades for crisp specular & reflections)
vec2 waveSlope(vec2 xz, float t, float scale) {
  vec2 s = vec2(0.0);
  s += vec2(0.82, 0.57)   * cos(dot(vec2(0.82, 0.57), xz)   * 0.36 + t * 1.15) * 0.14;
  s += vec2(-0.42, 0.91)  * cos(dot(vec2(-0.42, 0.91), xz)  * 0.68 + t * 1.55) * 0.12;
  s += vec2(0.95, -0.31)  * cos(dot(vec2(0.95, -0.31), xz)  * 1.25 + t * 2.05) * 0.10;
  s += vec2(-0.74, -0.67) * cos(dot(vec2(-0.74, -0.67), xz) * 2.10 + t * 2.60) * 0.08;
  // Fine capillary wind ripples (high-frequency sparkle)
  float fA = sin(xz.x * 3.7 + xz.y * 2.1 + t * 3.1);
  float fB = cos(xz.x * 2.9 - xz.y * 4.3 + t * 2.7);
  s += vec2(fA * 0.055 + fB * 0.04, fB * 0.055 - fA * 0.04) * smoothstep(140.0, 15.0, vCamDist);
  return s * scale;
}

void main() {
  vec2 slope = waveSlope(vBaseXZ, uTime, clamp(uWaveScale * 1.15, 0.25, 1.5));
  // Foam texture adds subtle micro-ripple normal detail
  vec4 f0 = texture2D(uFoamTex, vBaseXZ * 0.18 + vec2(uTime * 0.022, -uTime * 0.014));
  vec4 f1 = texture2D(uFoamTex, vBaseXZ * 0.48 - vec2(uTime * 0.028, uTime * 0.019));
  slope += (vec2(f0.g, f1.g) - 0.5) * 0.11 * smoothstep(120.0, 18.0, vCamDist);

  vec3 N = normalize(vec3(-slope.x, 1.0, -slope.y));
  vec3 V = normalize(cameraPosition - vWorldPos);
  vec3 L = normalize(uSunDir);
  float NoV = max(dot(N, V), 0.001);
  float NoL = max(dot(N, L), 0.0);

  // LEAN-inspired roughness widening at distance to avoid specular aliasing
  float roughness = clamp(0.045 + vCamDist * 0.0014 + length(slope) * 0.08, 0.045, 0.42);

  // Beer-Lambert depth absorption: sunlit sandy turquoise shallows -> deep marine ocean azure
  float depth = max(0.0, vDepth);
  float sunVis = clamp(L.y * 1.6 + 0.38, 0.30, 1.25);
  // Animated underwater caustic shimmer in shallow water
  float caust = pow(clamp(f0.r * 0.68 + f1.r * 0.58, 0.0, 1.0), 1.8) * exp(-depth * 0.55) * sunVis;
  vec3 bedCol = uBedColor * (uSkyColor * 0.52 + uSunColor * sunVis * 0.95) * (1.0 + caust * 1.15);

  vec3 absorb = vec3(0.58, 0.16, 0.11) * mix(1.65, 0.65, uClarity);
  vec3 T = exp(-absorb * (depth * 2.15 + 0.28));
  vec3 deepScatter = mix(uShallowColor, uScatterColor, smoothstep(0.45, 4.2, depth));
  vec3 inScatter = deepScatter * (uSkyColor * 0.68 + uSunColor * sunVis * 0.92 + vec3(0.06, 0.14, 0.18));
  vec3 underwater = bedCol * T + inScatter * (1.0 - T);

  // Emerald wave-crest subsurface scattering (backlit wave glow from sweethome)
  float sssView = pow(clamp(dot(V, -L + N * 0.55), 0.0, 1.0), 2.6);
  float sss = (sssView * 0.78 + 0.28) * clamp(vWaveH * 2.8 + vCrest * 0.48, 0.0, 1.25) * sunVis;
  underwater += uShallowColor * vec3(0.45, 1.45, 1.25) * uSunColor * sss * 0.72;

  // Schlick Fresnel sky & horizon reflection
  vec3 R = reflect(-V, N);
  R.y = max(R.y, 0.01);
  vec3 skyRefl = mix(uHorizonColor * 1.12, uSkyColor * 1.18, pow(clamp(R.y, 0.0, 1.0), 0.52));
  float fresnel = 0.04 + 0.96 * pow(1.0 - NoV, 4.2);
  vec3 col = mix(underwater, skyRefl, clamp(fresnel * 0.86, 0.0, 0.88));

  // GGX Sun Specular sparkle path
  vec3 H = normalize(L + V);
  float NoH = max(dot(N, H), 0.0);
  float spec = ggx(NoH, roughness) * fresnel * NoL * 0.85;
  col += uSunColor * min(spec, 6.5);

  // Sweethome Voronoi lace shoreline surf foam + wave-crest whitecaps
  float wavePulse = 0.5 + 0.5 * sin(uTime * 2.4 - depth * 6.5 + sin(vBaseXZ.x * 0.45 + vBaseXZ.y * 0.35) * 1.4);
  float shoreMask = (1.0 - smoothstep(0.02, 0.72, depth)) * (0.65 + 0.35 * wavePulse);
  float crestMask = smoothstep(0.42, 0.88, vCrest) * 0.72;
  float foamDrive = clamp((shoreMask * 1.15 + crestMask * 0.78) * uFoamStrength, 0.0, 1.0);
  if (foamDrive > 0.01) {
    float lace = mix(f0.r, f1.r, 0.42);
    float cov = smoothstep(1.0 - foamDrive, 1.0 - foamDrive * 0.22 + 0.08, lace);
    cov = max(cov, smoothstep(0.20, 0.0, depth) * 0.90 * min(uFoamStrength, 1.2));
    vec3 foamCol = vec3(0.95, 0.98, 1.0) * (uSkyColor * 0.45 + uSunColor * sunVis * 0.75 + 0.35);
    col = mix(col, foamCol, clamp(cov * 0.92, 0.0, 0.95));
  }

  // Smooth coastal horizon fog blend
  float fogT = smoothstep(uFogNear, uFogFar, vCamDist);
  col = mix(col, uHorizonColor, fogT);

  // Soft shoreline alpha feather right at 0..4cm contact to avoid hard z-fighting edge
  float edgeAlpha = smoothstep(0.0, 0.06, depth + 0.02);
  gl_FragColor = vec4(col, max(edgeAlpha, 0.88 * smoothstep(0.0, 0.2, depth)));
}
`;function U({waterY:e,isCoast:t}){return new a({vertexShader:V,fragmentShader:H,transparent:!0,depthWrite:!0,uniforms:{uFoamTex:{value:B()},uTime:{value:0},uWaveScale:{value:t?.92:.35},uWaterY:{value:e},uFoamStrength:{value:t?1.18:.65},uClarity:{value:t?.68:.48},uSunDir:{value:new i(.6,.45,.6).normalize()},uSunColor:{value:new d(0xffcfa0)},uSkyColor:{value:new d(7245512)},uHorizonColor:{value:new d(0xa89282)},uScatterColor:{value:new d(t?675180:1468514)},uShallowColor:{value:new d(t?1353892:2397828)},uBedColor:{value:new d(t?5405304:4938834)},uFogNear:{value:70},uFogFar:{value:210}}})}function W(e,t){let n=t.uniforms,r=null,i=null;for(let t of e.children)!r&&t.isDirectionalLight&&(r=t),!i&&t.isHemisphereLight&&(i=t);if(r){let e=r.position.clone().sub(r.target.position).normalize();n.uSunDir.value.copy(e),n.uSunColor.value.copy(r.color).multiplyScalar(Math.min(1.35,r.intensity/3.8))}i&&n.uSkyColor.value.copy(i.color),e.fog&&(n.uHorizonColor.value.copy(e.fog.color),e.fog.near!==void 0&&(n.uFogNear.value=e.fog.near),e.fog.far!==void 0&&(n.uFogFar.value=e.fog.far))}function G(e,{river:r,slab:i,height:a,waterY:o,isCoast:s=!1}){if(!r&&!s)return{update(){}};let d=U({waterY:o,isCoast:s}),f;if(s){let e=(i[0]+i[2])*.5,n=(i[1]+i[3])*.5,r=new c(280,280,180,180).rotateX(-Math.PI/2),s=r.attributes.position,u=new Float32Array(s.count);for(let t=0;t<s.count;t++){let r=s.getX(t)+e,c=-(s.getZ(t)-n);if(r>=i[0]&&r<=i[2]&&c>=i[1]&&c<=i[3])u[t]=Math.max(-.4,o-a(r,c));else{let e=Math.hypot(Math.max(i[0]-r,r-i[2],0),Math.max(i[1]-c,c-i[3],0)),n=a(Math.max(i[0],Math.min(i[2],r)),Math.max(i[1],Math.min(i[3],c))),s=Math.max(.2,o-n);u[t]=s+Math.min(12,e*.45)}}r.setAttribute(`aDepth`,new l(u,1)),f=new t(r,d),f.position.set(e,o,-n)}else{let e=[];for(let t=0;t+1<r.length;t++){let[n,i]=[r[t],r[t+1]],a=Math.hypot(i[0]-n[0],i[1]-n[1]);for(let t=0;t<a;t+=.75)e.push([n[0]+(i[0]-n[0])*t/a,n[1]+(i[1]-n[1])*t/a])}e.push(r.at(-1));let i=2+R,s=[],c=[],l=[];e.forEach((t,n)=>{let r=e[Math.min(n+1,e.length-1)],u=e[Math.max(n-1,0)],[d,f]=[r[0]-u[0],r[1]-u[1]],p=Math.hypot(d,f)||1,[m,h]=[-f/p,d/p];for(let e=0;e<=8;e++){let n=e/8*2-1,r=t[0]+m*i*n,l=t[1]+h*i*n;s.push(r,o,-l),c.push(a?Math.max(-.2,o-a(r,l)):(1-n*n)*1.4)}if(n)for(let e=0;e<8;e++){let t=(n-1)*9+e,r=n*9+e;l.push(t,r,t+1,t+1,r,r+1)}});let p=new u;p.setAttribute(`position`,new n(s,3)),p.setAttribute(`aDepth`,new n(c,1)),p.setIndex(l),f=new t(p,d)}return f.renderOrder=2,e.add(f),W(e,d),{mesh:f,update(t){d.uniforms.uTime.value+=t,W(e,d)}}}export{P as a,h as c,L as i,m as l,w as n,N as o,C as r,M as s,G as t};