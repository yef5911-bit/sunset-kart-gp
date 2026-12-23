// Sunset Kart GP — an original pseudo-3D kart racer in plain canvas 2D.
// Race 7 AI rivals over 3 laps of a sunset coastal circuit: grab item boxes for a
// Turbo Pepper boost, an Oil Slick to drop, or a Comet that hunts the kart ahead.
// Keyboard: arrows / WASD drive, Space uses the item, P pauses, R restarts, Enter starts.
// Mouse: click the on-screen buttons; hold the mouse on the left/right half to steer.
// Everything (art, names, music, sounds) is generated in code; no network, no assets.

const W = 1280, H = 720;
const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');

function fitCanvas() {
  const s = Math.min(innerWidth / W, innerHeight / H);
  canvas.style.width = `${Math.floor(W * s)}px`;
  canvas.style.height = `${Math.floor(H * s)}px`;
}
addEventListener('resize', fitCanvas); fitCanvas();

// ---------- deterministic rng (seeded, so ?shot= scenes are stable) ----------
const params = new URLSearchParams(location.search);
let rngState = (parseInt(params.get('seed') || '7', 10) >>> 0) || 7;
function rng() { rngState = (rngState * 1664525 + 1013904223) >>> 0; return rngState / 4294967296; }
function rr(a, b) { return a + rng() * (b - a); }
function pick(arr) { return arr[Math.floor(rng() * arr.length)]; }

// ---------- track ----------
const SEG = 200;              // segment length (world units)
const RUMBLE = 3;             // segments per rumble stripe
const ROAD_W = 2100;          // road half-width
const LANES = 3;
const CAM_H = 1150;
const CAM_DEPTH = 0.84;
const PLAYER_Z = CAM_H * CAM_DEPTH;
const DRAW = 110;             // segments drawn ahead
const FOG = 2.1;
const MAX_SPEED = SEG * 60;   // 12000
const ACCEL = MAX_SPEED / 4.2;
const BRAKE = -MAX_SPEED * 0.9;
const DECEL = -MAX_SPEED / 6;
const OFFROAD_DECEL = -MAX_SPEED * 0.75;
const OFFROAD_LIMIT = MAX_SPEED / 3.4;
const CENTRIFUGAL = 0.16;
const TOTAL_LAPS = 3;

const segments = [];
let trackLength = 0;

function lastY() { return segments.length === 0 ? 0 : segments[segments.length - 1].p2.world.y; }
function addSegment(curve, y) {
  const n = segments.length;
  segments.push({
    index: n, curve,
    p1: { world: { y: lastY(), z: n * SEG }, camera: {}, screen: {} },
    p2: { world: { y, z: (n + 1) * SEG }, camera: {}, screen: {} },
    sprites: [], karts: [], items: [],
    color: Math.floor(n / RUMBLE) % 2,
  });
}
function addRoad(enter, hold, leave, curve, y) {
  const startY = lastY(), endY = startY + y * SEG, total = enter + hold + leave;
  for (let n = 0; n < enter; n++) addSegment(curve * (n / enter), startY + (endY - startY) * (n / total));
  for (let n = 0; n < hold; n++) addSegment(curve, startY + (endY - startY) * ((enter + n) / total));
  for (let n = 0; n < leave; n++) addSegment(curve * (1 - n / leave), startY + (endY - startY) * ((enter + hold + n) / total));
}
const LEN = { short: 25, med: 50, long: 80 };
const CURVE = { easy: 2, med: 4, hard: 6 };
const HILL = { low: 20, med: 40, high: 60 };

function buildTrack() {
  segments.length = 0;
  addRoad(LEN.med, LEN.med, LEN.med, 0, 0);                    // start straight
  addRoad(LEN.med, LEN.med, LEN.med, CURVE.easy, HILL.low);
  addRoad(LEN.long, LEN.long, LEN.long, CURVE.med, HILL.med);
  addRoad(LEN.med, LEN.med, LEN.med, -CURVE.easy, -HILL.low);
  addRoad(LEN.long, LEN.long, LEN.long, -CURVE.med, HILL.high);
  addRoad(LEN.med, LEN.med, LEN.med, CURVE.hard, -HILL.med);
  addRoad(LEN.long, LEN.med, LEN.long, 0, HILL.low);           // back straight (item row)
  addRoad(LEN.med, LEN.med, LEN.med, -CURVE.hard, -HILL.high);
  addRoad(LEN.long, LEN.long, LEN.long, CURVE.med, HILL.med);
  addRoad(LEN.med, LEN.med, LEN.med, -CURVE.easy, 0);
  addRoad(LEN.long, LEN.long, LEN.long, -CURVE.med, -HILL.low);
  addRoad(LEN.med, LEN.med, LEN.med, CURVE.easy, -HILL.med);
  // flatten the tail back to y=0 so the loop joins smoothly
  const tail = 40, y0 = lastY();
  for (let n = 0; n < tail; n++) addSegment(0, y0 * (1 - (n + 1) / tail));
  trackLength = segments.length * SEG;

  // roadside dressing: palms, signs, rocks, lamps, grandstand near the start
  for (let n = 10; n < segments.length; n += 2) {
    const seg = segments[n];
    const r = rng();
    if (r < 0.55) seg.sprites.push({ kind: 'palm', offset: rr(1.6, 3.2) * (rng() < 0.5 ? -1 : 1), s: rr(0.8, 1.3) });
    else if (r < 0.72) seg.sprites.push({ kind: 'rock', offset: rr(1.8, 3.6) * (rng() < 0.5 ? -1 : 1), s: rr(0.6, 1.2) });
    else if (r < 0.86) seg.sprites.push({ kind: 'lamp', offset: 1.35 * (n % 4 === 0 ? 1 : -1), s: 1 });
  }
  for (let n = 4; n < 60; n += 6) {
    segments[n].sprites.push({ kind: 'stand', offset: -2.6, s: 1.6 });
    segments[n + 3].sprites.push({ kind: 'banner', offset: 2.4, s: 1.2 });
  }
  for (let n = 0; n < segments.length; n += 90) {
    segments[n].sprites.push({ kind: 'sign', offset: 1.5, s: 1, text: pick(['SUNSET GP', 'TURBO!', 'LAP ->', 'GO GO GO', 'PEPPER CO']) });
  }
  // item boxes: rows of 4 across the road, several times per lap
  itemRows.length = 0;
  for (let base = 130; base < segments.length - 60; base += 150) {
    for (const off of [-0.62, -0.21, 0.21, 0.62]) {
      const box = { seg: base, offset: off, taken: 0 };
      segments[base].items.push(box); itemRows.push(box);
    }
  }
}
const itemRows = [];

function findSegment(z) { return segments[Math.floor(z / SEG) % segments.length]; }
function increase(start, inc, max) {
  let r = start + inc;
  while (r >= max) r -= max;
  while (r < 0) r += max;
  return r;
}
function overlap(x1, w1, x2, w2, pct = 1) {
  const h1 = w1 * pct / 2, h2 = w2 * pct / 2;
  return !(x1 + h1 < x2 - h2 || x1 - h1 > x2 + h2);
}
function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
function lerp(a, b, t) { return a + (b - a) * t; }
function pctRemaining(n, total) { return (n % total) / total; }
function expFog(distance, density) { return 1 / Math.pow(Math.E, distance * distance * density); }
function fmtTime(t) {
  if (!isFinite(t)) return '--:--.-';
  const m = Math.floor(t / 60), s = t - m * 60;
  return `${m}:${s.toFixed(1).padStart(4, '0')}`;
}
const ORD = ['1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th'];

