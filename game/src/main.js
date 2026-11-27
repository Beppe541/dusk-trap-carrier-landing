// Coming Home — Dusk Carrier Landing.
//
// An original offline browser flight game. You fly the A-17 "Kestrel", a fictional
// WWII-era naval propeller fighter of VF-9, on final approach to the fictional carrier
// "Dawnbreaker": thread the glowing approach gates, fly the glide slope, and trap an
// arrestor wire on the pitching deck.
//
// Ceritanya: setelah peperangan panjang yang melelahkan, pada akhirnya sudah
// sampai waktunya untuk pulang. Ini adalah misi terakhir untuk menjemput
// kebebasan, menuju keluarga yang menanti di rumah.
//
// Feature outline:
// - A mission menu on the start screen: three selectable missions, each with
//   its own title. Mission 1 — Clear Approach: a clean dusk approach to learn
//   the trap. Mission 2 — Engine Trouble: the engine sputters and loses
//   thrust, so every approach becomes energy management — nurse the throttle,
//   glide, and mind the stall. Mission 3 — Battle Damage: a holed, smoking,
//   sluggish aircraft with asymmetric controls and a leaking fuel tank on a
//   countdown — bring her home.
// - Five outcomes: trap (catch a wire), bolter (touch down, miss the wires, fly off),
//   wave-off (abort the approach), ditch (break up in the sea spray), and crash
//   (break apart on deck with flying debris, sparks, and a damage readout).
// - LSO landing grades: every trap is graded OK / FAIR / NO GRADE from the wire
//   caught, centreline error, speed, and sink rate, shown on the trap banner
//   and the end panel.
// - Software-rendered 3D on Canvas2D at dusk: switchable chase and cockpit
//   views (C toggles), indigo-to-amber
//   sky with a low sun and its reflection path on the sea, a low-poly carrier
//   with a lit flight deck, deck crew in coloured jerseys, parked aircraft,
//   tire-skid streaks, island superstructure, a foam wake, subtle glide-path
//   gate markers, and a vintage WWII HUD (ALT / SPEED / HDG, cream-dial
//   gauges with operating arcs, throttle, meatball glide-slope indicator,
//   warnings). Traps bend the caught wire around the tailhook in a burst of
//   tire smoke, with the aircraft's shadow cast on the deck.
// - Controls: 1/2/3 or click to choose a mission, Arrows/WASD or mouse to
//   steer, Shift/Ctrl or wheel for throttle, C cockpit/chase view, P pause,
//   R restart the mission, M back to the mission menu, Enter for the next
//   mission after a trap.
// - Deterministic scenes for screenshots: ?shot=start|play|engine|trap|end with
//   &seed=N stages that scene, paints it twice, and sets window.__shotReady.
//
// Canvas only, no assets, no network. ?seed=N fixes the scenery.

const W = 1280;
const H = 720;
const HORIZON = 308;
const DECK_ALT = 18; // carrier deck height above the sea, metres
const DECK_LEN = 260;
const DECK_W = 46;
const GLIDE = 0.061; // ~3.5 degree glide slope
const START_DIST = 2400;
const STEP = 1 / 60;
const BEST_KEY = 'dusk-trap.best';
const FONT = '"Segoe UI", Arial, sans-serif';
const FONT_H = '"Arial Narrow", "Liberation Sans Narrow", system-ui, sans-serif'; // condensed stencil-style headings

const GATES = [
  { dist: 1700, x: -14, altOff: 6, r: 42 },
  { dist: 1050, x: 10, altOff: -4, r: 38 },
  { dist: 150, x: 0, altOff: 2, r: 30 },
];

const MISSIONS = [
  null,
  { name: 'CLEAR APPROACH', title: 'Clear Approach', desc: 'Clean dusk approach — learn the trap.', mult: 1 },
  { name: 'ENGINE TROUBLE', title: 'Engine Trouble', desc: 'Sputtering engine — manage your energy.', mult: 1.5 },
  { name: 'BATTLE DAMAGE', title: 'Battle Damage', desc: 'Holed, smoking, sluggish — bring her home.', mult: 2 },
];

// Mission menu geometry (1280×720 stage), shared by drawing and hit-testing.
const MENU = { x: 330, y: 48, w: 620, h: 512, rowX: 360, rowW: 560, rowH: 58, rowY: 246, rowGap: 10 };
const missionRowY = (i) => MENU.rowY + (i - 1) * (MENU.rowH + MENU.rowGap);

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const lerp = (a, b, t) => a + (b - a) * t;
const idealAlt = (dist) => DECK_ALT + Math.max(0, dist) * GLIDE;

function createState(seed) {
  const rng = mulberry32(seed);
  const clouds = [];
  for (let i = 0; i < 26; i += 1) {
    clouds.push({ x: rng() * W, y: 30 + rng() * 210, w: 120 + rng() * 320, a: 0.10 + rng() * 0.22, layer: rng() });
  }
  const stars = [];
  for (let i = 0; i < 90; i += 1) stars.push({ x: rng() * W, y: rng() * 190, r: 0.6 + rng() * 1.3, a: 0.25 + rng() * 0.6 });
  return {
    rng, clouds, stars,
    screen: 'title', // title | play | paused | end
    view: 'chase', // chase | cockpit (C toggles during play)
    level: 1, traps: 0,
    selected: 1, hover: 0, // mission menu selection
    score: 0, best: 0,
    time: 0,
    plane: null,
    gates: [],
    particles: [],
    debris: [],
    damage: [],
    crashWater: false,
    outcome: null, // { kind, title, detail, points }
    phase: 'approach', // approach | trap | bolter | crash
    phaseT: 0,
    fuel: 100,
    thrust: 1,
    sputter: false,
    message: '',
    messageT: 0,
  };
}

function resetApproach(s, level) {
  s.level = level;
  s.time = 0;
  s.phase = 'approach';
  s.phaseT = 0;
  s.outcome = null;
  s.fuel = level === 3 ? 100 : 100;
  s.thrust = 1;
  s.sputter = false;
  s.message = level === 1 ? 'FINAL APPROACH — CALL THE BALL' : level === 2 ? 'ENGINE ROUGH — MIND YOUR ENERGY' : 'DAMAGED — GET HER HOME';
  s.messageT = 3.2;
  s.plane = {
    dist: START_DIST, x: -18, alt: idealAlt(START_DIST) + 10,
    speed: 126, throttle: 0.62, pitch: 0, bank: 0, vs: 0, heading: 270,
    propAngle: 0,
  };
  s.gates = GATES.map((g) => ({ ...g, alt: idealAlt(g.dist) + g.altOff, state: 'open' }));
  s.particles = [];
  s.debris = [];
  s.damage = [];
  s.crashWater = false;
}

function gateScore(s) {
  return s.gates.filter((g) => g.state === 'hit').length * 150;
}

function landingGrade(wire, x, speed, vs) {
  const ax = Math.abs(x);
  if (wire === 3 && ax <= 5 && speed >= 108 && speed <= 138 && vs >= -5.5) return 'OK 3-WIRE';
  if ((wire === 2 || wire === 3) && ax <= 10 && vs >= -7) return 'FAIR ' + wire + '-WIRE';
  return 'NO GRADE ' + wire + '-WIRE';
}

function finish(s, kind, title, detail, base) {
  const mult = MISSIONS[s.level].mult;
  const points = Math.round((gateScore(s) + base) * mult);
  s.score += points;
  if (kind === 'trap') s.traps += 1;
  const grade = kind === 'trap' && s.outcome ? s.outcome.grade : null;
  s.outcome = { kind, title, detail, points, grade, gates: s.gates.filter((g) => g.state === 'hit').length };
  s.screen = 'end';
  if (s.score > s.best) {
    s.best = s.score;
    try { window.localStorage.setItem(BEST_KEY, String(s.best)); } catch { /* storage off */ }
  }
}

function step(s, input, dt) {
  const p = s.plane;
  if (!p) return;
  s.time += dt;
  if (s.messageT > 0) s.messageT -= dt;

  // Mission effects.
  s.sputter = false;
  s.thrust = 1;
  if (s.level === 2) {
    const cycle = (s.time * 0.42) % 1;
    if (cycle > 0.74) { s.sputter = true; s.thrust = 0.38; }
    else if (cycle > 0.66) { s.thrust = 0.7; }
  }
  if (s.level === 3) {
    s.fuel = Math.max(0, s.fuel - dt * 1.15);
    if (s.fuel <= 0) s.thrust = 0;
  }

  if (s.phase === 'trap') {
    s.phaseT += dt;
    p.speed = Math.max(0, p.speed - 95 * dt);
    p.dist -= p.speed * 0.514 * dt;
    p.alt = DECK_ALT + 0.4;
    if (s.phaseT > 1.5) {
      const wire = s.outcome ? s.outcome.wire : 3;
      const grade = s.outcome && s.outcome.grade ? s.outcome.grade : 'OK ' + wire + '-WIRE';
      finish(s, 'trap', 'TRAPPED — WIRE ' + wire, 'LSO grade: ' + grade + '. The hook caught and the Kestrel stopped on deck.', 500 + (s.outcome ? s.outcome.bonus : 0));
    }
    updateParticles(s, dt);
    return;
  }
  if (s.phase === 'bolter') {
    s.phaseT += dt;
    p.dist -= p.speed * 0.514 * dt;
    p.alt += 6 * dt;
    if (s.phaseT > 1.6) finish(s, 'bolter', 'BOLTER', 'Too high or too fast — you flew past the wires. Go around.', 120);
    updateParticles(s, dt);
    return;
  }
  if (s.phase === 'crash') {
    s.phaseT += dt;
    updateDebris(s, dt);
    if (s.phaseT < 1.7 && s.rng() < 0.55) crashPuff(s);
    if (s.phaseT > 2.3) finish(s, 'crash', s.crashWater ? 'DITCHED' : 'CRASHED', s.crashWater ? 'The Kestrel broke apart in the sea spray.' : 'The Kestrel broke apart on deck.', 0);
    updateParticles(s, dt);
    return;
  }

  // Controls: forgiving response, gentle auto-centring.
  const pitchAuthority = s.level === 3 ? 0.72 : 1;
  p.throttle = clamp(p.throttle + input.throttle * dt * 0.55, 0, 1);
  const targetPitch = input.pitch * pitchAuthority;
  const targetBank = input.bank * 0.55 + (s.level === 3 ? 0.05 : 0);
  p.pitch = lerp(p.pitch, targetPitch, 1 - Math.exp(-dt * 5));
  p.bank = lerp(p.bank, targetBank, 1 - Math.exp(-dt * 4));

  const drag = s.level === 3 ? 9 : 0;
  const targetSpeed = 74 + p.throttle * 96 * s.thrust - drag + (-p.pitch) * 10;
  p.speed = lerp(p.speed, clamp(targetSpeed, 58, 185), 1 - Math.exp(-dt * 0.55));

  const sink = p.speed < 102 ? (102 - p.speed) * 0.16 : 0;
  p.vs = p.pitch * 7.5 * (p.speed / 122) - sink - (s.thrust < 0.5 ? 1.1 : 0);
  p.alt += p.vs * dt;

  const speedMs = p.speed * 0.514;
  const lateral = Math.sin(p.bank) * speedMs * 0.5 + (s.level === 3 ? 0.9 : 0);
  p.x += lateral * dt;
  p.heading = ((270 + p.bank * 16 + lateral * 0.35) % 360 + 360) % 360;
  p.propAngle += dt * (s.sputter ? 3 : 46 * s.thrust + 4);

  const prevDist = p.dist;
  p.dist -= speedMs * dt;

  // Gates.
  for (const g of s.gates) {
    if (g.state === 'open' && prevDist > g.dist && p.dist <= g.dist) {
      const ok = Math.abs(p.x - g.x) <= g.r && Math.abs(p.alt - g.alt) <= 20;
      g.state = ok ? 'hit' : 'miss';
      s.message = ok ? 'GATE CLEAN +150' : 'GATE MISSED';
      s.messageT = 1.6;
    }
  }

  // Smoke / puffs.
  if (s.level === 3 && s.time % 0.05 < dt) {
    s.particles.push({ x: p.x + 2, alt: p.alt, dist: p.dist + 6, life: 1.9, size: 3.6 + s.rng() * 4.5, kind: 'smoke', valt: 1.9, vdist: 3 });
    if (s.rng() < 0.22) s.particles.push({ x: p.x + 2, alt: p.alt, dist: p.dist + 5, life: 0.5, size: 0.8 + s.rng(), kind: 'ember', vx: (s.rng() - 0.5) * 3, valt: 1, vdist: 3, grav: 3 });
  }
  if (s.sputter && s.rng() < 0.3) {
    s.particles.push({ x: p.x, alt: p.alt + 1, dist: p.dist + 4, life: 0.7, size: 2 + s.rng() * 2, kind: 'puff' });
  }
  updateParticles(s, dt);

  // Endings.
  if (p.alt <= 1.5 && p.dist > 30) {
    startCrash(s, true);
    return;
  }
  if (p.dist <= 0) {
    const relAlt = p.alt - DECK_ALT;
    const centred = Math.abs(p.x) <= 15;
    const speedOk = p.speed >= 100 && p.speed <= 150;
    const sinkOk = p.vs >= -7;
    if (relAlt <= 3.2 && centred && speedOk && sinkOk) {
      const centreBonus = Math.round((1 - Math.abs(p.x) / 15) * 180);
      const speedBonus = Math.round((1 - Math.abs(p.speed - 122) / 30) * 120);
      const wire = clamp(4 - Math.floor(Math.abs(p.x) / 5), 1, 4);
      s.phase = 'trap'; s.phaseT = 0;
      s.outcome = { wire, bonus: centreBonus + speedBonus, grade: landingGrade(wire, p.x, p.speed, p.vs) };
      s.message = s.outcome.grade + ' — TRAPPED';
      s.messageT = 2.2;
      touchdownSmoke(s);
    } else if (relAlt <= 1.2 && p.vs < -7) {
      startCrash(s, false);
    } else {
      s.phase = 'bolter'; s.phaseT = 0;
      s.message = relAlt > 6 ? 'WAVE OFF — TOO HIGH' : !centred ? 'WAVE OFF — OFF CENTRELINE' : 'BOLTER';
      s.messageT = 2;
    }
  }
}