// ---------- racers ----------
const RIVALS = [
  { name: 'PICO',  color: '#ffcf3f', suit: '#2743a6', skill: 0.965 },
  { name: 'MINTA', color: '#3fd68f', suit: '#7a2ea0', skill: 0.955 },
  { name: 'BRUNO', color: '#ff7a3f', suit: '#1f7a6d', skill: 0.945 },
  { name: 'SABLE', color: '#b06ee8', suit: '#22223a', skill: 0.935 },
  { name: 'KODA',  color: '#4fb3ff', suit: '#a62b4f', skill: 0.925 },
  { name: 'RUE',   color: '#ff5f8f', suit: '#2e6da6', skill: 0.915 },
  { name: 'OTTO',  color: '#e8e3d5', suit: '#8a5a2b', skill: 0.905 },
];
const ITEMS = [
  { id: 'pepper', label: 'TURBO PEPPER', icon: '🌶' },
  { id: 'oil',    label: 'OIL SLICK',    icon: '🛢' },
  { id: 'comet',  label: 'COMET',        icon: '☄' },
  { id: 'star',   label: 'STAR SHIELD',  icon: '★' },
];

const game = {
  state: 'title',           // title | countdown | race | finish
  time: 0, raceTime: 0, countdown: 0, lastCount: 4,
  position: 0, playerX: 0, speed: 0, steerVis: 0,
  lap: 1, lapStart: 0, lastLap: Infinity, bestLap: Infinity,
  item: null, itemRoulette: 0, boost: 0, shield: 0, spin: 0,
  place: 8, finished: false, finishTime: 0, message: '', messageT: 0,
  paused: false, skyOff: 0, hillOff: 0, shake: 0, muted: false,
  playerProgress: 0, results: [],
};
let karts = [];             // AI karts
let slicks = [];            // dropped oil {z, offset, lap}
let comets = [];            // {z, offset, target, speed}
let particles = [];

function resetRace() {
  buildTrack();
  karts = RIVALS.map((r, i) => {
    const row = Math.floor(i / 2), col = i % 2;
    return {
      ...r, isPlayer: false,
      z: (6 + row * 4) * SEG, offset: col === 0 ? -0.45 : 0.45,
      speed: 0, lap: 1, progress: (6 + row * 4) * SEG,
      wobble: rr(0, 6.28), spin: 0, boost: 0, finished: false, finishTime: 0,
      laneT: rr(2, 5), laneTarget: col === 0 ? -0.45 : 0.45,
    };
  });
  slicks = []; comets = []; particles = [];
  Object.assign(game, {
    state: 'countdown', raceTime: 0, countdown: 3.6, lastCount: 4,
    position: 0, playerX: 0.45, speed: 0, lap: 1, lapStart: 0,
    lastLap: Infinity, bestLap: Infinity, item: null, itemRoulette: 0,
    boost: 0, shield: 0, spin: 0, place: 8, finished: false, finishTime: 0,
    message: '', messageT: 0, paused: false, playerProgress: 2 * SEG, results: [],
  });
}

// ---------- audio (all synthesized) ----------
let AC = null, engineOsc = null, engineGain = null, musicTimer = 0, musicStep = 0;
function audioInit() {
  if (AC) { if (AC.state === 'suspended') AC.resume(); return; }
  try { AC = new (window.AudioContext || window.webkitAudioContext)(); } catch { return; }
  engineOsc = AC.createOscillator(); engineOsc.type = 'sawtooth';
  const filt = AC.createBiquadFilter(); filt.type = 'lowpass'; filt.frequency.value = 700;
  engineGain = AC.createGain(); engineGain.gain.value = 0;
  engineOsc.connect(filt).connect(engineGain).connect(AC.destination);
  engineOsc.start();
}
function beep(freq, dur = 0.12, type = 'square', vol = 0.12, slide = 0) {
  if (!AC || game.muted) return;
  const o = AC.createOscillator(), g = AC.createGain(), t = AC.currentTime;
  o.type = type; o.frequency.setValueAtTime(freq, t);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), t + dur);
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(g).connect(AC.destination); o.start(t); o.stop(t + dur);
}
const sfx = {
  count: () => beep(440, 0.14, 'square', 0.14),
  go: () => { beep(880, 0.4, 'square', 0.16); beep(1320, 0.4, 'triangle', 0.1); },
  pickup: () => { beep(990, 0.09, 'triangle', 0.14); setTimeout(() => beep(1480, 0.12, 'triangle', 0.14), 70); },
  boost: () => beep(300, 0.5, 'sawtooth', 0.1, 900),
  spin: () => beep(700, 0.45, 'square', 0.1, -550),
  hit: () => beep(140, 0.18, 'sawtooth', 0.14, -60),
  lap: () => { beep(784, 0.12, 'triangle', 0.14); setTimeout(() => beep(1046, 0.2, 'triangle', 0.14), 110); },
  fanfare: () => [523, 659, 784, 1046].forEach((f, i) => setTimeout(() => beep(f, 0.28, 'triangle', 0.15), i * 140)),
};
const BASS = [110, 0, 110, 0, 131, 0, 110, 0, 98, 0, 98, 0, 147, 0, 131, 0];
const LEAD = [440, 0, 523, 659, 0, 659, 587, 523, 440, 0, 392, 440, 523, 0, 0, 0];
function musicTick(dt) {
  if (!AC || game.muted || game.state === 'title') return;
  musicTimer -= dt;
  if (musicTimer <= 0) {
    musicTimer = 0.21;
    const b = BASS[musicStep % 16], l = LEAD[musicStep % 16];
    if (b) beep(b, 0.18, 'triangle', 0.07);
    if (l) beep(l, 0.16, 'square', 0.035);
    musicStep++;
  }
}

// ---------- input ----------
const keys = {};
let mouseSteer = 0, mouseGas = false;
addEventListener('keydown', (e) => {
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' '].includes(e.key)) e.preventDefault();
  keys[e.key.toLowerCase()] = true;
  audioInit();
  if (e.key === 'Enter') confirmAction();
  if (e.key.toLowerCase() === 'p' && game.state === 'race') game.paused = !game.paused;
  if (e.key.toLowerCase() === 'r') resetRace();
  if (e.key.toLowerCase() === 'm') game.muted = !game.muted;
  if (e.key === ' ') useItem();
});
addEventListener('keyup', (e) => { keys[e.key.toLowerCase()] = false; });
canvas.addEventListener('pointerdown', (e) => {
  audioInit();
  const r = canvas.getBoundingClientRect();
  const x = (e.clientX - r.left) / r.width * W, y = (e.clientY - r.top) / r.height * H;
  if (game.state === 'title' || game.state === 'finish') { confirmAction(); return; }
  mouseGas = true;
  mouseSteer = x < W / 2 ? -1 : 1;
  if (y > H - 130 && x > W / 2 - 90 && x < W / 2 + 90) useItem();
});
addEventListener('pointerup', () => { mouseSteer = 0; mouseGas = false; });
function confirmAction() {
  if (game.state === 'title' || game.state === 'finish') resetRace();
}
const input = {
  get left() { return keys['arrowleft'] || keys['a'] || mouseSteer < 0; },
  get right() { return keys['arrowright'] || keys['d'] || mouseSteer > 0; },
  get up() { return keys['arrowup'] || keys['w'] || mouseGas; },
  get down() { return keys['arrowdown'] || keys['s']; },
};

// ---------- items ----------
function grantItem(place) {
  // trailing racers draw stronger items, like a good kart game should
  const pool = place <= 2 ? ['pepper', 'oil', 'oil', 'star']
    : place <= 5 ? ['pepper', 'pepper', 'comet', 'oil']
    : ['pepper', 'comet', 'comet', 'star'];
  return ITEMS.find((i) => i.id === pick(pool));
}
function useItem() {
  if (game.state !== 'race' || !game.item || game.itemRoulette > 0) return;
  const id = game.item.id; game.item = null;
  if (id === 'pepper') { game.boost = 1.6; sfx.boost(); say('TURBO PEPPER!'); }
  else if (id === 'star') { game.shield = 6; game.boost = Math.max(game.boost, 1.2); sfx.boost(); say('STAR SHIELD!'); }
  else if (id === 'oil') {
    slicks.push({ z: increase(game.position, -SEG * 2, trackLength), offset: game.playerX });
    say('OIL SLICK DROPPED!');
  } else if (id === 'comet') {
    const ahead = karts.filter((k) => k.progress > game.playerProgress)
      .sort((a, b) => a.progress - b.progress)[0];
    comets.push({ z: increase(game.position, SEG * 2, trackLength), offset: game.playerX, target: ahead || null, life: 6 });
    beep(1200, 0.3, 'sawtooth', 0.08, 600); say('COMET AWAY!');
  }
}
function say(msg) { game.message = msg; game.messageT = 1.6; }
function burst(x, y, color, n = 14) {
  for (let i = 0; i < n; i++) particles.push({
    x, y, vx: rr(-160, 160), vy: rr(-220, -40), life: rr(0.4, 0.9), color, r: rr(2, 5),
  });
}

// ---------- simulation ----------
function update(dt) {
  game.time += dt;
  if (game.messageT > 0) game.messageT -= dt;
  for (const p of particles) { p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 520 * dt; p.life -= dt; }
  particles = particles.filter((p) => p.life > 0);
  musicTick(dt);
  if (engineGain) {
    const on = (game.state === 'race' || game.state === 'countdown') && !game.muted;
    engineGain.gain.value = on ? 0.015 + (game.speed / MAX_SPEED) * 0.05 : 0;
    engineOsc.frequency.value = 55 + (game.speed / MAX_SPEED) * 165 + (game.boost > 0 ? 40 : 0);
  }
  if (game.state === 'title' || game.state === 'finish' || game.paused) return;

  if (game.state === 'countdown') {
    game.countdown -= dt;
    const c = Math.ceil(game.countdown);
    if (c !== game.lastCount && c >= 1 && c <= 3) { game.lastCount = c; sfx.count(); }
    if (game.countdown <= 0) { game.state = 'race'; sfx.go(); say('GO!'); }
    return;
  }

  game.raceTime += dt;
  const playerSeg = findSegment(increase(game.position, PLAYER_Z, trackLength));
  const speedPct = game.speed / MAX_SPEED;
  const dx = dt * 2.1 * speedPct;
  const startPos = game.position;

  // steering
  let steer = 0;
  if (game.spin > 0) { game.spin -= dt; }
  else {
    if (input.left) steer -= 1;
    if (input.right) steer += 1;
  }
  game.steerVis = lerp(game.steerVis, steer, Math.min(1, dt * 10));
  game.playerX += dx * steer;
  game.playerX -= dx * speedPct * playerSeg.curve * CENTRIFUGAL;

  // speed
  const maxNow = MAX_SPEED * (game.boost > 0 ? 1.45 : 1);
  if (game.boost > 0) game.boost -= dt;
  if (game.shield > 0) game.shield -= dt;
  if (game.itemRoulette > 0) {
    game.itemRoulette -= dt;
    if (game.itemRoulette <= 0) { game.item = grantItem(game.place); sfx.pickup(); }
  }
  if (game.spin > 0) game.speed += BRAKE * 0.7 * dt;
  else if (input.up || game.boost > 0) game.speed += ACCEL * dt * (game.boost > 0 ? 1.8 : 1);
  else if (input.down) game.speed += BRAKE * dt;
  else game.speed += DECEL * dt;
  const offroad = Math.abs(game.playerX) > 1;
  if (offroad && game.speed > OFFROAD_LIMIT) game.speed += OFFROAD_DECEL * dt;
  game.speed = clamp(game.speed, 0, maxNow);
  game.playerX = clamp(game.playerX, -2.4, 2.4);
  game.shake = offroad && game.speed > 1000 ? 3 : Math.max(0, game.shake - dt * 12);

  // collisions with roadside sprites
  for (const spr of playerSeg.sprites) {
    if (Math.abs(spr.offset) < 2.2 && overlap(game.playerX, 0.55, spr.offset, 0.5, 0.8) && game.speed > 800) {
      game.speed = Math.min(game.speed, 1200); sfx.hit(); game.shake = 6;
      burst(W / 2, H - 170, '#ffd23f', 10);
    }
  }
  // item boxes
  for (const box of playerSeg.items) {
    if (box.taken <= 0 && overlap(game.playerX, 0.6, box.offset, 0.42, 1)) {
      box.taken = 6;
      if (!game.item && game.itemRoulette <= 0) { game.itemRoulette = 0.9; say('ITEM!'); beep(700, 0.1, 'triangle', 0.12); }
      burst(W / 2, H - 240, '#7df9ff', 16);
    }
  }
  for (const box of itemRows) if (box.taken > 0) box.taken -= dt;
  // oil slicks
  for (const s of slicks) {
    if (Math.abs(((s.z - game.position + trackLength * 1.5) % trackLength) - trackLength / 2) < SEG * 0.6
        && overlap(game.playerX, 0.55, s.offset, 0.5, 0.9) && game.spin <= 0 && game.shield <= 0) {
      game.spin = 1.1; sfx.spin(); say('OIL! YOU SPUN OUT!');
    }
  }

  // advance
  game.position = increase(game.position, dt * game.speed, trackLength);
  const moved = dt * game.speed;
  game.playerProgress += moved;
  game.skyOff = increase(game.skyOff, playerSeg.curve * (game.position - startPos) / SEG * 0.0016, 1);
  game.hillOff = increase(game.hillOff, playerSeg.curve * (game.position - startPos) / SEG * 0.006, 1);

  // lap counting: crossing start line = position wrapped past 0
  const newLap = Math.floor(game.playerProgress / trackLength) + 1;
  if (newLap !== game.lap && !game.finished) {
    const lapTime = game.raceTime - game.lapStart;
    game.lastLap = lapTime; game.bestLap = Math.min(game.bestLap, lapTime);
    game.lapStart = game.raceTime; game.lap = newLap;
    if (game.lap > TOTAL_LAPS) finishRace();
    else { sfx.lap(); say(game.lap === TOTAL_LAPS ? 'FINAL LAP!' : `LAP ${game.lap}`); }
  }

  updateKarts(dt);
  updateComets(dt);

  // race place
  const ahead = karts.filter((k) => k.progress > game.playerProgress).length;
  game.place = ahead + 1;
}