function startCrash(s, water) {
  const p = s.plane;
  s.phase = 'crash';
  s.phaseT = 0;
  s.crashWater = water;
  s.outcome = { water };
  s.damage = water ? ['WING', 'ENGINE', 'FUSELAGE', 'TAIL'] : ['WING', 'ENGINE', 'FUSELAGE', 'PROP'];
  s.message = water ? 'DITCHING — BRACE' : 'DECK CRASH';
  s.messageT = 2.2;
  spawnDebris(s, water);
  if (water) splash(s); else deckImpact(s);
}

function spawnDebris(s, water) {
  const p = s.plane;
  const fwd = -Math.max(14, p.speed * 0.514 * 0.5); // dist falls as wreckage travels forward
  const baseAlt = water ? Math.max(1.2, p.alt) : DECK_ALT + 0.7;
  const mk = (name, lx, ly, lz, w, h, d, color, dark, top, spread) => ({
    name,
    x: p.x + lx, alt: baseAlt + ly, dist: p.dist - lz,
    vx: lx * spread + (s.rng() - 0.5) * 3,
    valt: 2.2 + s.rng() * 3.4,
    vdist: fwd * (0.72 + s.rng() * 0.35),
    roll: p.bank + (s.rng() - 0.5) * 0.5, pitch: (s.rng() - 0.5) * 0.5, yaw: (s.rng() - 0.5) * 0.4,
    vr: (s.rng() - 0.5) * 5, vp: (s.rng() - 0.5) * 4, vy: (s.rng() - 0.5) * 3,
    w, h, d, color, dark, top, float: false, bob: s.rng() * Math.PI * 2,
  });
  s.debris = [
    mk('left wing', -3.4, 0.1, 0.1, 5.8, 0.34, 1.9, '#2f6fb4', '#1d4e82', '#4d97d8', 1.15),
    mk('right wing', 3.4, 0.1, 0.1, 5.8, 0.34, 1.9, '#2f6fb4', '#1d4e82', '#4d97d8', 1.15),
    mk('fuselage front', 0, 0.15, 2.5, 1.7, 1.5, 3.4, '#315f9e', '#21456f', '#5b93cf', 0.25),
    mk('fuselage rear', 0.3, 0, -2.2, 1.5, 1.3, 3.0, '#2b568e', '#1c3d63', '#4d83bd', 0.4),
    mk('tail', -0.2, 0.35, -5.0, 3.4, 0.3, 1.4, '#ff7a3c', '#c6501f', '#ffa06b', 0.7),
    mk('prop', 0, 0.1, 5.2, 3.6, 0.2, 0.24, '#20242e', '#11141b', '#3a4050', 0.2),
    mk('canopy', 0, 0.8, 1.6, 1.0, 0.55, 1.6, '#bfe9ff', '#7fb8d8', '#e6f7ff', 0.5),
  ];
}

function updateDebris(s, dt) {
  const floor = s.crashWater ? 0.35 : DECK_ALT + 0.35;
  for (const d of s.debris) {
    if (d.float) {
      d.alt = 0.35 + Math.sin(s.time * 2 + d.bob) * 0.08;
      d.roll += d.vr * dt * 0.08;
      continue;
    }
    d.x += d.vx * dt;
    d.dist += d.vdist * dt;
    d.alt += d.valt * dt;
    d.valt -= 9.8 * dt;
    d.roll += d.vr * dt;
    d.pitch += d.vp * dt;
    d.yaw += d.vy * dt;
    if (d.alt <= floor) {
      d.alt = floor;
      if (s.crashWater) {
        d.float = true;
        d.vx *= 0.2; d.vdist *= 0.2; d.valt = 0;
      } else {
        d.valt = Math.abs(d.valt) * 0.16;
        d.vx *= 0.55; d.vdist *= 0.55; d.vr *= 0.45; d.vp *= 0.45; d.vy *= 0.45;
      }
    }
  }
}

function crashPuff(s) {
  const p = s.plane;
  const alt = s.crashWater ? 1.2 : DECK_ALT + 1.2;
  s.particles.push({ x: p.x + (s.rng() - 0.5) * 12, alt, dist: p.dist - s.rng() * 18, life: 1.5, size: 3 + s.rng() * 4, kind: 'smoke', vx: (s.rng() - 0.5) * 2, valt: 2.4, vdist: -3 });
  if (s.rng() < 0.5) s.particles.push({ x: p.x + (s.rng() - 0.5) * 10, alt: alt + 0.5, dist: p.dist - s.rng() * 14, life: 0.55, size: 0.8 + s.rng(), kind: 'ember', vx: (s.rng() - 0.5) * 8, valt: 3 + s.rng() * 4, vdist: -5, grav: 7 });
}

function splash(s) {
  for (let i = 0; i < 78; i += 1) {
    s.particles.push({ x: s.plane.x + (s.rng() - 0.5) * 24, alt: 0.6 + s.rng() * 2, dist: s.plane.dist + (s.rng() - 0.5) * 10, life: 0.9 + s.rng() * 0.7, size: 2.4 + s.rng() * 4.5, kind: 'spray', vx: (s.rng() - 0.5) * 16, valt: 7 + s.rng() * 13, vdist: -4 - s.rng() * 9, grav: 13 });
  }
  for (let i = 0; i < 16; i += 1) {
    s.particles.push({ x: s.plane.x + (s.rng() - 0.5) * 16, alt: 1.4 + s.rng() * 3, dist: s.plane.dist - s.rng() * 8, life: 1.7, size: 3.4 + s.rng() * 4, kind: 'smoke', vx: (s.rng() - 0.5) * 3, valt: 2.2, vdist: -4 });
  }
}

function deckImpact(s) {
  for (let i = 0; i < 54; i += 1) {
    s.particles.push({ x: s.plane.x + (s.rng() - 0.5) * 18, alt: DECK_ALT + 0.6 + s.rng() * 1.6, dist: s.plane.dist - s.rng() * 16, life: 0.35 + s.rng() * 0.5, size: 0.7 + s.rng() * 1.1, kind: 'spark', vx: (s.rng() - 0.5) * 22, valt: 3 + s.rng() * 8, vdist: -8 - s.rng() * 12, grav: 11 });
  }
  for (let i = 0; i < 22; i += 1) {
    s.particles.push({ x: s.plane.x + (s.rng() - 0.5) * 14, alt: DECK_ALT + 1 + s.rng() * 3, dist: s.plane.dist - s.rng() * 18, life: 1.8, size: 3 + s.rng() * 4.5, kind: i % 4 === 0 ? 'ember' : 'smoke', vx: (s.rng() - 0.5) * 4, valt: 2.6 + s.rng() * 2, vdist: -5, grav: i % 4 === 0 ? 6 : 0 });
  }
}

function touchdownSmoke(s) {
  for (let i = 0; i < 10; i += 1) {
    s.particles.push({ x: s.plane.x + (s.rng() - 0.5) * 10, alt: DECK_ALT + 1 + s.rng() * 2, dist: s.plane.dist - 10 - s.rng() * 8, life: 0.9, size: 0.4 + s.rng() * 0.5, kind: 'spray' });
  }
}

function updateParticles(s, dt) {
  for (const pt of s.particles) {
    pt.life -= dt;
    pt.x += (pt.vx || 0) * dt;
    pt.dist += (pt.vdist || 0) * dt;
    const rise = pt.valt === undefined ? (pt.kind === 'smoke' ? 1.6 : 0.4) : pt.valt;
    pt.alt += rise * dt;
    if (pt.grav) pt.valt = rise - pt.grav * dt;
    if (pt.kind === 'spray' && pt.alt < 0.25) pt.alt = 0.25;
    pt.size += (pt.kind === 'smoke' ? 4.4 : 2.4) * dt;
  }
  s.particles = s.particles.filter((pt) => pt.life > 0);
}

// ---------- rendering: software 3D on Canvas2D ----------
// World axes: x = lateral metres from the carrier centreline, alt = metres above the sea,
// ahead = metres in front of the plane (the carrier stern sits at ahead = plane.dist,
// the bow at plane.dist + DECK_LEN). A chase camera rides behind and above the fighter;
// every scene element is projected through it and painted far-to-near as flat polygons.

const FOCAL = 1150;
const CAM_BACK = 24; // metres behind the plane
const CAM_UP = 4.2; // metres above the plane

function makeCam(s) {
  const p = s.plane;
  const trapped = s.phase === 'trap';
  if (s.view === 'cockpit') {
    // Pilot's seat: just above the nose line, looking down the glide slope
    // so the deck stays centred and flyable. The trap phase keeps a longer
    // back offset so deck polygons near the stern still project.
    return {
      x: p.x + p.bank * 1.2,
      alt: p.alt + (trapped ? 3.4 : 1.35),
      back: trapped ? 46 : 2.2,
      horizon: 314 + p.pitch * 30 + clamp((p.alt - idealAlt(Math.max(0, p.dist))) * 0.3, -12, 12),
    };
  }
  return {
    x: p.x - p.bank * 3,
    alt: p.alt + (trapped ? 8.5 : CAM_UP),
    back: trapped ? 46 : CAM_BACK,
    horizon: 298 + p.pitch * 34 + clamp((p.alt - idealAlt(Math.max(0, p.dist))) * 0.35, -14, 14),
  };
}

function proj(cam, ahead, x, alt) {
  const z = ahead + cam.back;
  const f = FOCAL / Math.max(2, z);
  return { x: W / 2 + (x - cam.x) * f, y: cam.horizon - (alt - cam.alt) * f, z, f };
}

function addPoly(list, cam, pts, fill, opts = {}) {
  const screen = [];
  let depth = 0;
  for (const [ahead, x, alt] of pts) {
    const q = proj(cam, ahead, x, alt);
    if (q.z < 3) return;
    screen.push(q);
    depth += q.z;
  }
  list.push({ pts: screen, depth: depth / pts.length + (opts.depthBias || 0), fill, stroke: opts.stroke || null, lw: opts.lw || 1, alpha: opts.alpha === undefined ? 1 : opts.alpha });
}

function drawPolys(ctx, list) {
  list.sort((a, b) => b.depth - a.depth);
  for (const poly of list) {
    ctx.globalAlpha = poly.alpha;
    ctx.beginPath();
    poly.pts.forEach((q, i) => { if (i === 0) ctx.moveTo(q.x, q.y); else ctx.lineTo(q.x, q.y); });
    ctx.closePath();
    if (poly.fill) { ctx.fillStyle = poly.fill; ctx.fill(); }
    if (poly.stroke) { ctx.strokeStyle = poly.stroke; ctx.lineWidth = poly.lw; ctx.stroke(); }
  }
  ctx.globalAlpha = 1;
}