function updateKarts(dt) {
  for (const k of karts) {
    if (k.finished) { k.speed = Math.max(0, k.speed - ACCEL * dt); }
    const seg = findSegment(k.z);
    // rubber-banding keeps the pack honest but beatable
    const gap = (k.progress - game.playerProgress) / SEG;
    let target = MAX_SPEED * k.skill * (1 - Math.min(0.32, Math.abs(seg.curve) * 0.045));
    if (gap > 90) target *= 0.94;
    if (gap < -90) target *= 1.045;
    if (k.boost > 0) { k.boost -= dt; target *= 1.35; }
    if (k.spin > 0) { k.spin -= dt; target = 600; }
    k.speed += clamp(target - k.speed, -BRAKE * -dt * 0.6, ACCEL * 0.75 * dt);
    k.speed = clamp(k.speed, 0, MAX_SPEED * 1.4);

    // lane choice: wander, dodge oil, chase item rows sometimes
    k.laneT -= dt;
    if (k.laneT <= 0) { k.laneT = rr(1.6, 4); k.laneTarget = rr(-0.75, 0.75); }
    for (const s of slicks) {
      const dz = ((s.z - k.z) % trackLength + trackLength) % trackLength;
      if (dz > 0 && dz < SEG * 7 && Math.abs(s.offset - k.offset) < 0.5) k.laneTarget = s.offset > 0 ? -0.7 : 0.7;
    }
    k.offset += clamp(k.laneTarget - k.offset, -dt * 0.55, dt * 0.55);
    k.wobble += dt * 7;

    // hit oil?
    for (const s of slicks) {
      const dz = Math.abs(((s.z - k.z + trackLength * 1.5) % trackLength) - trackLength / 2);
      if (dz < SEG * 0.6 && overlap(k.offset, 0.55, s.offset, 0.5, 0.9) && k.spin <= 0 && rng() < 0.75) {
        k.spin = 1.2; if (Math.abs(gap) < 40) sfx.spin();
      }
    }
    // bump the player
    const pdz = ((k.progress - game.playerProgress) % trackLength + trackLength) % trackLength;
    if ((pdz < SEG * 1.1 || pdz > trackLength - SEG * 1.1) && overlap(game.playerX, 0.6, k.offset, 0.6, 0.85)) {
      if (game.shield > 0) { k.spin = Math.max(k.spin, 1.3); sfx.hit(); }
      else if (game.speed > k.speed) { game.speed = k.speed * 0.92; sfx.hit(); game.shake = 4; }
      k.offset += (k.offset >= game.playerX ? 1 : -1) * dt * 1.4;
    }
    // AI occasionally boosts when behind
    if (!k.finished && gap < -50 && k.boost <= 0 && rng() < dt * 0.12) k.boost = 1.4;

    const adv = dt * k.speed;
    k.z = increase(k.z, adv, trackLength);
    k.progress += adv;
    k.lap = Math.floor(k.progress / trackLength) + 1;
    if (!k.finished && k.lap > TOTAL_LAPS) { k.finished = true; k.finishTime = game.raceTime; }
  }
}

function updateComets(dt) {
  for (const c of comets) {
    c.life -= dt;
    c.z = increase(c.z, dt * MAX_SPEED * 1.55, trackLength);
    if (c.target && !c.target.finished) {
      c.offset += clamp(c.target.offset - c.offset, -dt * 1.6, dt * 1.6);
      const dz = ((c.target.z - c.z) % trackLength + trackLength) % trackLength;
      if (dz < SEG * 1.2) {
        c.target.spin = 1.5; c.life = 0; sfx.hit();
        say(`COMET HIT ${c.target.name}!`);
      }
    }
  }
  comets = comets.filter((c) => c.life > 0);
}

function finishRace() {
  game.finished = true; game.finishTime = game.raceTime; game.state = 'finish';
  const rows = [{ name: 'YOU', color: '#ff4757', time: game.finishTime, you: true, progress: game.playerProgress }];
  for (const k of karts) {
    const remain = Math.max(0, TOTAL_LAPS * trackLength - k.progress);
    const est = k.finished ? k.finishTime : game.raceTime + remain / Math.max(2000, MAX_SPEED * k.skill * 0.82);
    rows.push({ name: k.name, color: k.color, time: est, you: false, progress: k.progress });
  }
  rows.sort((a, b) => a.time - b.time);
  game.results = rows;
  game.place = rows.findIndex((r) => r.you) + 1;
  sfx.fanfare();
}

// ---------- rendering ----------
function project(p, cameraX, cameraY, cameraZ) {
  p.camera.x = (p.world.x || 0) - cameraX;
  p.camera.y = p.world.y - cameraY;
  p.camera.z = p.world.z - cameraZ;
  p.screen.scale = CAM_DEPTH / Math.max(1, p.camera.z);
  p.screen.x = Math.round(W / 2 + p.screen.scale * p.camera.x * W / 2);
  p.screen.y = Math.round(H / 2 - p.screen.scale * p.camera.y * H / 2);
  p.screen.w = Math.round(p.screen.scale * ROAD_W * W / 2);
}
function poly(x1, y1, x2, y2, x3, y3, x4, y4, color) {
  ctx.fillStyle = color; ctx.beginPath();
  ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.lineTo(x3, y3); ctx.lineTo(x4, y4);
  ctx.closePath(); ctx.fill();
}
function rr2(x, y, w, h, r) {
  ctx.beginPath(); ctx.roundRect(x, y, w, h, r);
}

const PAL = {
  skyTop: '#2b1055', skyMid: '#7597de', skyLow: '#ff9a5a', sun: '#ffd76e',
  hillFar: '#5b3a8e', hillNear: '#3d2766',
  road: ['#4a4a55', '#454550'], grass: ['#2e9e5b', '#2a9153'],
  rumble: ['#f4f1ea', '#e33f4e'], lane: '#f7f3e8',
};

function drawSky() {
  const g = ctx.createLinearGradient(0, 0, 0, H * 0.62);
  g.addColorStop(0, PAL.skyTop); g.addColorStop(0.45, '#7a4a9e');
  g.addColorStop(0.78, '#e86a92'); g.addColorStop(1, PAL.skyLow);
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  // sun with retro stripes
  const sunX = W * 0.72 - game.skyOff * 300, sunY = H * 0.40, sunR = 92;
  const sg = ctx.createLinearGradient(0, sunY - sunR, 0, sunY + sunR);
  sg.addColorStop(0, '#ffe9a3'); sg.addColorStop(1, '#ff7e5f');
  ctx.fillStyle = sg; ctx.beginPath(); ctx.arc(sunX, sunY, sunR, 0, 7); ctx.fill();
  ctx.fillStyle = 'rgba(43,16,85,0.35)';
  for (let i = 0; i < 4; i++) ctx.fillRect(sunX - sunR, sunY + 18 + i * 20, sunR * 2, 4 + i * 2);
  // stars up top
  ctx.fillStyle = 'rgba(255,255,255,0.8)';
  for (let i = 0; i < 60; i++) {
    const x = ((i * 173.3) % W + W - game.skyOff * 120) % W, y = (i * 97.7) % (H * 0.3);
    ctx.fillRect(x, y, 2, 2);
  }
  drawHills(PAL.hillFar, H * 0.52, 66, game.skyOff * 900, 11);
  drawHills(PAL.hillNear, H * 0.58, 44, game.hillOff * 1600, 23);
}
function drawHills(color, baseY, amp, off, seedMul) {
  ctx.fillStyle = color; ctx.beginPath(); ctx.moveTo(0, baseY + amp);
  for (let x = 0; x <= W; x += 16) {
    const t = (x + off) / W;
    const y = baseY - Math.abs(Math.sin(t * seedMul) * amp) - Math.sin(t * seedMul * 2.7) * amp * 0.35;
    ctx.lineTo(x, y);
  }
  ctx.lineTo(W, baseY + amp + 4); ctx.lineTo(0, baseY + amp + 4); ctx.closePath(); ctx.fill();
}

function drawSegment(seg) {
  const p1 = seg.p1.screen, p2 = seg.p2.screen, c = seg.color;
  ctx.fillStyle = PAL.grass[c]; ctx.fillRect(0, p2.y, W, p1.y - p2.y);
  const r1 = p1.w / 7, r2 = p2.w / 7;
  poly(p1.x - p1.w - r1, p1.y, p1.x - p1.w, p1.y, p2.x - p2.w, p2.y, p2.x - p2.w - r2, p2.y, PAL.rumble[c]);
  poly(p1.x + p1.w + r1, p1.y, p1.x + p1.w, p1.y, p2.x + p2.w, p2.y, p2.x + p2.w + r2, p2.y, PAL.rumble[c]);
  poly(p1.x - p1.w, p1.y, p1.x + p1.w, p1.y, p2.x + p2.w, p2.y, p2.x - p2.w, p2.y, PAL.road[c]);
  if (c === 0) {
    const lw1 = p1.w * 0.018, lw2 = p2.w * 0.018;
    for (const f of [-1 / 3, 1 / 3]) {
      poly(p1.x + p1.w * f - lw1, p1.y, p1.x + p1.w * f + lw1, p1.y,
           p2.x + p2.w * f + lw2, p2.y, p2.x + p2.w * f - lw2, p2.y, PAL.lane);
    }
  }
  // start/finish checker strip on segment 2
  if (seg.index === 2 || seg.index === 3) {
    const cols = 12;
    for (let i = 0; i < cols; i++) {
      const f1 = -1 + (2 * i) / cols, f2 = -1 + (2 * (i + 1)) / cols;
      poly(p1.x + p1.w * f1, p1.y, p1.x + p1.w * f2, p1.y, p2.x + p2.w * f2, p2.y, p2.x + p2.w * f1, p2.y,
        (i + seg.index) % 2 ? '#15151c' : '#f7f3e8');
    }
  }
  if (seg.fog > 0) {
    ctx.fillStyle = `rgba(255,154,90,${seg.fog * 0.55})`;
    ctx.fillRect(0, p2.y, W, p1.y - p2.y);
  }
}

// vector sprite painters, drawn with origin at ground centre, unit = kart height-ish
function drawPalm(s) {
  ctx.strokeStyle = '#7a4a2b'; ctx.lineWidth = 0.09 * s; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(0, 0); ctx.quadraticCurveTo(0.12 * s, -0.6 * s, 0.3 * s, -1.05 * s); ctx.stroke();
  ctx.strokeStyle = '#1f9e57'; ctx.lineWidth = 0.07 * s;
  for (let i = 0; i < 6; i++) {
    const a = -0.4 - i * 0.5;
    ctx.beginPath(); ctx.moveTo(0.3 * s, -1.05 * s);
    ctx.quadraticCurveTo((0.3 + Math.cos(a) * 0.55) * s, (-1.05 + Math.sin(a) * 0.4 - 0.18) * s,
      (0.3 + Math.cos(a) * 0.85) * s, (-0.95 + Math.sin(a) * 0.55) * s);
    ctx.stroke();
  }
  ctx.fillStyle = '#8a5a2b';
  ctx.beginPath(); ctx.arc(0.24 * s, -0.98 * s, 0.07 * s, 0, 7); ctx.arc(0.38 * s, -0.96 * s, 0.07 * s, 0, 7); ctx.fill();
}
function drawSprite(kind, s, text) {
  if (kind === 'palm') drawPalm(s);
  else if (kind === 'rock') {
    ctx.fillStyle = '#6d6d7d';
    ctx.beginPath(); ctx.moveTo(-0.5 * s, 0); ctx.lineTo(-0.3 * s, -0.45 * s); ctx.lineTo(0.1 * s, -0.6 * s);
    ctx.lineTo(0.45 * s, -0.3 * s); ctx.lineTo(0.55 * s, 0); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#8b8b9c';
    ctx.beginPath(); ctx.moveTo(-0.3 * s, -0.45 * s); ctx.lineTo(0.1 * s, -0.6 * s); ctx.lineTo(0.2 * s, -0.2 * s);
    ctx.lineTo(-0.15 * s, -0.15 * s); ctx.closePath(); ctx.fill();
  } else if (kind === 'lamp') {
    ctx.strokeStyle = '#2c2c38'; ctx.lineWidth = 0.06 * s;
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, -1.5 * s); ctx.lineTo(0.35 * s, -1.5 * s); ctx.stroke();
    ctx.fillStyle = '#ffe9a3'; ctx.beginPath(); ctx.arc(0.4 * s, -1.48 * s, 0.11 * s, 0, 7); ctx.fill();
    ctx.fillStyle = 'rgba(255,233,163,0.25)'; ctx.beginPath(); ctx.arc(0.4 * s, -1.48 * s, 0.3 * s, 0, 7); ctx.fill();
  } else if (kind === 'sign') {
    ctx.fillStyle = '#5a3a22'; ctx.fillRect(-0.05 * s, -0.8 * s, 0.1 * s, 0.8 * s);
    ctx.fillStyle = '#173a5e'; rr2(-0.85 * s, -1.35 * s, 1.7 * s, 0.6 * s, 0.08 * s); ctx.fill();
    ctx.strokeStyle = '#ffd23f'; ctx.lineWidth = 0.045 * s; ctx.stroke();
    ctx.fillStyle = '#fff'; ctx.font = `bold ${0.34 * s}px system-ui, sans-serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(text || 'SUNSET GP', 0, -1.04 * s);
  } else if (kind === 'stand') {
    ctx.fillStyle = '#3a2a5e'; ctx.fillRect(-1.6 * s, -0.9 * s, 3.2 * s, 0.9 * s);
    ctx.fillStyle = '#ff5f8f'; ctx.fillRect(-1.7 * s, -1.15 * s, 3.4 * s, 0.28 * s);
    const cols = ['#ffd23f', '#7df9ff', '#ff7a3f', '#b06ee8', '#3fd68f', '#f7f3e8'];
    for (let r = 0; r < 4; r++) for (let i = 0; i < 22; i++) {
      ctx.fillStyle = cols[(i * 7 + r * 3) % cols.length];
      ctx.beginPath(); ctx.arc((-1.45 + i * 0.135) * s, (-0.78 + r * 0.19) * s, 0.05 * s, 0, 7); ctx.fill();
    }
  } else if (kind === 'banner') {
    ctx.fillStyle = '#2c2c38'; ctx.fillRect(-0.04 * s, -1.9 * s, 0.08 * s, 1.9 * s);
    ctx.fillStyle = '#e33f4e';
    ctx.beginPath(); ctx.moveTo(0, -1.9 * s); ctx.lineTo(1.15 * s, -1.68 * s); ctx.lineTo(0, -1.45 * s); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.font = `bold ${0.3 * s}px system-ui, sans-serif`;
    ctx.textAlign = 'left'; ctx.fillText('GP', 0.12 * s, -1.6 * s);
  }
}

function drawKart(x, y, s, color, suit, steer = 0, spinA = 0, name = '') {
  // s = kart width in px; origin at ground centre under the kart
  ctx.save(); ctx.translate(x, y); ctx.rotate(spinA);
  const w = s, h = s * 0.62;
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.beginPath(); ctx.ellipse(0, -h * 0.02, w * 0.55, h * 0.13, 0, 0, 7); ctx.fill();
  // rear wheels
  ctx.fillStyle = '#17171f';
  for (const f of [-0.46, 0.46]) { rr2(f * w - w * 0.11, -h * 0.42, w * 0.22, h * 0.42, w * 0.06); ctx.fill(); }
  ctx.fillStyle = '#3c3c4c';
  for (const f of [-0.46, 0.46]) { ctx.beginPath(); ctx.arc(f * w, -h * 0.21, w * 0.055, 0, 7); ctx.fill(); }
  // body
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(-w * 0.42, -h * 0.08); ctx.lineTo(-w * 0.40, -h * 0.52);
  ctx.quadraticCurveTo(-w * 0.38, -h * 0.68, -w * 0.18, -h * 0.70);
  ctx.lineTo(w * 0.18, -h * 0.70);
  ctx.quadraticCurveTo(w * 0.38, -h * 0.68, w * 0.40, -h * 0.52);
  ctx.lineTo(w * 0.42, -h * 0.08); ctx.closePath(); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.28)';
  ctx.fillRect(-w * 0.40, -h * 0.52, w * 0.80, h * 0.09);
  // exhausts + spoiler
  ctx.fillStyle = '#22222e';
  ctx.fillRect(-w * 0.30, -h * 0.20, w * 0.13, h * 0.11);
  ctx.fillRect(w * 0.17, -h * 0.20, w * 0.13, h * 0.11);
  ctx.fillStyle = suit; ctx.fillRect(-w * 0.39, -h * 0.94, w * 0.78, h * 0.10);
  ctx.fillRect(-w * 0.08, -h * 0.86, w * 0.16, h * 0.18);
  // driver: suit torso, arms to wheel, helmet
  ctx.fillStyle = suit;
  ctx.beginPath(); ctx.ellipse(steer * w * 0.03, -h * 0.78, w * 0.21, h * 0.26, 0, 0, 7); ctx.fill();
  ctx.strokeStyle = suit; ctx.lineWidth = w * 0.085; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(-w * 0.17, -h * 0.82); ctx.lineTo(-w * 0.13 + steer * w * 0.05, -h * 0.64); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(w * 0.17, -h * 0.82); ctx.lineTo(w * 0.13 + steer * w * 0.05, -h * 0.64); ctx.stroke();
  ctx.fillStyle = color;
  ctx.beginPath(); ctx.arc(steer * w * 0.04, -h * 1.12, w * 0.185, 0, 7); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.beginPath(); ctx.arc(steer * w * 0.04, -h * 1.12, w * 0.185, Math.PI * 1.15, Math.PI * 1.75);
  ctx.lineTo(steer * w * 0.04, -h * 1.12); ctx.fill();
  ctx.fillStyle = '#1b2a4a';
  rr2(-w * 0.15 + steer * w * 0.04, -h * 1.17, w * 0.30, h * 0.13, w * 0.05); ctx.fill();
  ctx.restore();
  if (name && s > 46) {
    ctx.font = `bold ${Math.max(11, s * 0.16)}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(10,6,24,0.55)';
    const tw = ctx.measureText(name).width + 12;
    rr2(x - tw / 2, y - s * 0.62 - Math.max(16, s * 0.24), tw, Math.max(16, s * 0.24), 6); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.textBaseline = 'middle';
    ctx.fillText(name, x, y - s * 0.62 - Math.max(16, s * 0.24) / 2 + 1);
  }
}