function drawSky(ctx, s, cam) {
  const hz = cam.horizon;
  const g = ctx.createLinearGradient(0, 0, 0, hz + 70);
  g.addColorStop(0, '#232c5e');
  g.addColorStop(0.34, '#3d4479');
  g.addColorStop(0.58, '#7a5a8c');
  g.addColorStop(0.78, '#c96f5e');
  g.addColorStop(0.92, '#ff9a4e');
  g.addColorStop(1, '#ffc06a');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, hz + 70);
  for (const st of s.stars) {
    ctx.globalAlpha = st.a * 0.5 * clamp(1 - st.y / 220, 0, 1);
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.arc(st.x, st.y, st.r, 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalAlpha = 1;
  const sun = proj(cam, 4000, -420, 13);
  const glow = ctx.createRadialGradient(sun.x, sun.y, 4, sun.x, sun.y, 280);
  glow.addColorStop(0, 'rgba(255,244,190,0.95)');
  glow.addColorStop(0.18, 'rgba(255,226,150,0.45)');
  glow.addColorStop(1, 'rgba(255,226,150,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(sun.x - 300, sun.y - 300, 600, 600);
  ctx.fillStyle = '#fff6cf';
  ctx.beginPath(); ctx.arc(sun.x, sun.y, 20, 0, Math.PI * 2); ctx.fill();
  for (const c of s.clouds) {
    const drift = ((s.time * (2 + c.layer * 5)) % (W + 400));
    const x = ((c.x + drift) % (W + 400)) - 200;
    ctx.globalAlpha = Math.min(0.72, c.a + 0.28);
    ctx.fillStyle = c.layer > 0.55 ? '#f7e8d8' : '#d9c8e8';
    ctx.beginPath();
    ctx.ellipse(x, c.y, c.w / 2, 10 + c.layer * 12, 0, 0, Math.PI * 2);
    ctx.ellipse(x + c.w * 0.22, c.y + 7, c.w / 3, 8 + c.layer * 9, 0, 0, Math.PI * 2);
    ctx.ellipse(x - c.w * 0.24, c.y + 5, c.w / 3.4, 7 + c.layer * 8, 0, 0, Math.PI * 2);
    ctx.ellipse(x + c.w * 0.05, c.y - 6, c.w / 3.8, 7 + c.layer * 7, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = c.a * 0.35;
    ctx.fillStyle = '#ff9a5a';
    ctx.beginPath(); ctx.ellipse(x, c.y + 9 + c.layer * 8, c.w / 2.2, 3.5, 0, 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function buildOcean(s, cam, list) {
  const p = s.plane;
  const bands = [8, 30, 60, 105, 165, 240, 340, 470, 640, 850, 1100, 1450, 1900, 2500, 3300];
  for (let i = 0; i < bands.length - 1; i += 1) {
    const z0 = bands[i];
    const z1 = bands[i + 1];
    const half = z1 * 1.35 + 60;
    const shade = i % 2 === 0 ? '#1a6a86' : '#145a76';
    addPoly(list, cam, [[z0, -half, 0], [z0, half, 0], [z1, half, 0], [z1, -half, 0]], shade);
    // Wave glints: short lighter quads scattered deterministically per band.
    for (let k = 0; k < 4; k += 1) {
      const gx = -half + ((k * 0.27 + (i % 5) * 0.11) % 1) * half * 2;
      const gz = z0 + (z1 - z0) * (0.3 + 0.16 * k);
      const gw = 14 + i * 4;
      addPoly(list, cam, [[gz, gx - gw, 0.15], [gz, gx + gw, 0.15], [gz + 3 + i, gx + gw * 0.7, 0.15], [gz + 3 + i, gx - gw * 0.7, 0.15]], 'rgba(255,255,255,0.28)');
    }
  }
  // Sun glitter path on the water: a bright lane plus sparkle flecks along it.
  addPoly(list, cam, [[20, -120, 0.2], [20, -40, 0.2], [2600, -260, 0.2], [2600, -560, 0.2]], 'rgba(255,190,110,0.34)');
  // Jittered specular strips so the sun path shimmers instead of reading flat.
  for (let k = 0; k < 30; k += 1) {
    const gz = 30 + k * 82;
    const cx = -80 - gz * 0.13 + ((k * 53) % 70) - 35;
    const gw = 16 + (k % 6) * 9;
    addPoly(list, cam, [[gz, cx - gw, 0.26], [gz, cx + gw, 0.26], [gz + 4 + (k % 3), cx + gw * 0.65, 0.26], [gz + 4 + (k % 3), cx - gw * 0.65, 0.26]], 'rgba(255,214,140,' + (0.32 + (k % 4) * 0.09).toFixed(2) + ')');
  }
  addPoly(list, cam, [[20, -95, 0.22], [20, -62, 0.22], [2600, -340, 0.22], [2600, -470, 0.22]], 'rgba(255,252,220,0.30)');
  for (let k = 0; k < 26; k += 1) {
    const gz = 40 + k * 95;
    const gx = -80 - gz * 0.13 + ((k * 37) % 60) - 30;
    const gw = 10 + (k % 5) * 7;
    addPoly(list, cam, [[gz, gx - gw, 0.24], [gz, gx + gw, 0.24], [gz + 5, gx + gw * 0.6, 0.24], [gz + 5, gx - gw * 0.6, 0.24]], 'rgba(255,255,240,0.55)');
  }
  // Carrier wake: foam widening from the stern back toward the camera, with
  // V-shaped side wakes and churn streaks so the ship reads as moving.
  const stern = p.dist;
  const wakeEnd = stern - 420;
  addPoly(list, cam, [[stern, -DECK_W * 0.42, 0.25], [stern, DECK_W * 0.42, 0.25], [wakeEnd, DECK_W * 1.35, 0.25], [wakeEnd, -DECK_W * 1.35, 0.25]], 'rgba(255,250,240,0.58)');
  addPoly(list, cam, [[stern, -3, 0.3], [stern, 3, 0.3], [wakeEnd, 7, 0.3], [wakeEnd, -7, 0.3]], 'rgba(255,252,245,0.66)');
  for (const side of [-1, 1]) {
    addPoly(list, cam, [[stern - 6, side * DECK_W * 0.40, 0.28], [stern - 6, side * DECK_W * 0.46, 0.28], [wakeEnd + 60, side * DECK_W * 1.30, 0.28], [wakeEnd + 60, side * DECK_W * 1.18, 0.28]], 'rgba(255,252,245,0.72)');
  }
  for (let k = 0; k < 7; k += 1) {
    const wz = stern - 30 - k * 52;
    const ww = DECK_W * (0.45 + k * 0.11);
    addPoly(list, cam, [[wz, -ww, 0.27], [wz, ww, 0.27], [wz - 7, ww * 0.94, 0.27], [wz - 7, -ww * 0.94, 0.27]], 'rgba(255,250,240,0.42)');
  }
}

function buildIslands(s, cam, list) {
  // Left headland ridge and right islet as low-poly silhouettes far ahead.
  const ridge = [[-720, 0], [-560, 70], [-430, 44], [-330, 96], [-240, 58], [-170, 22], [-120, 0]];
  const pts = ridge.map(([x, alt]) => [2100 - Math.abs(x) * 0.35, x, alt]);
  pts.push([1900, -120, 0], [1900, -720, 0]);
  addPoly(list, cam, pts, '#2f6b52', { stroke: 'rgba(255,255,255,0.35)', lw: 1.2 });
  const pts2 = ridge.map(([x, alt]) => [2150 - Math.abs(x) * 0.35, x + 26, alt * 0.72]);
  pts2.push([1950, -90, 0], [1950, -690, 0]);
  addPoly(list, cam, pts2, '#3d7d5f');
  const islet = [[2400, 300, 0], [2350, 420, 26], [2300, 560, 12], [2280, 700, 0], [2450, 700, 0], [2480, 300, 0]];
  addPoly(list, cam, islet, '#356f57', { stroke: 'rgba(255,255,255,0.3)', lw: 1.2 });
  addPoly(list, cam, [[2380, 330, 1], [2330, 440, 1], [2305, 540, 1], [2320, 640, 1], [2420, 640, 1], [2440, 330, 1]], 'rgba(242,214,140,0.85)');
  // Lighthouse blink on the headland.
  if ((s.time % 2.4) < 0.35) {
    const q = proj(cam, 1980, -430, 52);
    ctxGlow(list, q, 'rgba(255,230,160,0.95)', 4);
  }
}

function ctxGlow(list, q, color, r) {
  const pts = [];
  for (let i = 0; i < 12; i += 1) { const a = (i / 12) * Math.PI * 2; pts.push({ x: q.x + Math.cos(a) * r, y: q.y + Math.sin(a) * r }); }
  list.push({ pts, depth: q.z, fill: color, stroke: null, lw: 1, alpha: 0.9 });
}

function buildCarrier(s, cam, list) {
  const p = s.plane;
  const stern = p.dist;
  const bow = stern + DECK_LEN;
  const hw = DECK_W / 2;
  const hullHw = hw + 3.5;
  const bowHw = hw * 0.42; // tapered bow
  const taperZ = bow - 46;
  const midZ = bow - 24; // mid bow station so the hull curve bends in two steps
  const midHw = hw * 0.72;
  const midHullHw = hullHw * 0.78;
  // In the trap phase the camera sits over the deck, so bias the carrier
  // group nearer in paint order: the near ocean bands must not paint over
  // the deck the plane is sitting on.
  const db = s.phase === 'trap' ? -60 : 0;
  // Hull sides with a two-step tapered bow, stern transom, waterline stripe.
  addPoly(list, cam, [[stern, -hullHw, 0], [taperZ, -hullHw, 0], [midZ, -midHullHw, 1], [bow, -bowHw - 2, 2], [bow, -bowHw, DECK_ALT], [midZ, -midHw, DECK_ALT], [taperZ, -hw, DECK_ALT], [stern, -hw, DECK_ALT]], '#5d6d7e', { depthBias: db });
  addPoly(list, cam, [[stern, hullHw, 0], [stern, hw, DECK_ALT], [taperZ, hw, DECK_ALT], [midZ, midHw, DECK_ALT], [bow, bowHw, DECK_ALT], [bow, bowHw + 2, 2], [midZ, midHullHw, 1], [taperZ, hullHw, 0]], '#6d7f92', { depthBias: db });
  addPoly(list, cam, [[stern, -hullHw, 0], [stern, -hw, DECK_ALT], [stern, hw, DECK_ALT], [stern, hullHw, 0]], '#4c5a6a', { depthBias: db });
  addPoly(list, cam, [[stern, -hullHw - 0.2, 3.2], [taperZ, -hullHw - 0.2, 3.2], [bow, -bowHw - 1.8, 4.2], [bow, -bowHw - 1.8, 6.4], [taperZ, -hullHw - 0.2, 5.6], [stern, -hullHw - 0.2, 5.6]], 'rgba(255,122,60,0.55)');
  addPoly(list, cam, [[stern, hullHw + 0.2, 3.2], [stern, hullHw + 0.2, 5.6], [taperZ, hullHw + 0.2, 5.6], [bow, bowHw + 1.8, 6.4], [bow, bowHw + 1.8, 4.2], [taperZ, hullHw + 0.2, 3.2]], 'rgba(255,122,60,0.45)');
  // Catwalk strips just outside the deck edge.
  for (const side of [-1, 1]) {
    addPoly(list, cam, [[stern, side * (hw + 1.6), DECK_ALT - 1.1], [taperZ, side * (hw + 1.6), DECK_ALT - 1.1], [bow - 6, side * (bowHw + 1.4), DECK_ALT - 1.1], [bow - 6, side * (bowHw + 0.2), DECK_ALT - 1.1], [taperZ, side * hw, DECK_ALT - 1.1], [stern, side * hw, DECK_ALT - 1.1]], '#54657a', { depthBias: db });
  }
  // Deck top with tapered bow, plus warm gradient strips so the deck
  // shades from a lit stern toward a cooler bow instead of one flat facet.
  addPoly(list, cam, [[stern, -hw, DECK_ALT], [stern, hw, DECK_ALT], [taperZ, hw, DECK_ALT], [midZ, midHw, DECK_ALT], [bow, bowHw, DECK_ALT], [bow, -bowHw, DECK_ALT], [midZ, -midHw, DECK_ALT], [taperZ, -hw, DECK_ALT]], '#7e8b99', { stroke: 'rgba(255,244,180,0.95)', lw: 2, depthBias: db });
  addPoly(list, cam, [[stern, -hw, DECK_ALT + 0.03], [stern, hw, DECK_ALT + 0.03], [stern + 70, hw, DECK_ALT + 0.03], [stern + 70, -hw, DECK_ALT + 0.03]], 'rgba(255,190,120,0.13)', { depthBias: db });
  addPoly(list, cam, [[stern + 70, -hw, DECK_ALT + 0.03], [stern + 70, hw, DECK_ALT + 0.03], [stern + 150, hw, DECK_ALT + 0.03], [stern + 150, -hw, DECK_ALT + 0.03]], 'rgba(255,190,120,0.06)', { depthBias: db });
  // Angled landing strip shading.
  addPoly(list, cam, [[stern + 6, -hw + 4, DECK_ALT + 0.06], [stern + 6, hw - 9, DECK_ALT + 0.06], [bow - 30, hw - 16, DECK_ALT + 0.06], [bow - 30, -hw + 11, DECK_ALT + 0.06]], 'rgba(255,255,255,0.05)', { depthBias: db });
  // Deck plank seams so the deck surface reads under the aircraft.
  for (let i = 0; i < 7; i += 1) {
    const lat = -hw + 4 + i * ((DECK_W - 8) / 6);
    addPoly(list, cam, [[stern + 2, lat - 0.25, DECK_ALT + 0.05], [stern + 2, lat + 0.25, DECK_ALT + 0.05], [bow - 4, lat + 0.25, DECK_ALT + 0.05], [bow - 4, lat - 0.25, DECK_ALT + 0.05]], 'rgba(40,52,70,0.35)', { depthBias: db });
  }
  // Threshold stripes at the stern.
  for (let i = 0; i < 5; i += 1) {
    const lat = -hw + 5 + i * ((DECK_W - 10) / 4);
    addPoly(list, cam, [[stern + 3, lat - 1.1, DECK_ALT + 0.08], [stern + 3, lat + 1.1, DECK_ALT + 0.08], [stern + 17, lat + 1.1, DECK_ALT + 0.08], [stern + 17, lat - 1.1, DECK_ALT + 0.08]], 'rgba(255,248,220,0.95)', { depthBias: db });
  }
  // Centreline dashes.
  for (let i = 0; i < 9; i += 1) {
    const d0 = stern + 22 + i * 26;
    addPoly(list, cam, [[d0, -0.8, DECK_ALT + 0.08], [d0, 0.8, DECK_ALT + 0.08], [d0 + 12, 0.8, DECK_ALT + 0.08], [d0 + 12, -0.8, DECK_ALT + 0.08]], 'rgba(255,240,200,0.9)', { depthBias: db });
  }
  // Touchdown zone lines flanking the centreline.
  for (const side of [-1, 1]) {
    addPoly(list, cam, [[stern + 20, side * 5.4 - 0.5, DECK_ALT + 0.08], [stern + 20, side * 5.4 + 0.5, DECK_ALT + 0.08], [stern + 92, side * 5.4 + 0.5, DECK_ALT + 0.08], [stern + 92, side * 5.4 - 0.5, DECK_ALT + 0.08]], 'rgba(255,248,220,0.85)', { depthBias: db });
  }
  // Tire-skid streaks in the touchdown zone, darkening with use.
  for (const [lat, len, off] of [[-2.6, 46, 0], [2.4, 38, 6], [-0.6, 30, 14], [4.4, 24, 22], [-4.6, 20, 30]]) {
    addPoly(list, cam, [[stern + 24 + off, lat - 0.55, DECK_ALT + 0.07], [stern + 24 + off, lat + 0.55, DECK_ALT + 0.07], [stern + 24 + off + len, lat + 0.55, DECK_ALT + 0.07], [stern + 24 + off + len, lat - 0.55, DECK_ALT + 0.07]], 'rgba(18,22,32,0.34)', { depthBias: db - 5 });
  }
  // Arrestor wires across the landing strip only. In the trap phase the
  // caught wire bends into a V around the tailhook, dragged forward.
  const caughtWire = s.phase === 'trap' && s.outcome ? s.outcome.wire : 0;
  for (let i = 0; i < 4; i += 1) {
    const d0 = stern + 28 + i * 12;
    if (i + 1 === caughtWire) {
      const apex = [stern + 44, p.x, DECK_ALT + 0.22];
      addPoly(list, cam, [[d0, -13, DECK_ALT + 0.09], apex, [apex[0] + 0.9, apex[1], DECK_ALT + 0.22], [d0 + 0.9, -13, DECK_ALT + 0.09]], 'rgba(12,16,28,0.97)', { depthBias: db - 20 });
      addPoly(list, cam, [apex, [d0, 13, DECK_ALT + 0.09], [d0 + 0.9, 13, DECK_ALT + 0.09], [apex[0] + 0.9, apex[1], DECK_ALT + 0.22]], 'rgba(12,16,28,0.97)', { depthBias: db - 20 });
    } else {
      addPoly(list, cam, [[d0, -13, DECK_ALT + 0.09], [d0, 13, DECK_ALT + 0.09], [d0 + 1.0, 13, DECK_ALT + 0.09], [d0 + 1.0, -13, DECK_ALT + 0.09]], 'rgba(12,16,28,0.95)', { depthBias: db - 20 });
    }
  }
  // Aircraft shadow cast on the deck while over it: a soft dark silhouette
  // that grows and sharpens as the plane descends to the wires.
  if (p.dist < 170 && p.alt > DECK_ALT - 1) {
    const hgt = clamp(p.alt - DECK_ALT, 0, 40);
    const sc = 1 + hgt * 0.05;
    const shA = clamp(0.42 - hgt * 0.008, 0.12, 0.42);
    const cx = p.x + 2.5 + hgt * 0.12;
    const cz = Math.max(stern + 6, p.dist + 2);
    const sh = [];
    for (let i = 0; i < 10; i += 1) {
      const a = (i / 10) * Math.PI * 2;
      sh.push([cz + Math.sin(a) * 6.5 * sc, cx + Math.cos(a) * 7.5 * sc, DECK_ALT + 0.12]);
    }
    addPoly(list, cam, sh, 'rgba(10,14,24,' + shA.toFixed(2) + ')', { depthBias: db - 8 });
  }
  // Deck crew in coloured jerseys near the island and landing-area edges:
  // tiny standing figures so the deck reads worked, not empty.
  const crew = [
    [stern + 66, -18.5, '#e8c33a'], [stern + 88, 18.2, '#3fae5a'], [stern + 112, -19.2, '#e8e4da'],
    [stern + 132, 18.8, '#c8433a'], [stern + 48, 19.4, '#e8c33a'], [stern + 158, -18.8, '#3fae5a'],
  ];
  for (const [cz, cx, jersey] of crew) {
    addPoly(list, cam, [[cz, cx - 0.34, DECK_ALT + 0.1], [cz, cx + 0.34, DECK_ALT + 0.1], [cz, cx + 0.3, DECK_ALT + 1.55], [cz, cx - 0.3, DECK_ALT + 1.55]], jersey, { depthBias: db - 6 });
    const head = proj(cam, cz, cx, DECK_ALT + 1.85);
    if (head.z >= 3) ctxGlow(list, head, '#e8c9a0', Math.max(0.9, head.f * 0.22));
  }
  // Island superstructure (starboard, near the bow): a small box plus mast.
  const iz = bow - 54;
  const ix = hw - 4.5;
  addPoly(list, cam, [[iz - 9, ix - 3.4, DECK_ALT], [iz + 9, ix - 3.4, DECK_ALT], [iz + 9, ix - 3.4, DECK_ALT + 17], [iz - 9, ix - 3.4, DECK_ALT + 17]], '#7d8b9b');
  addPoly(list, cam, [[iz - 9, ix - 3.4, DECK_ALT + 17], [iz + 9, ix - 3.4, DECK_ALT + 17], [iz + 9, ix + 3.4, DECK_ALT + 17], [iz - 9, ix + 3.4, DECK_ALT + 17]], '#93a3b5');
  // Lit rim along the island roof edge so the block reads less faceted.
  addPoly(list, cam, [[iz - 9, ix - 3.4, DECK_ALT + 17], [iz + 9, ix - 3.4, DECK_ALT + 17], [iz + 9, ix - 3.0, DECK_ALT + 17.3], [iz - 9, ix - 3.0, DECK_ALT + 17.3]], 'rgba(255,214,150,0.5)');
  addPoly(list, cam, [[iz - 9, ix + 3.4, DECK_ALT], [iz - 9, ix + 3.4, DECK_ALT + 17], [iz + 9, ix + 3.4, DECK_ALT + 17], [iz + 9, ix + 3.4, DECK_ALT]], '#667789');
  addPoly(list, cam, [[iz - 9, ix - 3.4, DECK_ALT], [iz - 9, ix - 3.4, DECK_ALT + 17], [iz - 9, ix + 3.4, DECK_ALT + 17], [iz - 9, ix + 3.4, DECK_ALT]], '#c2a284');
  // Bridge window band wrapping the island front and inboard face.
  addPoly(list, cam, [[iz - 9.1, ix - 3.4, DECK_ALT + 12.6], [iz - 9.1, ix + 3.4, DECK_ALT + 12.6], [iz - 9.1, ix + 3.4, DECK_ALT + 15.2], [iz - 9.1, ix - 3.4, DECK_ALT + 15.2]], '#22304a');
  addPoly(list, cam, [[iz - 9, ix - 3.5, DECK_ALT + 12.6], [iz + 9, ix - 3.5, DECK_ALT + 12.6], [iz + 9, ix - 3.5, DECK_ALT + 15.2], [iz - 9, ix - 3.5, DECK_ALT + 15.2]], '#2b3d5c');
  // Funnel aft of the island with a dark cap.
  const fz = iz - 16;
  addPoly(list, cam, [[fz - 4, ix - 2.2, DECK_ALT], [fz + 4, ix - 2.2, DECK_ALT], [fz + 4, ix - 2.2, DECK_ALT + 11], [fz - 4, ix - 2.2, DECK_ALT + 11]], '#6d7f92');
  addPoly(list, cam, [[fz - 4, ix - 2.2, DECK_ALT + 11], [fz + 4, ix - 2.2, DECK_ALT + 11], [fz + 4, ix + 2.2, DECK_ALT + 11], [fz - 4, ix + 2.2, DECK_ALT + 11]], '#2e3442');
  addPoly(list, cam, [[fz - 4, ix - 2.2, DECK_ALT], [fz - 4, ix - 2.2, DECK_ALT + 11], [fz - 4, ix + 2.2, DECK_ALT + 11], [fz - 4, ix + 2.2, DECK_ALT]], '#8fa0b5');
  // Mast with yardarms, radar bar, beacon + lit windows.
  const mastTop = proj(cam, iz, ix, DECK_ALT + 30);
  const mastBase = proj(cam, iz, ix, DECK_ALT + 17);
  list.push({ pts: [{ x: mastBase.x - 1, y: mastBase.y }, { x: mastBase.x + 1, y: mastBase.y }, { x: mastTop.x + 1, y: mastTop.y }, { x: mastTop.x - 1, y: mastTop.y }], depth: mastBase.z, fill: '#39445f', stroke: null, lw: 1, alpha: 1 });
  for (const [hgt, half] of [[24, 5.5], [27.5, 4]]) {
    const c = proj(cam, iz, ix, DECK_ALT + hgt);
    const wpx = Math.max(3, c.f * half);
    list.push({ pts: [{ x: c.x - wpx, y: c.y - 0.8 }, { x: c.x + wpx, y: c.y - 0.8 }, { x: c.x + wpx, y: c.y + 0.8 }, { x: c.x - wpx, y: c.y + 0.8 }], depth: c.z, fill: '#39445f', stroke: null, lw: 1, alpha: 1 });
  }
  const radar = proj(cam, iz + 2.5, ix, DECK_ALT + 19.5);
  const rw = Math.max(4, radar.f * 4.2);
  list.push({ pts: [{ x: radar.x - rw, y: radar.y - 1.6 }, { x: radar.x + rw, y: radar.y - 1.6 }, { x: radar.x + rw, y: radar.y + 1.6 }, { x: radar.x - rw, y: radar.y + 1.6 }], depth: radar.z, fill: '#c8d4e4', stroke: null, lw: 1, alpha: 1 });
  ctxGlow(list, mastTop, 'rgba(255,120,110,0.95)', Math.max(1.4, mastTop.f * 0.5));
  for (let r = 0; r < 3; r += 1) {
    for (let c = 0; c < 2; c += 1) {
      const q = proj(cam, iz - 4 + c * 7, ix - 3.5, DECK_ALT + 5 + r * 4.4);
      ctxGlow(list, q, 'rgba(255,224,150,0.9)', Math.max(1, q.f * 0.45));
    }
  }
  // Deck edge lights tight to the deck edge, plus a soft threshold light
  // bar across the stern. Radii are capped so close-range lights stay small.
  for (let i = 0; i <= 12; i += 1) {
    const d0 = stern + i * (DECK_LEN / 12);
    for (const side of [-1, 1]) {
      const q = proj(cam, d0, side * (hw - 0.5), DECK_ALT + 0.3);
      if (q.z < 3) continue;
      ctxGlow(list, q, 'rgba(255,226,160,0.95)', Math.min(5.5, Math.max(1.4, q.f * 0.5)));
    }
  }
  for (let i = 0; i < 7; i += 1) {
    const lat = -hw + 3 + i * ((DECK_W - 6) / 6);
    const q = proj(cam, stern + 1.5, lat, DECK_ALT + 0.4);
    if (q.z < 3) continue;
    ctxGlow(list, q, 'rgba(150,240,180,0.9)', Math.min(5, Math.max(1.6, q.f * 0.45)));
  }
}

// Friendly fighters on a CAP orbit around the carrier, plus a parked
// aircraft row on the bow deck. Positions derive from s.time only, so
// shot scenes stay deterministic. The CAP orbit is close and the aircraft
// are drawn large enough to read as fighters in still frames, while staying
// secondary to the player's Kestrel.
function buildCapAircraft(s, cam, list) {
  const stern = s.plane.dist;
  const centerA = stern + DECK_LEN * 0.52;
  const drawFighter = (a0, x0, alt0, fa, fx, scale, opts = {}) => {
    const fl = Math.hypot(fa, fx) || 1;
    const fA = fa / fl; const fX = fx / fl;
    const rA = -fX; const rX = fA;
    const bank = opts.bank || 0;
    const V = (lx, ly, lz) => [a0 + (fA * lz + rA * lx) * scale, x0 + (fX * lz + rX * lx) * scale, alt0 + (ly + lx * bank) * scale];
    const outline = 'rgba(14,26,48,0.6)';
    // Contact shadow so parked aircraft sit on the deck instead of floating.
    if (opts.parked) {
      const shadow = [];
      for (let i = 0; i < 14; i += 1) {
        const a = (i / 14) * Math.PI * 2;
        shadow.push(V(Math.cos(a) * 7.3, -1.02, -0.2 + Math.sin(a) * 5.9));
      }
      addPoly(list, cam, shadow, 'rgba(10,16,28,0.34)', { depthBias: 3 });
    }
    // Wings: dark underside first, then the lit top surface with the
    // squadron's orange tip stripes and white bands.
    if (opts.folded) {
      // Folded outer panels standing upright, as parked carrier aircraft do.
      for (const side of [-1, 1]) {
        addPoly(list, cam, [V(side * 0.6, 0.05, 0.55), V(side * 3.0, 0.18, 0.45), V(side * 3.0, 0.18, -1.0), V(side * 0.6, 0.05, -1.05)], side < 0 ? '#3573b8' : '#478fd2', { stroke: outline, lw: 1.1 });
        addPoly(list, cam, [V(side * 2.9, 0.2, 0.5), V(side * 3.35, 2.5, 0.3), V(side * 3.35, 2.5, -0.85), V(side * 2.9, 0.2, -1.0)], side < 0 ? '#2c649f' : '#3f83c4', { stroke: outline, lw: 1.1 });
        addPoly(list, cam, [V(side * 3.05, 1.9, 0.38), V(side * 3.32, 2.45, 0.3), V(side * 3.32, 2.45, -0.8), V(side * 3.05, 1.9, -0.88)], '#ff7a3c');
      }
    } else {
      addPoly(list, cam, [V(-6.4, -0.05, 0.5), V(6.4, -0.05, 0.5), V(6.4, -0.05, -1.1), V(-6.4, -0.05, -1.1)], '#21456f');
      addPoly(list, cam, [V(-6.4, 0.15, 0.5), V(6.4, 0.15, 0.5), V(6.4, 0.15, -1.1), V(-6.4, 0.15, -1.1)], '#478fd2', { stroke: outline, lw: 1.2 });
      addPoly(list, cam, [V(4.6, 0.22, 0.45), V(5.5, 0.22, 0.45), V(5.5, 0.22, -1.05), V(4.6, 0.22, -1.05)], '#ff7a3c');
      addPoly(list, cam, [V(-5.5, 0.22, 0.45), V(-4.6, 0.22, 0.45), V(-4.6, 0.22, -1.05), V(-5.5, 0.22, -1.05)], '#ff7a3c');
      addPoly(list, cam, [V(5.7, 0.23, 0.44), V(6.2, 0.23, 0.44), V(6.2, 0.23, -1.04), V(5.7, 0.23, -1.04)], '#ffffff');
      addPoly(list, cam, [V(-6.2, 0.23, 0.44), V(-5.7, 0.23, 0.44), V(-5.7, 0.23, -1.04), V(-6.2, 0.23, -1.04)], '#ffffff');
    }
    // Fuselage with spine stripe and nose band, tailplane, fin, canopy.
    // A darker lower band under the main body gives the fuselage a rounded,
    // gradient-shaded read instead of one flat facet.
    addPoly(list, cam, [V(0, 0.5, 5.2), V(0.85, 0, 1.2), V(0.6, -0.2, -4.6), V(-0.6, -0.2, -4.6), V(-0.85, 0, 1.2)], '#5b93cf', { stroke: outline, lw: 1.2 });
    addPoly(list, cam, [V(-0.85, 0, 1.2), V(0.85, 0, 1.2), V(0.6, -0.2, -4.6), V(-0.6, -0.2, -4.6)], '#315f9e');
    addPoly(list, cam, [V(-0.3, 0.56, 4.3), V(0.3, 0.56, 4.3), V(0.38, 0.56, -3.6), V(-0.38, 0.56, -3.6)], 'rgba(255,255,255,0.75)');
    addPoly(list, cam, [V(-0.62, 0.52, 4.15), V(0.62, 0.52, 4.15), V(0.7, 0.52, 3.45), V(-0.7, 0.52, 3.45)], '#ff7a3c');
    addPoly(list, cam, [V(-2.2, 0.1, -4.2), V(2.2, 0.1, -4.2), V(1.9, 0.1, -5.2), V(-1.9, 0.1, -5.2)], '#3573b8', { stroke: outline, lw: 1 });
    addPoly(list, cam, [V(0, 0.3, -4.0), V(0, 1.6, -4.9), V(0, 0.3, -5.4)], '#ff7a3c', { stroke: outline, lw: 1 });
    addPoly(list, cam, [V(-0.45, 0.55, 0.9), V(0.45, 0.55, 0.9), V(0.4, 0.86, 1.5), V(-0.4, 0.86, 1.5)], 'rgba(170,220,255,0.92)', { stroke: outline, lw: 1 });
    addPoly(list, cam, [V(-0.4, 0.86, 1.5), V(0.4, 0.86, 1.5), V(0.34, 1.05, 2.1), V(-0.34, 1.05, 2.1)], 'rgba(195,230,255,0.92)');
    addPoly(list, cam, [V(-0.28, 1.02, 1.55), V(0.05, 1.06, 1.95), V(0.22, 0.98, 1.7), V(-0.1, 0.94, 1.35)], 'rgba(255,255,255,0.9)');
    if (opts.parked) {
      // Stationary propeller blades on parked aircraft.
      addPoly(list, cam, [V(-0.14, 0.2, 5.55), V(0.14, 0.2, 5.55), V(0.3, 1.9, 5.5), V(-0.05, 1.9, 5.5)], '#20263a');
      addPoly(list, cam, [V(-0.14, 0.2, 5.55), V(0.14, 0.2, 5.55), V(-1.5, -0.75, 5.5), V(-1.75, -0.45, 5.5)], '#20263a');
      addPoly(list, cam, [V(-0.14, 0.2, 5.55), V(0.14, 0.2, 5.55), V(1.75, -0.45, 5.5), V(1.5, -0.75, 5.5)], '#20263a');
      addPoly(list, cam, [V(0, 0.2, 5.85), V(0.34, 0.42, 5.5), V(-0.34, 0.42, 5.5)], '#ff7a3c');
    } else {
      // Prop blur disc with specular arcs, spinner, and nav lights.
      const disc = [];
      for (let i = 0; i < 24; i += 1) {
        const a = (i / 24) * Math.PI * 2;
        disc.push(V(Math.cos(a) * 1.62, 0.2 + Math.sin(a) * 1.62, 5.55));
      }
      addPoly(list, cam, disc, 'rgba(235,242,255,0.20)', { stroke: 'rgba(240,246,255,0.5)', lw: 1.2 });
      for (const a0 of [0.6, 3.4]) {
        const arc = [];
        for (let i = 0; i <= 4; i += 1) {
          const a = a0 + i * 0.18;
          arc.push(V(Math.cos(a) * 1.42, 0.2 + Math.sin(a) * 1.42, 5.58));
        }
        const scr = arc.map(([a, x, alt]) => proj(cam, a, x, alt));
        if (scr[0].z >= 3) list.push({ pts: scr, depth: scr[0].z - 0.2, fill: null, stroke: 'rgba(255,255,255,0.75)', lw: 1.6, alpha: 0.8 });
      }
      addPoly(list, cam, [V(0, 0.2, 5.95), V(0.36, 0.44, 5.55), V(-0.36, 0.44, 5.55)], '#ff7a3c');
      const tipL = proj(cam, ...V(-6.4, 0.2, -0.3));
      const tipR = proj(cam, ...V(6.4, 0.2, -0.3));
      if (tipL.z >= 3) ctxGlow(list, tipL, 'rgba(255,90,80,0.95)', Math.max(1.8, tipL.f * 0.32 * scale));
      if (tipR.z >= 3) ctxGlow(list, tipR, 'rgba(120,255,160,0.95)', Math.max(1.8, tipR.f * 0.32 * scale));
      // Faint exhaust streak so the CAP reads as moving through the dusk.
      addPoly(list, cam, [V(-0.45, 0.05, -5.3), V(0.45, 0.05, -5.3), V(0.75, 0.25, -9.5), V(-0.75, 0.25, -9.5)], 'rgba(30,34,48,0.16)');
    }
  };
  // Two CAP fighters on close elliptical orbits, banked into the turn. The
  // phases place one clearly in frame on the play and engine shot scenes.
  const caps = [
    { ra: 118, rx: 92, w: 0.21, phase: 0.88, alt: 50, scale: 2.05 },
    { ra: 150, rx: 122, w: 0.20, phase: -1.85, alt: 68, scale: 1.85 },
  ];
  for (const cap of caps) {
    const ang = cap.phase + s.time * cap.w;
    const a0 = centerA + Math.cos(ang) * cap.ra;
    const x0 = Math.sin(ang) * cap.rx;
    const alt0 = cap.alt + Math.sin(ang * 2) * 3;
    // Tangent heading along the orbit; bank slopes the inner wing down.
    drawFighter(a0, x0, alt0, -Math.sin(ang) * cap.ra, Math.cos(ang) * cap.rx, cap.scale, { bank: -0.24 });
  }
  // Parked aircraft on the bow deck, clear of the landing strip: one on
  // starboard beside the touchdown zone, two on the open port bow (one
  // with folded wings), placed where the cover and trap cameras see them.
  drawFighter(stern + 72, 14.8, DECK_ALT + 1.1, 1, -0.06, 1.22, { parked: true });
  drawFighter(stern + 112, -15.2, DECK_ALT + 1.1, 1, 0.05, 1.16, { parked: true, folded: true });
  drawFighter(stern + 152, -15.8, DECK_ALT + 1.1, 1, -0.03, 1.1, { parked: true });
}

function buildGates(s, cam, list) {
  const p = s.plane;
  let next = null;
  for (const g of s.gates) if (g.state === 'open' && (next === null || g.dist > next.dist)) next = g;
  for (const g of s.gates) {
    const ahead = p.dist - g.dist;
    if (ahead <= 3) continue;
    const isNext = g === next;
    const color = g.state === 'hit' ? 'rgba(120,255,170,0.95)' : isNext ? 'rgba(255,205,90,0.98)' : 'rgba(110,220,255,0.8)';
    const seg = 28;
    const ring = [];
    for (let i = 0; i < seg; i += 1) {
      const a = (i / seg) * Math.PI * 2;
      ring.push([ahead, g.x + Math.cos(a) * g.r, g.alt + Math.sin(a) * g.r * 0.82]);
    }
    // Glowing ring in 3D space: a soft halo pass under a bright core outline,
    // with corner lights so the ellipse reads as a gate, never a slab.
    const screen = ring.map(([a, x, alt]) => proj(cam, a, x, alt));
    const depth = screen[0].z;
    const core = Math.max(1.3, screen[0].f * (isNext ? 1.0 : 0.65));
    list.push({ pts: screen, depth: depth + 0.5, fill: null, stroke: color, lw: core * 2.4, alpha: isNext ? 0.18 : 0.10 });
    list.push({ pts: screen, depth, fill: null, stroke: color, lw: core, alpha: 0.85 });
    for (const idx of [0, 3, 7, 10, 14, 17, 21, 24]) {
      const q = screen[idx];
      ctxGlow(list, q, isNext ? '#ffd76a' : '#9fe8ff', Math.max(1.2, q.f * 0.45));
    }
  }
}

function buildParticles(s, cam, list) {
  for (const pt of s.particles) {
    const ahead = s.plane.dist - pt.dist;
    // Particles behind the aircraft sit between camera and plane and render
    // as huge clipped blobs; only draw what is ahead of the aircraft. In
    // cockpit view, near particles loom as rocks — the cowling smoke wisps
    // carry the effect instead.
    if (ahead < (s.view === 'cockpit' ? 16 : 1.5)) continue;
    const q = proj(cam, ahead, pt.x, pt.alt);
    if (q.z < 4) continue;
    const maxR = pt.kind === 'smoke' ? 13 : pt.kind === 'spray' ? 42 : 14;
    const r = Math.min(Math.max(1.5, pt.size * q.f * 1.15), maxR);
    const alpha = pt.kind === 'smoke' ? clamp(pt.life * 0.5, 0, 0.72) : pt.kind === 'spray' ? clamp(pt.life * 0.62, 0, 0.88) : clamp(pt.life * 0.9, 0, 0.95);
    const fill = pt.kind === 'spray' ? '#ffffff' : pt.kind === 'ember' ? '#ff9a2e' : pt.kind === 'spark' ? '#ffe27a' : pt.kind === 'puff' ? '#2b2f38' : '#15171c';
    const pts = [];
    if (pt.kind === 'ember' || pt.kind === 'spark') {
      // Shard-like streak instead of a regular octagon coin.
      const ang = Math.atan2(-(pt.valt || 1), (pt.vx || 1));
      const len = r * 1.6;
      const px = Math.cos(ang); const py = Math.sin(ang);
      pts.push({ x: q.x + px * len, y: q.y + py * len });
      pts.push({ x: q.x - px * len * 0.4 - py * r * 0.55, y: q.y - py * len * 0.4 + px * r * 0.55 });
      pts.push({ x: q.x - px * len * 0.4 + py * r * 0.55, y: q.y - py * len * 0.4 - px * r * 0.55 });
    } else {
      // Slightly irregular puff outline so smoke does not read as a coin.
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2;
        const rr = r * (0.84 + 0.16 * Math.sin(i * 2.7 + pt.x * 1.3 + pt.dist));
        pts.push({ x: q.x + Math.cos(a) * rr, y: q.y + Math.sin(a) * rr });
      }
    }
    list.push({ pts, depth: q.z, fill, stroke: null, lw: 1, alpha });
    // Layered core so smoke and fire read as volume, not flat polygons:
    // smoke gets a lighter inner blob, embers a hot yellow centre.
    if (pt.kind === 'smoke' || pt.kind === 'puff') {
      const inner = [];
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2;
        const rr = r * 0.55 * (0.85 + 0.15 * Math.sin(i * 3.1 + pt.dist));
        inner.push({ x: q.x + Math.cos(a) * rr, y: q.y + Math.sin(a) * rr });
      }
      list.push({ pts: inner, depth: q.z - 0.15, fill: '#454b58', stroke: null, lw: 1, alpha: alpha * 0.75 });
    } else if (pt.kind === 'ember') {
      const core = [];
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        core.push({ x: q.x + Math.cos(a) * r * 0.45, y: q.y + Math.sin(a) * r * 0.45 });
      }
      list.push({ pts: core, depth: q.z - 0.15, fill: '#ffd76a', stroke: null, lw: 1, alpha: Math.min(1, alpha + 0.1) });
    }
  }
}

function buildAircraft(s, cam, list) {
  const p = s.plane;
  const roll = p.bank * 0.9;
  const pitch = -p.pitch * 0.35;
  const cr = Math.cos(roll); const sr = Math.sin(roll);
  const cp = Math.cos(pitch); const sp = Math.sin(pitch);
  // Local vertex -> world [ahead, x, alt]. Local axes: z forward, x right, y up.
  const V = (lx, ly, lz) => {
    const x1 = lx * cr - ly * sr;
    const y1 = lx * sr + ly * cr;
    const y2 = y1 * cp - lz * sp;
    const z2 = y1 * sp + lz * cp;
    return [z2, p.x + x1, p.alt + y2];
  };
  // Fuselage: 14-sided sections from tail to nose, shaded with a smooth
  // gradient (warm lit top, cool shadowed belly) so the body reads round.
  const sections = [
    { z: -5.4, r: 0.62 }, { z: -3.4, r: 0.94 }, { z: -1.2, r: 1.18 }, { z: 0.8, r: 1.28 }, { z: 2.6, r: 1.22 }, { z: 4.0, r: 1.0 }, { z: 4.7, r: 0.78 },
  ];
  const SEG = 14;
  const ringPts = sections.map((sec) => {
    const pts = [];
    for (let i = 0; i < SEG; i += 1) {
      const a = (i / SEG) * Math.PI * 2 + Math.PI / SEG;
      pts.push(V(Math.cos(a) * sec.r, Math.sin(a) * sec.r, sec.z));
    }
    return pts;
  });
  const shadeFor = (i) => {
    const mid = ((i + 0.5) / SEG) * Math.PI * 2 + Math.PI / SEG;
    const t = Math.sin(mid) * 0.5 + 0.5; // 1 at top, 0 at belly
    const r = Math.round(lerp(36, 116, t));
    const g = Math.round(lerp(74, 163, t));
    const b = Math.round(lerp(125, 216, t));
    return 'rgb(' + r + ',' + g + ',' + b + ')';
  };
  for (let si = 0; si < ringPts.length - 1; si += 1) {
    for (let i = 0; i < SEG; i += 1) {
      const j = (i + 1) % SEG;
      addPoly(list, cam, [ringPts[si][i], ringPts[si][j], ringPts[si + 1][j], ringPts[si + 1][i]], shadeFor(i));
    }
  }
  // Spinner cone.
  addPoly(list, cam, [V(0, 0, 5.6), V(0.55, 0.4, 4.7), V(-0.55, 0.4, 4.7)], '#ff7a3c');
  addPoly(list, cam, [V(0, 0, 5.6), V(-0.55, 0.4, 4.7), V(0, -0.6, 4.7)], '#c6501f');
  // Canopy in three curved segments with a centre spine highlight.
  addPoly(list, cam, [V(-0.42, 0.62, 0.9), V(0.42, 0.62, 0.9), V(0.38, 0.88, 1.45), V(-0.38, 0.88, 1.45)], 'rgba(170,220,255,0.9)');
  addPoly(list, cam, [V(-0.38, 0.88, 1.45), V(0.38, 0.88, 1.45), V(0.34, 1.02, 1.9), V(-0.34, 1.02, 1.9)], 'rgba(190,228,255,0.9)');
  addPoly(list, cam, [V(-0.34, 1.02, 1.9), V(0.34, 1.02, 1.9), V(0.2, 0.72, 2.7), V(-0.2, 0.72, 2.7)], 'rgba(200,235,255,0.85)');
  // Main wings with slight dihedral; top faces catch the dusk light.
  for (const side of [-1, 1]) {
    addPoly(list, cam, [V(side * 0.7, 0.02, 1.35), V(side * 6.9, 0.62, 0.75), V(side * 6.9, 0.62, -1.05), V(side * 0.7, 0.02, -1.15)], side < 0 ? '#3573b8' : '#478fd2');
    // Lighter leading-edge strip so the wing top shades like a gradient.
    addPoly(list, cam, [V(side * 0.7, 0.06, 1.35), V(side * 6.9, 0.65, 0.75), V(side * 6.9, 0.65, 0.3), V(side * 0.7, 0.06, 0.85)], 'rgba(255,190,120,0.20)');
    addPoly(list, cam, [V(side * 0.7, -0.28, 1.2), V(side * 6.9, 0.34, 0.62), V(side * 6.9, 0.34, -0.92), V(side * 0.7, -0.28, -1.0)], '#21456f');
    addPoly(list, cam, [V(side * 6.9, 0.62, 0.75), V(side * 6.9, 0.34, 0.62), V(side * 6.9, 0.34, -0.92), V(side * 6.9, 0.62, -1.05)], '#1d4e82');
    // Saturated fictional wing stripe.
    addPoly(list, cam, [V(side * 4.8, 0.52, 0.82), V(side * 5.7, 0.57, 0.8), V(side * 5.7, 0.57, -0.9), V(side * 4.8, 0.52, -0.92)], '#ff7a3c');
    addPoly(list, cam, [V(side * 5.9, 0.59, 0.78), V(side * 6.45, 0.61, 0.77), V(side * 6.45, 0.61, -0.96), V(side * 5.9, 0.59, -0.95)], '#ffffff');
  }
  // Tailplane + fin.
  addPoly(list, cam, [V(-2.4, 0.08, -4.5), V(2.4, 0.08, -4.5), V(2.1, 0.08, -5.5), V(-2.1, 0.08, -5.5)], '#3573b8');
  addPoly(list, cam, [V(0, 0.35, -4.2), V(0, 1.55, -5.0), V(0, 0.35, -5.6)], '#ff7a3c');
  // Landing gear + tailhook.
  for (const side of [-1, 1]) {
    addPoly(list, cam, [V(side * 1.1, -0.5, 0.5), V(side * 1.35, -1.55, 0.4), V(side * 1.55, -1.55, 0.4), V(side * 1.3, -0.5, 0.5)], '#20263a');
    const wheel = proj(cam, ...V(side * 1.45, -1.7, 0.4));
    ctxGlow(list, wheel, '#141926', Math.max(2.2, wheel.f * 0.32));
  }
  addPoly(list, cam, [V(-0.06, -0.35, -5.0), V(0.06, -0.35, -5.0), V(0.06, -0.95, -5.7), V(-0.06, -0.95, -5.7)], '#20263a');
  // Battle damage: dark holes on the right wing.
  if (s.level === 3) {
    for (const [hx, hz, hr] of [[2.4, 0.1, 0.38], [3.3, -0.3, 0.3], [4.3, 0.05, 0.34], [2.0, -0.45, 0.24]]) {
      addPoly(list, cam, [V(hx - hr, 0.58, hz - hr), V(hx + hr, 0.59, hz - hr), V(hx + hr, 0.6, hz + hr), V(hx - hr, 0.59, hz + hr)], '#141926');
    }
  }
  // Propeller: translucent disc; on engine trouble it fades and blades show.
  const disc = [];
  for (let i = 0; i < 28; i += 1) {
    const a = (i / 28) * Math.PI * 2;
    disc.push(V(Math.cos(a) * 1.32, Math.sin(a) * 1.32, 5.0));
  }
  const propAlpha = s.sputter ? 0.03 + Math.abs(Math.sin(p.propAngle)) * 0.04 : 0.05 + s.thrust * 0.05;
  addPoly(list, cam, disc, 'rgba(230,238,255,' + propAlpha.toFixed(3) + ')', { stroke: 'rgba(240,246,255,' + (propAlpha + 0.08).toFixed(3) + ')', lw: 1.4 });
  // Specular arcs on the prop disc + a canopy glint so the fighter reads crafted.
  if (!s.sputter) {
    for (const a0 of [0.5, 2.8]) {
      const arc = [];
      for (let i = 0; i <= 7; i += 1) {
        const a = a0 + i * 0.12 + p.propAngle * 0.15;
        arc.push(V(Math.cos(a) * 1.18, Math.sin(a) * 1.18, 5.02));
      }
      const scr = arc.map(([a, x, alt]) => proj(cam, a, x, alt));
      list.push({ pts: scr, depth: scr[0].z, fill: null, stroke: 'rgba(255,250,235,0.5)', lw: 1.6, alpha: 1 });
    }
  }
  addPoly(list, cam, [V(-0.3, 0.98, 1.6), V(0.05, 1.04, 1.95), V(0.2, 0.86, 2.2), V(-0.18, 0.82, 1.85)], 'rgba(255,252,240,0.75)');
  if (s.sputter) {
    const a = p.propAngle;
    const dx = Math.cos(a) * 1.6; const dy = Math.sin(a) * 1.6;
    addPoly(list, cam, [V(-dx - 0.09, -dy, 5.05), V(dx - 0.09, dy, 5.05), V(dx + 0.09, dy, 5.05), V(-dx + 0.09, -dy, 5.05)], 'rgba(30,34,48,0.85)');
  }
  // Exhaust glow.
  if (!s.sputter && s.thrust > 0) {
    for (const side of [-1, 1]) {
      const q = proj(cam, ...V(side * 0.55, -0.25, 3.4));
      ctxGlow(list, q, 'rgba(255,170,90,0.4)', Math.max(1.6, q.f * 0.22));
    }
  }
}

function buildDebris(s, cam, list) {
  for (const d of s.debris) {
    const cp = Math.cos(d.pitch); const sp = Math.sin(d.pitch);
    const cr = Math.cos(d.roll); const sr = Math.sin(d.roll);
    const cy = Math.cos(d.yaw); const sy = Math.sin(d.yaw);
    const T = (lx, ly, lz) => {
      const y1 = ly * cp - lz * sp;
      const z1 = ly * sp + lz * cp;
      const x2 = lx * cr - y1 * sr;
      const y2 = lx * sr + y1 * cr;
      const x3 = x2 * cy + z1 * sy;
      const z2 = -x2 * sy + z1 * cy;
      return [s.plane.dist - d.dist + z2, d.x + x3, d.alt + y2];
    };
    const hw = d.w / 2; const hh = d.h / 2; const hd = d.d / 2;
    addPoly(list, cam, [T(-hw, hh, -hd), T(hw, hh, -hd), T(hw, hh, hd), T(-hw, hh, hd)], d.top, { stroke: 'rgba(20,30,45,0.35)', lw: 1 });
    addPoly(list, cam, [T(-hw, -hh, hd), T(hw, -hh, hd), T(hw, hh, hd), T(-hw, hh, hd)], d.color);
    addPoly(list, cam, [T(hw, -hh, -hd), T(hw, -hh, hd), T(hw, hh, hd), T(hw, hh, -hd)], d.dark);
    addPoly(list, cam, [T(-hw, -hh, -hd), T(-hw, hh, -hd), T(-hw, hh, hd), T(-hw, -hh, hd)], d.dark);
  }
}

function drawScene(ctx, s) {
  const cam = makeCam(s);
  drawSky(ctx, s, cam);
  // Ocean base fill below the horizon, then the 3D world.
  const og = ctx.createLinearGradient(0, cam.horizon, 0, H);
  og.addColorStop(0, '#2b7d99');
  og.addColorStop(0.4, '#175f7d');
  og.addColorStop(1, '#0d425f');
  ctx.fillStyle = og;
  ctx.fillRect(0, cam.horizon, W, H - cam.horizon);
  const list = [];
  buildOcean(s, cam, list);
  buildIslands(s, cam, list);
  buildCarrier(s, cam, list);
  buildCapAircraft(s, cam, list);
  buildGates(s, cam, list);
  buildParticles(s, cam, list);
  if (s.phase === 'crash' || (s.outcome && s.outcome.kind === 'crash')) buildDebris(s, cam, list);
  else if (s.view !== 'cockpit') buildAircraft(s, cam, list);
  drawPolys(ctx, list);
}

function rrect(ctx, x, y, w, h, r) {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.lineTo(x + w - rr, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
  ctx.lineTo(x + w, y + h - rr);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
  ctx.lineTo(x + rr, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
  ctx.lineTo(x, y + rr);
  ctx.quadraticCurveTo(x, y, x + rr, y);
  ctx.closePath();
}

function panelBox(ctx, x, y, w, h, fill, stroke, r = 12) {
  rrect(ctx, x, y, w, h, r);
  ctx.fillStyle = fill;
  ctx.fill();
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.stroke();
    // Worn brass rivets in the corners, vintage panel furniture.
    ctx.fillStyle = 'rgba(216,190,130,0.75)';
    for (const [rx, ry] of [[x + 7, y + 7], [x + w - 7, y + 7], [x + 7, y + h - 7], [x + w - 7, y + h - 7]]) {
      ctx.beginPath(); ctx.arc(rx, ry, 1.6, 0, Math.PI * 2); ctx.fill();
    }
  }
}

function gauge(ctx, x, y, r, label, value, min, max, unit, arcs = []) {
  // Vintage cream dial with a brass rim and dark markings.
  ctx.fillStyle = '#ece1c4';
  ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#a8894f';
  ctx.lineWidth = 2.4;
  ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.stroke();
  const a0 = Math.PI * 0.75;
  const a1 = Math.PI * 2.25;
  const t = clamp((value - min) / (max - min), 0, 1);
  // Coloured operating arcs (stall zone, glide band) under the ticks.
  for (const [lo, hi, col] of arcs) {
    const aa = a0 + (a1 - a0) * clamp((lo - min) / (max - min), 0, 1);
    const ab = a0 + (a1 - a0) * clamp((hi - min) / (max - min), 0, 1);
    ctx.strokeStyle = col;
    ctx.lineWidth = 4;
    ctx.beginPath(); ctx.arc(x, y, r - 5, aa, ab); ctx.stroke();
  }
  ctx.strokeStyle = '#4a4232';
  ctx.lineWidth = 1.4;
  for (let i = 0; i <= 8; i += 1) {
    const a = a0 + (a1 - a0) * (i / 8);
    ctx.beginPath();
    ctx.moveTo(x + Math.cos(a) * (r - 7), y + Math.sin(a) * (r - 7));
    ctx.lineTo(x + Math.cos(a) * (r - 3), y + Math.sin(a) * (r - 3));
    ctx.stroke();
  }
  const na = a0 + (a1 - a0) * t;
  ctx.strokeStyle = '#8a2f24';
  ctx.lineWidth = 2.6;
  ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + Math.cos(na) * (r - 9), y + Math.sin(na) * (r - 9)); ctx.stroke();
  ctx.fillStyle = '#8a2f24';
  ctx.beginPath(); ctx.arc(x, y, 3, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#3a3428';
  ctx.font = '800 11px ' + FONT_H;
  ctx.textAlign = 'center';
  ctx.fillText(label, x, y + r - 24);
  ctx.font = '700 9px ' + FONT_H;
  ctx.fillStyle = '#6b5f45';
  ctx.fillText(unit, x, y + r - 11);
}

// Vintage cockpit frame drawn over the 3D scene in cockpit view: canopy
// arch and struts, a gunsight ring, the nose cowling with prop blur, and
// smoke wisps over the cowling when the engine is rough. The bottom
// instrument strip (drawn by drawHUD) serves as the panel.
function drawCockpit(ctx, s) {
  const p = s.plane;
  const frame = 'rgba(26,30,18,0.94)';
  const brass = 'rgba(196,164,96,0.55)';
  // Nose cowling + prop blur hint at bottom centre.
  ctx.fillStyle = '#2c4a72';
  ctx.beginPath();
  ctx.moveTo(W / 2 - 130, H - 108);
  ctx.quadraticCurveTo(W / 2 - 60, H - 168, W / 2, H - 172);
  ctx.quadraticCurveTo(W / 2 + 60, H - 168, W / 2 + 130, H - 108);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = 'rgba(255,170,90,0.20)';
  ctx.beginPath();
  ctx.moveTo(W / 2 - 130, H - 108);
  ctx.quadraticCurveTo(W / 2 - 60, H - 168, W / 2, H - 172);
  ctx.quadraticCurveTo(W / 2 + 60, H - 168, W / 2 + 130, H - 108);
  ctx.lineTo(W / 2 + 130, H - 118);
  ctx.quadraticCurveTo(W / 2, H - 176, W / 2 - 130, H - 118);
  ctx.closePath(); ctx.fill();
  const propA = s.sputter ? 0.10 : 0.16;
  ctx.strokeStyle = 'rgba(240,246,255,' + propA.toFixed(2) + ')';
  ctx.lineWidth = 7;
  ctx.beginPath(); ctx.arc(W / 2, H - 150, 92, Math.PI * 1.08, Math.PI * 1.92); ctx.stroke();
  ctx.fillStyle = '#ff7a3c';
  ctx.beginPath(); ctx.arc(W / 2, H - 156, 7, 0, Math.PI * 2); ctx.fill();
  // Smoke wisps curling over the cowling on engine trouble / damage.
  if (s.sputter || s.level === 3) {
    for (let i = 0; i < 5; i += 1) {
      const t = (s.time * 0.7 + i * 0.23) % 1;
      const x = W / 2 + Math.sin((s.time + i * 1.7) * 2.1) * 26;
      const y = H - 168 - t * 120;
      ctx.globalAlpha = 0.30 * (1 - t);
      ctx.fillStyle = '#15171c';
      ctx.beginPath(); ctx.arc(x, y, 12 + t * 26, 0, Math.PI * 2); ctx.fill();
      ctx.globalAlpha = 0.18 * (1 - t);
      ctx.fillStyle = '#454b58';
      ctx.beginPath(); ctx.arc(x + 5, y - 4, 7 + t * 15, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;
  }
  // Canopy arch + struts.
  ctx.strokeStyle = frame;
  ctx.lineWidth = 30;
  ctx.beginPath();
  ctx.moveTo(-10, H - 108);
  ctx.quadraticCurveTo(40, 180, W / 2 - 210, 44);
  ctx.quadraticCurveTo(W / 2, 8, W / 2 + 210, 44);
  ctx.quadraticCurveTo(W - 40, 180, W + 10, H - 108);
  ctx.stroke();
  ctx.strokeStyle = brass;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(6, H - 108);
  ctx.quadraticCurveTo(56, 186, W / 2 - 204, 58);
  ctx.quadraticCurveTo(W / 2, 24, W / 2 + 204, 58);
  ctx.quadraticCurveTo(W - 56, 186, W - 6, H - 108);
  ctx.stroke();
  // Centre post + side struts.
  ctx.strokeStyle = frame;
  ctx.lineWidth = 13;
  ctx.beginPath(); ctx.moveTo(W / 2, 26); ctx.lineTo(W / 2, 96); ctx.stroke();
  ctx.lineWidth = 16;
  ctx.beginPath(); ctx.moveTo(118, H - 108); ctx.lineTo(210, 150); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(W - 118, H - 108); ctx.lineTo(W - 210, 150); ctx.stroke();
  // Gunsight ring near centre.
  const gx = W / 2;
  const gy = 330 + p.pitch * 10;
  ctx.strokeStyle = 'rgba(255,215,106,0.85)';
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(gx, gy, 34, 0, Math.PI * 2); ctx.stroke();
  ctx.beginPath(); ctx.arc(gx, gy, 3, 0, Math.PI * 2); ctx.fillStyle = 'rgba(255,215,106,0.9)'; ctx.fill();
  ctx.beginPath();
  ctx.moveTo(gx - 52, gy); ctx.lineTo(gx - 38, gy);
  ctx.moveTo(gx + 38, gy); ctx.lineTo(gx + 52, gy);
  ctx.moveTo(gx, gy - 52); ctx.lineTo(gx, gy - 38);
  ctx.moveTo(gx, gy + 38); ctx.lineTo(gx, gy + 52);
  ctx.stroke();
  // Panel top rail rivets where the canopy meets the instrument strip.
  ctx.fillStyle = 'rgba(216,190,130,0.8)';
  for (let x = 26; x < W; x += 52) {
    ctx.beginPath(); ctx.arc(x, H - 102, 2, 0, Math.PI * 2); ctx.fill();
  }
}

function drawHUD(ctx, s) {
  const p = s.plane;
  // Top-left flight data — big and lit.
  panelBox(ctx, 18, 16, 330, 92, 'rgba(34,40,24,0.80)', 'rgba(196,164,96,0.55)', 12);
  ctx.textAlign = 'left';
  ctx.fillStyle = '#d8c690';
  ctx.font = '800 15px ' + FONT_H;
  ctx.fillText('ALT', 32, 40); ctx.fillText('SPEED', 32, 66); ctx.fillText('HDG', 32, 92);
  ctx.fillStyle = '#ffffff';
  ctx.font = '800 24px ' + FONT;
  ctx.fillText(Math.round(p.alt * 3.281) + ' FT', 98, 42);
  ctx.fillText(Math.round(p.speed) + ' KT', 98, 68);
  ctx.fillText(String(Math.round(p.heading)).padStart(3, '0') + '°', 98, 94);
  ctx.fillStyle = '#d8c690';
  ctx.font = '800 15px ' + FONT_H;
  ctx.fillText('DIST', 232, 40);
  ctx.fillStyle = '#ffffff';
  ctx.font = '800 21px ' + FONT;
  ctx.fillText(Math.max(0, Math.round(p.dist)) + ' M', 232, 66);
  ctx.fillStyle = '#d8c690';
  ctx.font = '800 15px ' + FONT_H;
  ctx.fillText('V/S', 232, 92);
  ctx.fillStyle = p.vs < -6 ? '#ff9a8a' : '#ffffff';
  ctx.font = '800 19px ' + FONT;
  ctx.fillText((p.vs >= 0 ? '+' : '') + p.vs.toFixed(1), 274, 94);

  if (s.damage && s.damage.length) {
    panelBox(ctx, 18, 116, 330, 52, 'rgba(44,28,18,0.86)', '#c86a4a', 12);
    ctx.fillStyle = '#ffb0a4';
    ctx.font = '800 15px ' + FONT_H;
    ctx.fillText('DAMAGE', 32, 136);
    ctx.fillStyle = '#ffffff';
    ctx.font = '800 16px ' + FONT;
    ctx.fillText(s.damage.join(' · '), 32, 158);
  }

  // Top-right score block.
  panelBox(ctx, W - 318, 16, 300, 92, 'rgba(34,40,24,0.80)', 'rgba(196,164,96,0.55)', 12);
  ctx.fillStyle = '#d8c690';
  ctx.font = '800 15px ' + FONT_H;
  ctx.fillText('MISSION ' + s.level + ' — ' + MISSIONS[s.level].name, W - 304, 40);
  ctx.fillStyle = '#ffffff';
  ctx.font = '800 23px ' + FONT;
  ctx.fillText('SCORE ' + (s.screen === 'end' ? s.score : s.score + gateScore(s)), W - 304, 68);
  ctx.fillStyle = '#e6dcc0';
  ctx.font = '700 14px ' + FONT;
  const hits = s.gates.filter((g) => g.state === 'hit').length;
  ctx.fillText('BEST ' + s.best + '   GATES ' + hits + '/3   TRAPS ' + s.traps, W - 304, 92);

  // Glide-slope error, shown by the meatball instrument in the bottom strip.
  const err = p.alt - idealAlt(p.dist);

  // Warnings.
  const warns = [];
  if (s.level === 2 && (s.sputter || s.thrust < 1)) warns.push(['ENGINE', s.sputter ? '#ff7a6a' : '#ffb35a']);
  if (s.level === 3) warns.push(['DMG', '#ff7a6a']);
  if (s.level === 3) warns.push(['FUEL ' + Math.round(s.fuel) + '%', s.fuel < 30 ? '#ff7a6a' : '#ffb35a']);
  if (p.speed < 100) warns.push(['STALL', '#ff7a6a']);
  if (err > 14) warns.push(['TOO HIGH', '#ffb35a']);
  if (err < -12) warns.push(['TOO LOW', '#ffb35a']);
  if (Math.abs(p.x) > 22 && p.dist < 700) warns.push(['LINE UP', '#ffb35a']);
  if (p.speed > 152) warns.push(['TOO FAST', '#ffb35a']);
  ctx.textAlign = 'center';
  warns.forEach(([txt, col], i) => {
    const x = W / 2 + (i - (warns.length - 1) / 2) * 150;
    panelBox(ctx, x - 66, 118, 132, 30, 'rgba(36,32,20,0.84)', col, 10);
    ctx.fillStyle = col;
    ctx.font = '800 18px ' + FONT_H;
    ctx.fillText(txt, x, 139);
  });

  if (s.messageT > 0 && s.message) {
    panelBox(ctx, W / 2 - 240, 156, 480, 34, 'rgba(34,40,24,0.78)', 'rgba(196,164,96,0.45)', 12);
    ctx.fillStyle = '#ffe9b0';
    ctx.font = '800 18px ' + FONT;
    ctx.fillText(s.message, W / 2, 179);
  }

  // Bottom instrument strip: lit gauges + throttle.
  ctx.fillStyle = 'rgba(28,34,20,0.86)';
  ctx.fillRect(0, H - 108, W, 108);
  ctx.strokeStyle = 'rgba(196,164,96,0.45)';
  ctx.beginPath(); ctx.moveTo(0, H - 108); ctx.lineTo(W, H - 108); ctx.stroke();
  gauge(ctx, 120, H - 54, 42, 'SPEED', p.speed, 40, 190, 'KT', [[40, 102, '#b03a2a']]);
  gauge(ctx, 250, H - 54, 42, 'ALT', p.alt * 3.281, 0, 900, 'FT');
  gauge(ctx, 380, H - 54, 42, 'HDG', p.heading, 0, 360, 'DEG');
  gauge(ctx, 510, H - 54, 42, 'V/S', p.vs, -12, 12, 'M/S', [[-5.5, 0.5, '#4a7d3a'], [-12, -7, '#b03a2a']]);
  // Throttle bar.
  ctx.fillStyle = '#d8c690';
  ctx.font = '800 13px ' + FONT;
  ctx.textAlign = 'left';
  ctx.fillText('THROTTLE', 600, H - 84);
  panelBox(ctx, 600, H - 76, 220, 16, 'rgba(54,58,40,0.92)', null, 6);
  const throttleW = 220 * p.throttle * (s.level === 2 ? s.thrust : 1);
  if (throttleW > 0) panelBox(ctx, 600, H - 76, throttleW, 16, s.sputter ? '#ff7a6a' : '#ffd76a', null, 6);
  ctx.fillStyle = '#e6dcc0';
  ctx.font = '700 11px ' + FONT;
  ctx.fillText('Arrows/WASD/mouse · Shift/Ctrl/wheel', 600, H - 44);
  ctx.fillText('P pause · R restart · C view · M menu', 600, H - 24);
  // Cockpit warning lamps on the panel: ENG and STALL, lit when active.
  if (s.view === 'cockpit') {
    const lamp = (x, label, on, col) => {
      ctx.fillStyle = '#2a2f1e';
      ctx.beginPath(); ctx.arc(x, H - 84, 13, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = 'rgba(196,164,96,0.6)';
      ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.arc(x, H - 84, 13, 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = on ? col : 'rgba(120,110,80,0.35)';
      ctx.beginPath(); ctx.arc(x, H - 84, 8.5, 0, Math.PI * 2); ctx.fill();
      if (on) {
        ctx.fillStyle = 'rgba(255,255,255,0.55)';
        ctx.beginPath(); ctx.arc(x - 2.5, H - 87, 3, 0, Math.PI * 2); ctx.fill();
      }
      ctx.fillStyle = '#d8c690';
      ctx.font = '800 10px ' + FONT_H;
      ctx.textAlign = 'center';
      ctx.fillText(label, x, H - 62);
    };
    lamp(952, 'ENG', s.level === 2 && (s.sputter || s.thrust < 1), '#ff6a55');
    lamp(1022, 'STALL', p.speed < 100, '#ff6a55');
    lamp(1092, 'DMG', s.level === 3, '#ffb35a');
  }
  // Meatball instrument: compact glide-slope track anchored in the strip.
  const mx = 884;
  const my = H - 54;
  panelBox(ctx, mx - 9, my - 32, 18, 64, 'rgba(34,40,24,0.94)', 'rgba(196,164,96,0.6)', 7);
  ctx.fillStyle = '#7dffb0';
  ctx.fillRect(mx - 9, my - 2, 18, 4);
  const ballY = my + clamp(-err * 1.15, -25, 25);
  ctx.fillStyle = Math.abs(err) <= 5 ? '#ffd76a' : '#ff9a5a';
  ctx.beginPath(); ctx.arc(mx, ballY, 5.5, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#d8c690';
  ctx.font = '800 11px ' + FONT;
  ctx.textAlign = 'center';
  ctx.fillText('BALL', mx, my - 38);
  // Approach cue text.
  ctx.textAlign = 'right';
  ctx.fillStyle = '#e6dcc0';
  ctx.font = '800 15px ' + FONT_H;
  const cue = s.phase === 'trap' ? 'WIRE CAUGHT — STOPPING' : p.dist > 1200 ? 'FLY THE GATES' : p.dist > 500 ? 'FINAL — BALL CENTERED' : 'IN CLOSE — TRAP THE WIRE';
  ctx.fillText(cue, W - 24, H - 44);
  ctx.font = '700 12px ' + FONT;
  ctx.fillStyle = '#b3a67f';
  ctx.fillText('A-17 KESTREL · VF-9 · CVL DAWNBREAKER', W - 24, H - 24);
}

function panel(ctx, x, y, w, h, alpha = 0.82) {
  panelBox(ctx, x, y, w, h, 'rgba(30,36,22,' + alpha + ')', 'rgba(196,164,96,0.6)', 14);
}

function drawTitle(ctx, s) {
  panel(ctx, MENU.x, MENU.y, MENU.w, MENU.h, 0.62);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffd76a';
  ctx.font = '800 46px ' + FONT_H;
  ctx.fillText('COMING HOME', W / 2, MENU.y + 56);
  ctx.fillStyle = '#e6dcc0';
  ctx.font = '700 17px ' + FONT;
  ctx.fillText('Dusk Carrier Landing', W / 2, MENU.y + 84);
  ctx.font = '600 15px ' + FONT;
  ctx.fillStyle = '#f0e8d2';
  ctx.fillText('Setelah peperangan panjang yang melelahkan,', W / 2, MENU.y + 112);
  ctx.fillText('pada akhirnya sudah sampai waktunya untuk pulang.', W / 2, MENU.y + 134);
  ctx.fillText('Misi terakhir menjemput kebebasan, menuju keluarga di rumah.', W / 2, MENU.y + 156);
  ctx.fillStyle = '#d8c690';
  ctx.font = '800 14px ' + FONT_H;
  ctx.fillText('SELECT MISSION — PRESS 1 / 2 / 3 OR CLICK', W / 2, MENU.y + 184);
  for (let i = 1; i <= 3; i += 1) {
    const y = missionRowY(i);
    const active = s.hover === i || (s.hover === 0 && s.selected === i);
    panelBox(ctx, MENU.rowX, y, MENU.rowW, MENU.rowH, active ? 'rgba(78,88,50,0.94)' : 'rgba(34,40,24,0.74)', active ? '#ffd76a' : 'rgba(196,164,96,0.45)', 12);
    if (active) {
      ctx.fillStyle = '#ffd76a';
      ctx.fillRect(MENU.rowX + 10, y + 10, 5, MENU.rowH - 20);
    }
    ctx.textAlign = 'left';
    ctx.fillStyle = '#ffd76a';
    ctx.font = '800 21px ' + FONT_H;
    ctx.fillText(String(i), MENU.rowX + 28, y + 37);
    ctx.fillStyle = '#ffffff';
    ctx.font = '800 19px ' + FONT;
    ctx.fillText('Mission ' + i + ' — ' + MISSIONS[i].title, MENU.rowX + 58, y + 26);
    ctx.fillStyle = '#e6dcc0';
    ctx.font = '600 14px ' + FONT;
    ctx.fillText(MISSIONS[i].desc, MENU.rowX + 58, y + 47);
    ctx.textAlign = 'center';
  }
  ctx.fillStyle = '#d8c690';
  ctx.font = '700 13px ' + FONT;
  ctx.fillText('Arrows / WASD / mouse — steer · Shift/Ctrl or wheel — throttle', W / 2, MENU.y + 414);
  ctx.fillText('C — cockpit view · P — pause · R — restart mission · M — menu', W / 2, MENU.y + 436);
  ctx.fillStyle = '#ffd76a';
  ctx.font = '800 17px ' + FONT;
  ctx.fillText('CHOOSE YOUR WAY HOME', W / 2, MENU.y + 470);
}

function drawEnd(ctx, s) {
  const o = s.outcome || { title: 'APPROACH COMPLETE', detail: '', points: 0, gates: 0 };
  const crash = o.kind === 'crash';
  const pw = 600;
  const ph = 312;
  const px = W / 2 - pw / 2;
  const py = crash ? 60 : 118;
  panel(ctx, px, py, pw, ph, crash ? 0.62 : 0.84);
  ctx.textAlign = 'center';
  let y = py + 58;
  ctx.fillStyle = o.kind === 'trap' ? '#b5d99a' : '#ffb35a';
  ctx.font = '800 40px ' + FONT_H;
  ctx.fillText(o.title, W / 2, y);
  y += 36;
  // Detail wraps inside the panel so long lines never cross the border.
  ctx.fillStyle = '#f0e8d2';
  ctx.font = '600 16px ' + FONT;
  const words = String(o.detail || '').split(' ');
  let line = '';
  for (const word of words) {
    const trial = line ? line + ' ' + word : word;
    if (ctx.measureText(trial).width > pw - 64 && line) {
      ctx.fillText(line, W / 2, y);
      y += 22;
      line = word;
    } else line = trial;
  }
  if (line) { ctx.fillText(line, W / 2, y); y += 22; }
  y += 12;
  ctx.fillStyle = '#e6dcc0';
  ctx.font = '700 17px ' + FONT;
  ctx.fillText('Mission ' + s.level + ' · Gates ' + o.gates + '/3 · +' + o.points + ' pts', W / 2, y);
  y += 30;
  if (o.kind === 'trap' && o.grade) {
    ctx.fillStyle = '#ffd76a';
    ctx.font = '800 19px ' + FONT;
    ctx.fillText('LSO GRADE — ' + o.grade, W / 2, y);
    y += 30;
    ctx.fillStyle = '#e6dcc0';
    ctx.font = '700 17px ' + FONT;
  }
  ctx.fillText('Score ' + s.score + ' · Best ' + s.best + ' · Traps ' + s.traps, W / 2, y);
  y += 44;
  ctx.fillStyle = '#ffd76a';
  ctx.font = '800 18px ' + FONT;
  if (o.kind === 'trap' && s.level < 3) ctx.fillText('ENTER — NEXT MISSION: MISSION ' + (s.level + 1), W / 2, y);
  else if (o.kind === 'trap') ctx.fillText('ENTER — BACK TO MISSION MENU', W / 2, y);
  else ctx.fillText('ENTER — RETRY MISSION ' + s.level, W / 2, y);
  y += 28;
  ctx.fillStyle = '#d8c690';
  ctx.font = '700 13px ' + FONT;
  ctx.fillText('R — restart mission · M — mission menu', W / 2, y);
}

function drawPaused(ctx, s) {
  panel(ctx, W / 2 - 200, 240, 400, 150);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffd76a';
  ctx.font = '800 36px ' + FONT_H;
  ctx.fillText('PAUSED', W / 2, 306);
  ctx.fillStyle = '#e6dcc0';
  ctx.font = '700 16px ' + FONT;
  ctx.fillText('P or Space to resume', W / 2, 344);
}

function draw(ctx, s) {
  drawScene(ctx, s);
  if (s.view === 'cockpit' && s.screen !== 'title') drawCockpit(ctx, s);
  if (s.screen !== 'title') drawHUD(ctx, s);
  if (s.screen === 'title') { drawHUD(ctx, s); drawTitle(ctx, s); }
  else if (s.screen === 'paused') drawPaused(ctx, s);
  else if (s.screen === 'end') drawEnd(ctx, s);
}

// ---------- shots ----------

function stageShot(s, name) {
  if (name === 'play') {
    resetApproach(s, 1);
    s.screen = 'play';
    s.plane.dist = 122;
    s.plane.alt = idealAlt(122) + 1;
    s.plane.x = -3;
    s.plane.speed = 118;
    s.plane.throttle = 0.66;
    s.plane.bank = 0.17;
    s.plane.heading = 271;
    s.gates.forEach((g) => { g.state = 'hit'; });
    s.message = 'FINAL — BALL CENTERED';
    s.messageT = 2;
    s.time = 14;
    return;
  }
  if (name === 'engine') {
    resetApproach(s, 2);
    s.view = 'cockpit';
    s.screen = 'play';
    s.sputter = true;
    s.thrust = 0.38;
    s.plane.dist = 300;
    s.plane.alt = idealAlt(300) - 2;
    s.plane.x = 10;
    s.plane.speed = 96;
    s.plane.throttle = 0.92;
    s.plane.bank = -0.18;
    s.plane.heading = 269;
    s.plane.propAngle = 0.7;
    s.gates[0].state = 'hit';
    s.message = 'ENGINE ROUGH — MIND YOUR ENERGY';
    s.messageT = 2;
    s.time = 22;
    for (let i = 0; i < 9; i += 1) {
      s.particles.push({ x: 10 + (i % 2 ? -1.6 : 1.6) + (s.rng() - 0.5) * 1.2, alt: s.plane.alt + 0.3 + s.rng() * 0.7 + i * 0.35, dist: 297 - i * 1.6, life: 1.2, size: 0.5 + i * 0.14 + s.rng() * 0.3, kind: i === 2 ? 'ember' : 'smoke', vx: (s.rng() - 0.5) * 3, valt: 1.4 });
    }
    return;
  }
  if (name === 'trap') {
    resetApproach(s, 3);
    s.screen = 'play';
    s.phase = 'trap';
    s.phaseT = 0.4;
    s.plane.dist = -40;
    s.plane.alt = DECK_ALT + 0.4;
    s.plane.x = 2;
    s.plane.speed = 64;
    s.plane.throttle = 0.2;
    s.plane.heading = 270;
    s.fuel = 41;
    s.outcome = { wire: 3, bonus: 260, grade: 'OK 3-WIRE' };
    s.gates.forEach((g) => { g.state = 'hit'; });
    s.message = 'OK 3-WIRE — TRAPPED';
    s.messageT = 2;
    s.time = 38;
    for (let i = 0; i < 5; i += 1) {
      s.particles.push({ x: 2 + (s.rng() - 0.5) * 8, alt: DECK_ALT + 4.5 + i * 1.1, dist: -42 - i * 2, life: 0.8, size: 0.35 + s.rng() * 0.25, kind: 'smoke' });
    }
    // White tire smoke at the wheels + one fire core from the damaged engine.
    for (let i = 0; i < 7; i += 1) {
      s.particles.push({ x: 2 + (i % 2 ? -1.4 : 1.4) + (s.rng() - 0.5) * 1.6, alt: DECK_ALT + 0.8 + s.rng() * 1.2, dist: -41.5 - i * 0.7, life: 0.85, size: 0.3 + s.rng() * 0.3, kind: 'spray' });
    }
    s.particles.push({ x: 3.4, alt: DECK_ALT + 2.2, dist: -43.5, life: 0.7, size: 0.5, kind: 'ember', vx: 1, valt: 2.2 });
    return;
  }
  if (name === 'end') {
    resetApproach(s, 1);
    s.plane.dist = 4;
    s.plane.alt = DECK_ALT + 0.4;
    s.plane.x = 5;
    s.plane.speed = 118;
    s.plane.throttle = 0;
    s.plane.heading = 270;
    s.traps = 2;
    s.score = 2210;
    s.best = 2210;
    s.gates[0].state = 'hit';
    s.gates[1].state = 'hit';
    s.gates[2].state = 'miss';
    startCrash(s, false);
    for (let i = 0; i < 52; i += 1) { updateDebris(s, STEP); updateParticles(s, STEP); }
    s.phaseT = 1.1;
    s.messageT = 0;
    s.outcome = { kind: 'crash', title: 'CRASHED', detail: 'The Kestrel broke apart on deck.', points: 300, gates: 2 };
    s.screen = 'end';
    s.time = 40;
    return;
  }
  // start
  resetApproach(s, 1);
  s.screen = 'title';
  s.plane.dist = 760;
  s.plane.alt = idealAlt(760) + 5;
  s.plane.x = -14;
  s.messageT = 0;
  s.time = 6;
}

// ---------- boot / input ----------

const params = new URLSearchParams(window.location.search);
const shot = params.get('shot');
const seedParam = Number.parseInt(params.get('seed') ?? '', 10);
const seed = Number.isInteger(seedParam) ? seedParam : 20261126;

const canvas = document.getElementById('game');
const status = document.getElementById('status');
const ctx = canvas.getContext('2d');
const s = createState(seed);
try { s.best = Number.parseInt(window.localStorage.getItem(BEST_KEY) ?? '0', 10) || 0; } catch { s.best = 0; }
resetApproach(s, 1);
s.screen = 'title';
s.plane.dist = 760;
s.plane.alt = idealAlt(760) + 5;
s.plane.x = -14;
s.messageT = 0;

function fit() {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = Math.round(window.innerWidth * dpr);
  canvas.height = Math.round(window.innerHeight * dpr);
}
window.addEventListener('resize', fit);
fit();

function paint() {
  const scale = Math.min(canvas.width / W, canvas.height / H);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#0b1020';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.setTransform(scale, 0, 0, scale, (canvas.width - W * scale) / 2, (canvas.height - H * scale) / 2);
  draw(ctx, s);
}

function announce(msg) { if (status) status.textContent = msg; }

if (shot) {
  stageShot(s, shot);
  let painted = 0;
  const loop = () => {
    paint();
    painted += 1;
    if (painted < 2) requestAnimationFrame(loop);
    else window.__shotReady = true;
  };
  requestAnimationFrame(loop);
} else {
  const keys = new Set();
  let mouseSteer = null;
  let confirmQueued = false;
  let pauseQueued = false;
  let restartQueued = false;
  let viewQueued = false;
  let menuQueued = false;
  let missionQueued = 0;

  window.addEventListener('keydown', (e) => {
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
    keys.add(e.code);
    if (e.code === 'Space' || e.code === 'Enter') confirmQueued = true;
    if (e.code === 'KeyP' || e.code === 'Escape') pauseQueued = true;
    if (e.code === 'KeyR') restartQueued = true;
    if (e.code === 'KeyC') viewQueued = true;
    if (e.code === 'KeyM') menuQueued = true;
    if (e.code === 'Digit1' || e.code === 'Numpad1') missionQueued = 1;
    if (e.code === 'Digit2' || e.code === 'Numpad2') missionQueued = 2;
    if (e.code === 'Digit3' || e.code === 'Numpad3') missionQueued = 3;
  });
  window.addEventListener('keyup', (e) => keys.delete(e.code));
  function gamePoint(e) {
    const r = canvas.getBoundingClientRect();
    const scale = Math.min(r.width / W, r.height / H);
    return {
      x: (e.clientX - r.left - (r.width - W * scale) / 2) / scale,
      y: (e.clientY - r.top - (r.height - H * scale) / 2) / scale,
    };
  }
  function missionAt(x, y) {
    for (let i = 1; i <= 3; i += 1) {
      const ry = missionRowY(i);
      if (x >= MENU.rowX && x <= MENU.rowX + MENU.rowW && y >= ry && y <= ry + MENU.rowH) return i;
    }
    return 0;
  }
  canvas.addEventListener('pointermove', (e) => {
    const r = canvas.getBoundingClientRect();
    mouseSteer = {
      bank: clamp(((e.clientX - r.left) / r.width - 0.5) * 2.4, -1, 1),
      pitch: clamp((0.5 - (e.clientY - r.top) / r.height) * 2.2, -1, 1),
    };
    if (s.screen === 'title') {
      const pt = gamePoint(e);
      s.hover = missionAt(pt.x, pt.y);
      if (s.hover) s.selected = s.hover;
    }
  });
  canvas.addEventListener('pointerdown', (e) => {
    if (s.screen === 'title') {
      const pt = gamePoint(e);
      const m = missionAt(pt.x, pt.y);
      if (m) missionQueued = m;
    } else confirmQueued = true;
  });
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    if (s.plane) s.plane.throttle = clamp(s.plane.throttle - Math.sign(e.deltaY) * 0.06, 0, 1);
  }, { passive: false });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && s.screen === 'play') { s.screen = 'paused'; announce('Paused.'); }
  });

  function readInput() {
    let pitch = 0;
    let bank = 0;
    let throttle = 0;
    if (keys.has('ArrowUp') || keys.has('KeyW')) pitch += 1;
    if (keys.has('ArrowDown') || keys.has('KeyS')) pitch -= 1;
    if (keys.has('ArrowLeft') || keys.has('KeyA')) bank -= 1;
    if (keys.has('ArrowRight') || keys.has('KeyD')) bank += 1;
    if (keys.has('ShiftLeft') || keys.has('ShiftRight')) throttle += 1;
    if (keys.has('ControlLeft') || keys.has('ControlRight')) throttle -= 1;
    if (pitch === 0 && bank === 0 && mouseSteer) { pitch = mouseSteer.pitch; bank = mouseSteer.bank; }
    return { pitch, bank, throttle };
  }

  function startMission(level, resetScore = false) {
    if (resetScore) { s.score = 0; s.traps = 0; }
    s.selected = level;
    s.hover = 0;
    resetApproach(s, level);
    s.screen = 'play';
    announce('Mission ' + level + '. ' + MISSIONS[level].name + '. Fly the gates and trap a wire.');
  }

  function goMenu() {
    s.selected = s.level;
    s.hover = 0;
    resetApproach(s, s.level);
    s.screen = 'title';
    s.plane.dist = 760;
    s.plane.alt = idealAlt(760) + 5;
    s.plane.x = -14;
    s.messageT = 0;
    announce('Mission menu. Press 1, 2, or 3, or click a mission.');
  }

  let last = performance.now();
  let acc = 0;
  function frame(now) {
    requestAnimationFrame(frame);
    acc += Math.min((now - last) / 1000, 0.25);
    last = now;

    if (viewQueued) {
      viewQueued = false;
      if (s.screen === 'play') {
        s.view = s.view === 'cockpit' ? 'chase' : 'cockpit';
        announce(s.view === 'cockpit' ? 'Cockpit view.' : 'Chase view.');
      }
    }
    if (missionQueued) {
      const m = missionQueued;
      missionQueued = 0;
      if (s.screen === 'title') startMission(m, true);
    } else if (menuQueued) {
      menuQueued = false;
      if (s.screen !== 'title') goMenu();
    } else if (restartQueued) {
      restartQueued = false;
      if (s.screen !== 'title') startMission(s.level);
    } else if (pauseQueued) {
      pauseQueued = false;
      if (s.screen === 'play') { s.screen = 'paused'; announce('Paused.'); }
      else if (s.screen === 'paused') { s.screen = 'play'; announce('Playing.'); }
    } else if (confirmQueued) {
      confirmQueued = false;
      if (s.screen === 'title') startMission(s.selected, true);
      else if (s.screen === 'paused') { s.screen = 'play'; announce('Playing.'); }
      else if (s.screen === 'end') {
        if (s.outcome && s.outcome.kind === 'trap' && s.level < 3) startMission(s.level + 1);
        else if (s.outcome && s.outcome.kind === 'trap') goMenu();
        else startMission(s.level);
      }
    }

    if (s.screen === 'play') {
      const input = readInput();
      while (acc >= STEP && s.screen === 'play') {
        step(s, input, STEP);
        acc -= STEP;
      }
      if (s.screen === 'end') announce(s.outcome ? s.outcome.title + '. Score ' + s.score + '.' : 'Approach complete.');
    } else {
      acc = 0;
      if (s.screen === 'title') s.time += STEP;
    }
    paint();
  }
  announce('Coming Home. Choose a mission: press 1, 2, or 3, or click a mission.');
  requestAnimationFrame(frame);
}