function drawItemBox(x, y, s, t) {
  const bob = Math.sin(t * 4 + x * 0.01) * s * 0.08;
  ctx.save(); ctx.translate(x, y - s * 0.55 + bob); ctx.rotate(Math.sin(t * 2.4) * 0.14);
  const g = ctx.createLinearGradient(-s / 2, -s / 2, s / 2, s / 2);
  g.addColorStop(0, '#7df9ff'); g.addColorStop(0.5, '#4fb3ff'); g.addColorStop(1, '#b06ee8');
  ctx.fillStyle = g; rr2(-s / 2, -s / 2, s, s, s * 0.16); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.9)'; ctx.lineWidth = Math.max(2, s * 0.05); ctx.stroke();
  ctx.fillStyle = '#fff'; ctx.font = `900 ${s * 0.72}px system-ui, sans-serif`;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('?', 0, s * 0.04);
  ctx.restore();
  ctx.fillStyle = 'rgba(125,249,255,0.30)';
  ctx.beginPath(); ctx.ellipse(x, y, s * 0.55, s * 0.14, 0, 0, 7); ctx.fill();
}

function render() {
  ctx.save();
  if (game.shake > 0) ctx.translate(rr(-game.shake, game.shake), rr(-game.shake, game.shake) * 0.6);
  drawSky();

  const baseSeg = findSegment(game.position);
  const basePct = pctRemaining(game.position, SEG);
  const playerSeg = findSegment(increase(game.position, PLAYER_Z, trackLength));
  const playerPct = pctRemaining(increase(game.position, PLAYER_Z, trackLength), SEG);
  const playerY = lerp(playerSeg.p1.world.y, playerSeg.p2.world.y, playerPct);
  let maxY = H, x = 0, dx = -(baseSeg.curve * basePct);

  // place AI karts + slicks + comets into segments for this frame
  for (const seg of segments) { seg.karts.length = 0; }
  for (const k of karts) findSegment(k.z).karts.push(k);

  for (let n = 0; n < DRAW; n++) {
    const seg = segments[(baseSeg.index + n) % segments.length];
    seg.looped = seg.index < baseSeg.index;
    seg.fog = 1 - expFog(n / DRAW, FOG);
    seg.clip = maxY;
    const camZ = game.position - (seg.looped ? trackLength : 0);
    project(seg.p1, game.playerX * ROAD_W - x, playerY + CAM_H, camZ);
    project(seg.p2, game.playerX * ROAD_W - x - dx, playerY + CAM_H, camZ);
    x += dx; dx += seg.curve;
    if (seg.p1.camera.z <= CAM_DEPTH || seg.p2.screen.y >= seg.p1.screen.y || seg.p2.screen.y >= maxY) continue;
    drawSegment(seg);
    maxY = seg.p1.screen.y;
  }

  // sprites / items / karts, far to near
  for (let n = DRAW - 1; n > 0; n--) {
    const seg = segments[(baseSeg.index + n) % segments.length];
    const scale = seg.p1.screen.scale;
    const clipY = seg.clip;
    const drawClipped = (fn) => {
      ctx.save(); ctx.beginPath(); ctx.rect(0, 0, W, clipY); ctx.clip(); fn(); ctx.restore();
    };
    for (const spr of seg.sprites) {
      const sx = seg.p1.screen.x + scale * spr.offset * ROAD_W * W / 2;
      const sy = seg.p1.screen.y;
      const size = scale * W * 330 * (spr.s || 1);
      if (size < 4 || sx < -size * 2 || sx > W + size * 2) continue;
      drawClipped(() => { ctx.save(); ctx.translate(sx, sy); drawSprite(spr.kind, size, spr.text); ctx.restore(); });
    }
    for (const box of seg.items) {
      if (box.taken > 0) continue;
      const sx = seg.p1.screen.x + scale * box.offset * ROAD_W * W / 2;
      const size = scale * W * 135;
      if (size < 5) continue;
      drawClipped(() => drawItemBox(sx, seg.p1.screen.y, size, game.time));
    }
    for (const s of slicks) {
      if (findSegment(s.z) !== seg) continue;
      const sx = seg.p1.screen.x + scale * s.offset * ROAD_W * W / 2;
      const size = scale * W * 160;
      if (size < 5) continue;
      drawClipped(() => {
        ctx.fillStyle = 'rgba(18,14,28,0.88)';
        ctx.beginPath(); ctx.ellipse(sx, seg.p1.screen.y, size * 0.6, size * 0.16, 0, 0, 7); ctx.fill();
        ctx.fillStyle = 'rgba(125,249,255,0.35)';
        ctx.beginPath(); ctx.ellipse(sx - size * 0.15, seg.p1.screen.y - size * 0.03, size * 0.2, size * 0.05, 0, 0, 7); ctx.fill();
      });
    }
    for (const c of comets) {
      if (findSegment(c.z) !== seg) continue;
      const sx = seg.p1.screen.x + scale * c.offset * ROAD_W * W / 2;
      const size = Math.max(10, scale * W * 120);
      drawClipped(() => {
        ctx.fillStyle = '#ff9a3f'; ctx.beginPath(); ctx.arc(sx, seg.p1.screen.y - size * 0.5, size * 0.32, 0, 7); ctx.fill();
        ctx.fillStyle = '#ffe9a3'; ctx.beginPath(); ctx.arc(sx, seg.p1.screen.y - size * 0.5, size * 0.18, 0, 7); ctx.fill();
        ctx.strokeStyle = 'rgba(255,154,63,0.7)'; ctx.lineWidth = size * 0.14; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(sx, seg.p1.screen.y - size * 0.5); ctx.lineTo(sx, seg.p1.screen.y + size * 0.7); ctx.stroke();
      });
    }
    for (const k of seg.karts) {
      const pct = pctRemaining(k.z, SEG);
      const kx = lerp(seg.p1.screen.x, seg.p2.screen.x, pct)
        + scale * k.offset * ROAD_W * W / 2;
      const ky = lerp(seg.p1.screen.y, seg.p2.screen.y, pct);
      const size = scale * W * 232;
      if (size < 6) continue;
      const spinA = k.spin > 0 ? Math.sin(game.time * 22) * 0.7 : Math.sin(k.wobble) * 0.02;
      drawClipped(() => drawKart(kx, ky, size, k.color, k.suit, 0, spinA, k.name));
      if (k.boost > 0) drawClipped(() => flame(kx, ky, size));
    }
  }

  // player kart
  const bounce = game.speed > 500 ? Math.sin(game.time * 31) * 2.2 * (game.speed / MAX_SPEED) : 0;
  const px = W / 2, py = H - 26 + bounce;
  if (game.boost > 0) flame(px, py, 250);
  const spinA = game.spin > 0 ? Math.sin(game.time * 24) * 0.8 : game.steerVis * 0.06;
  drawKart(px, py, 252, '#ff4757', '#173a5e', game.steerVis, spinA, '');
  if (game.shield > 0) {
    ctx.strokeStyle = `rgba(255,210,63,${0.55 + Math.sin(game.time * 8) * 0.25})`;
    ctx.lineWidth = 5;
    ctx.beginPath(); ctx.ellipse(px, py - 82, 152, 104, 0, 0, 7); ctx.stroke();
    ctx.fillStyle = '#ffd23f'; ctx.font = '28px system-ui'; ctx.textAlign = 'center';
    ctx.fillText('★', px, py - 196);
  }
  for (const p of particles) {
    ctx.globalAlpha = clamp(p.life * 1.6, 0, 1);
    ctx.fillStyle = p.color; ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, 7); ctx.fill();
  }
  ctx.globalAlpha = 1;
  // speed lines
  if (game.boost > 0) {
    ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.lineWidth = 3; ctx.lineCap = 'round';
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2 + game.time * 2;
      const r1 = 330 + (i * 53) % 160, r2 = r1 + 90;
      ctx.beginPath();
      ctx.moveTo(W / 2 + Math.cos(a) * r1, H / 2 + Math.sin(a) * r1 * 0.62);
      ctx.lineTo(W / 2 + Math.cos(a) * r2, H / 2 + Math.sin(a) * r2 * 0.62);
      ctx.stroke();
    }
  }
  ctx.restore();
  drawHUD();
}
function flame(x, y, s) {
  const f = 0.8 + Math.sin(game.time * 40) * 0.25;
  for (const off of [-0.24, 0.24]) {
    const fx = x + off * s, fy = y - s * 0.10;
    const g = ctx.createLinearGradient(fx, fy, fx, fy + s * 0.42 * f);
    g.addColorStop(0, '#7df9ff'); g.addColorStop(0.4, '#ff9a3f'); g.addColorStop(1, 'rgba(255,71,87,0)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.moveTo(fx - s * 0.07, fy); ctx.lineTo(fx + s * 0.07, fy);
    ctx.lineTo(fx, fy + s * 0.42 * f); ctx.closePath(); ctx.fill();
  }
}

function panel(x, y, w, h) {
  ctx.fillStyle = 'rgba(16,8,34,0.62)'; rr2(x, y, w, h, 14); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.22)'; ctx.lineWidth = 1.5; ctx.stroke();
}
function text(str, x, y, size, color = '#fff', align = 'left', weight = 800) {
  ctx.font = `${weight} ${size}px system-ui, sans-serif`;
  ctx.textAlign = align; ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(10,6,24,0.65)'; ctx.fillText(str, x + 2, y + 2);
  ctx.fillStyle = color; ctx.fillText(str, x, y);
}

function drawHUD() {
  if (game.state === 'title') return drawTitle();
  // lap + place (top left)
  panel(22, 20, 252, 104);
  text(`LAP ${Math.min(game.lap, TOTAL_LAPS)}/${TOTAL_LAPS}`, 42, 52, 40, '#ffd23f');
  text(ORD[game.place - 1] + '  of 8', 42, 96, 27);
  // times (top right)
  panel(W - 292, 20, 270, 104);
  text(`TIME  ${fmtTime(game.raceTime)}`, W - 42, 46, 25, '#fff', 'right');
  text(`LAST  ${fmtTime(game.lastLap)}`, W - 42, 78, 21, '#cfd6ff', 'right', 600);
  text(`BEST  ${fmtTime(game.bestLap)}`, W - 42, 106, 21, '#7df9ff', 'right', 600);
  // item slot (bottom left)
  panel(22, H - 132, 110, 110);
  if (game.itemRoulette > 0) {
    const it = ITEMS[Math.floor(game.time * 14) % ITEMS.length];
    text(it.icon, 77, H - 84, 52, '#fff', 'center');
    text('...', 77, H - 40, 20, '#cfd6ff', 'center');
  } else if (game.item) {
    text(game.item.icon, 77, H - 92, 52, '#fff', 'center');
    text(game.item.label, 77, H - 44, 15, '#ffd23f', 'center');
    text('SPACE', 77, H - 24, 13, '#cfd6ff', 'center', 600);
  } else {
    text('?', 77, H - 84, 48, 'rgba(255,255,255,0.35)', 'center');
    text('NO ITEM', 77, H - 40, 15, 'rgba(255,255,255,0.5)', 'center');
  }
  // speedometer (bottom right)
  const kmh = Math.round(game.speed / MAX_SPEED * 148);
  panel(W - 232, H - 132, 210, 110);
  text(String(kmh), W - 92, H - 84, 58, game.boost > 0 ? '#ff9a3f' : '#fff', 'right');
  text('km/h', W - 44, H - 62, 20, '#cfd6ff', 'right', 600);
  ctx.fillStyle = 'rgba(255,255,255,0.18)'; rr2(W - 212, H - 42, 170, 12, 6); ctx.fill();
  ctx.fillStyle = game.boost > 0 ? '#ff9a3f' : '#3fd68f';
  rr2(W - 212, H - 42, 170 * clamp(game.speed / (MAX_SPEED * 1.45), 0, 1), 12, 6); ctx.fill();
  drawMinimap();
  if (game.messageT > 0 && game.state === 'race') {
    const a = clamp(game.messageT, 0, 1);
    ctx.globalAlpha = a;
    text(game.message, W / 2, 150, 46, '#ffd23f', 'center', 900);
    ctx.globalAlpha = 1;
  }
  if (game.state === 'countdown') drawCountdown();
  if (game.paused) {
    ctx.fillStyle = 'rgba(10,6,24,0.55)'; ctx.fillRect(0, 0, W, H);
    text('PAUSED', W / 2, H / 2 - 20, 64, '#fff', 'center', 900);
    text('P to resume · R to restart', W / 2, H / 2 + 36, 24, '#cfd6ff', 'center', 600);
  }
  if (game.state === 'finish') drawFinish();
}
function drawMinimap() {
  // progress bar with every racer as a dot
  const x0 = 330, x1 = W - 330, y = 44;
  panel(x0 - 16, 20, x1 - x0 + 32, 52);
  ctx.strokeStyle = 'rgba(255,255,255,0.4)'; ctx.lineWidth = 4; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(x0, y); ctx.lineTo(x1, y); ctx.stroke();
  for (let l = 1; l < TOTAL_LAPS; l++) {
    const x = x0 + (x1 - x0) * l / TOTAL_LAPS;
    ctx.strokeStyle = 'rgba(255,255,255,0.55)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(x, y - 9); ctx.lineTo(x, y + 9); ctx.stroke();
  }
  text('🏁', x1 + 4, y, 20, '#fff', 'left');
  const total = TOTAL_LAPS * trackLength;
  for (const k of karts) {
    const x = x0 + (x1 - x0) * clamp(k.progress / total, 0, 1);
    ctx.fillStyle = k.color; ctx.beginPath(); ctx.arc(x, y, 7, 0, 7); ctx.fill();
    ctx.strokeStyle = '#14101f'; ctx.lineWidth = 2; ctx.stroke();
  }
  const px = x0 + (x1 - x0) * clamp(game.playerProgress / total, 0, 1);
  ctx.fillStyle = '#ff4757'; ctx.beginPath(); ctx.arc(px, y, 10, 0, 7); ctx.fill();
  ctx.strokeStyle = '#fff'; ctx.lineWidth = 3; ctx.stroke();
}
function drawCountdown() {
  const c = Math.ceil(game.countdown);
  // starting lights
  panel(W / 2 - 130, 96, 260, 84);
  for (let i = 0; i < 3; i++) {
    ctx.fillStyle = (3 - c) > i || game.countdown <= 0.6 ? '#e33f4e' : '#3a2a4a';
    ctx.beginPath(); ctx.arc(W / 2 - 72 + i * 72, 138, 27, 0, 7); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.5)'; ctx.lineWidth = 3; ctx.stroke();
  }
  if (c >= 1 && c <= 3) text(String(c), W / 2, 268, 110, '#ffd23f', 'center', 900);
  text('ON THE GRID — get ready!', W / 2, 216, 26, '#fff', 'center');
}
function drawTitle() {
  ctx.fillStyle = 'rgba(16,8,34,0.28)'; ctx.fillRect(0, 0, W, H);
  text('SUNSET', W / 2, 128, 104, '#ffd23f', 'center', 900);
  text('KART GP', W / 2, 228, 104, '#ff5f8f', 'center', 900);
  text('3 laps · 8 racers · item boxes · first across the line wins', W / 2, 302, 27, '#fff', 'center', 600);
  panel(W / 2 - 330, 336, 660, 150);
  text('↑ / W  accelerate      ↓ / S  brake', W / 2, 372, 25, '#fff', 'center', 600);
  text('← → / A D  steer        SPACE  use item', W / 2, 410, 25, '#fff', 'center', 600);
  text('🌶 Turbo Pepper   🛢 Oil Slick   ☄ Comet   ★ Star Shield', W / 2, 452, 24, '#7df9ff', 'center', 700);
  const pulse = 1 + Math.sin(game.time * 4) * 0.03;
  ctx.save(); ctx.translate(W / 2, 566); ctx.scale(pulse, pulse);
  ctx.fillStyle = '#e33f4e'; rr2(-210, -38, 420, 76, 38); ctx.fill();
  ctx.strokeStyle = '#fff'; ctx.lineWidth = 3; ctx.stroke();
  text('▶  START RACE', 0, 2, 36, '#fff', 'center', 900);
  ctx.restore();
  text('Enter or click to race · P pause · R restart · M mute', W / 2, 648, 20, '#cfd6ff', 'center', 500);
}
function drawFinish() {
  ctx.fillStyle = 'rgba(16,8,34,0.45)'; ctx.fillRect(0, 0, W, H);
  const win = game.place === 1;
  text(win ? '🏆 YOU WIN!' : `FINISHED ${ORD[game.place - 1]}`, W / 2, 108, 72, win ? '#ffd23f' : '#fff', 'center', 900);
  text(win ? 'First across the line — Sunset Kart GP champion!' : 'So close — grab a Turbo Pepper and run it back!',
    W / 2, 162, 25, '#cfd6ff', 'center', 600);
  panel(W / 2 - 300, 196, 600, 8 * 46 + 24);
  game.results.forEach((r, i) => {
    const y = 196 + 36 + i * 46;
    if (r.you) { ctx.fillStyle = 'rgba(255,210,63,0.22)'; rr2(W / 2 - 284, y - 21, 568, 42, 10); ctx.fill(); }
    text(ORD[i], W / 2 - 252, y, 26, i === 0 ? '#ffd23f' : '#cfd6ff', 'left', 900);
    ctx.fillStyle = r.color; ctx.beginPath(); ctx.arc(W / 2 - 168, y, 13, 0, 7); ctx.fill();
    ctx.strokeStyle = '#14101f'; ctx.lineWidth = 2; ctx.stroke();
    text(r.name, W / 2 - 140, y, 27, r.you ? '#ffd23f' : '#fff', 'left');
    text(fmtTime(r.time), W / 2 + 252, y, 26, '#fff', 'right', 700);
  });
  text(`Best lap ${fmtTime(game.bestLap)}   ·   Enter / click to race again`, W / 2, 196 + 8 * 46 + 58, 24, '#7df9ff', 'center', 700);
}

// ---------- main loop ----------
let lastTs = 0;
function frame(ts) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, lastTs ? (ts - lastTs) / 1000 : 0.016);
  lastTs = ts;
  // fixed-step physics for stable handling
  let remain = dt;
  while (remain > 0) { const step = Math.min(remain, 1 / 60); update(step); remain -= step; }
  render();
}

// ---------- screenshot staging (?shot=grid|race|item|finish) ----------
// Each scene plays the real simulation forward with an autopilot, so the frame is
// exactly what a played race looks like; the seed makes it reproducible.
const auto = { on: false };
function autopilotStep(dt) {
  const seg = findSegment(increase(game.position, PLAYER_Z + SEG * 6, trackLength));
  // aim for the nearest item box ahead, else hold a racing line against the curve
  let target = clamp(seg.curve * 0.09, -0.55, 0.55);
  for (let n = 4; n < 46; n++) {
    const s = segments[(seg.index + n) % segments.length];
    const box = s.items.find((b) => b.taken <= 0);
    if (box && !game.item && game.itemRoulette <= 0) { target = box.offset; break; }
  }
  keys['arrowup'] = true;
  keys['arrowleft'] = game.playerX > target + 0.06;
  keys['arrowright'] = game.playerX < target - 0.06;
  keys['arrowdown'] = Math.abs(seg.curve) >= 4 && game.speed > MAX_SPEED * 0.88;
  if (Math.abs(game.playerX) > 0.85) target = 0;
  if (game.item && game.itemRoulette <= 0 && game.state === 'race') {
    const id = game.item.id;
    const rivalNear = karts.some((k) => Math.abs(k.progress - game.playerProgress) < SEG * 26);
    if (id === 'pepper' || id === 'star' || (id === 'comet' && rivalNear) || (id === 'oil' && rivalNear)) useItem();
  }
  update(dt);
}
function stageShot(name) {
  auto.on = true;
  resetRace();
  const dt = 1 / 30;
  if (name === 'grid') {
    game.countdown = 2.4; // lights lit, karts on the grid
    for (let i = 0; i < 20; i++) update(dt);
    render();
    return;
  }
  // run the countdown out, then race
  let guard = 0;
  const want = name === 'finish' ? 60 * 30 * 6 : name === 'item' ? 30 * 55 : 30 * 26;
  while (guard++ < want) {
    autopilotStep(dt);
    if (name === 'finish' && game.state === 'finish') break;
    if (name === 'item' && game.raceTime > 14 && game.item && game.place >= 2 && game.place <= 6) break;
  }
  keys['arrowup'] = keys['arrowleft'] = keys['arrowright'] = keys['arrowdown'] = false;
  if (name === 'race') say('LAP ' + Math.min(game.lap, TOTAL_LAPS) + ' — ' + ORD[game.place - 1] + '!');
  render();
}

buildTrack();
const shot = params.get('shot');
if (shot) stageShot(shot);
else requestAnimationFrame(frame);
