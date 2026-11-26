// Dusk Trap — Carrier Landing.
// An original offline browser flight game: a fictional WWII-era naval propeller fighter
// (the A-17 "Kestrel" of VF-9) flies a dusk final approach to the fictional carrier
// "Dawnbreaker", through glowing approach gates, and traps an arrestor wire — or bolters,
// waves off, or ditches. Three levels across successful traps: a clear approach, an engine
// that sputters and loses thrust, then a battle-damaged aircraft with smoke, holes, sluggish
// asymmetric controls and a leaking fuel tank. Canvas only, no assets, no network.
//
// ?seed=N fixes the scenery. ?shot=start|play|trap|end (with &seed=N) stages that scene,
// paints it twice and sets window.__shotReady for a screenshot.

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
const FONT = 'system-ui, -apple-system, "Segoe UI", sans-serif';

const GATES = [
  { dist: 1700, x: -14, altOff: 6, r: 42 },
  { dist: 1050, x: 10, altOff: -4, r: 38 },
  { dist: 480, x: 0, altOff: 2, r: 34 },
];

const LEVELS = [
  null,
  { name: 'CLEAR APPROACH', mult: 1 },
  { name: 'ENGINE TROUBLE', mult: 1.5 },
  { name: 'BATTLE DAMAGE', mult: 2 },
];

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
    level: 1, traps: 0,
    score: 0, best: 0,
    time: 0,
    plane: null,
    gates: [],
    particles: [],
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
}

function gateScore(s) {
  return s.gates.filter((g) => g.state === 'hit').length * 150;
}

function finish(s, kind, title, detail, base) {
  const mult = LEVELS[s.level].mult;
  const points = Math.round((gateScore(s) + base) * mult);
  s.score += points;
  if (kind === 'trap') s.traps += 1;
  s.outcome = { kind, title, detail, points, gates: s.gates.filter((g) => g.state === 'hit').length };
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

  // Level effects.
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
      finish(s, 'trap', 'TRAPPED — WIRE ' + wire, 'The hook caught and the Kestrel stopped on deck.', 500 + (s.outcome ? s.outcome.bonus : 0));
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
    if (s.phaseT > 1.2) finish(s, 'crash', s.outcome && s.outcome.water ? 'DITCHED' : 'CRASHED', 'The approach ended in the sea spray. Try again.', 0);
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
    s.particles.push({ x: p.x + 2, alt: p.alt, dist: p.dist + 6, life: 1.6, size: 3 + s.rng() * 4, kind: 'smoke' });
  }
  if (s.sputter && s.rng() < 0.3) {
    s.particles.push({ x: p.x, alt: p.alt + 1, dist: p.dist + 4, life: 0.7, size: 2 + s.rng() * 2, kind: 'puff' });
  }
  updateParticles(s, dt);

  // Endings.
  if (p.alt <= 1.5 && p.dist > 30) {
    s.phase = 'crash'; s.phaseT = 0; s.outcome = { water: true };
    splash(s);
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
      s.outcome = { wire, bonus: centreBonus + speedBonus };
      touchdownSmoke(s);
    } else if (relAlt <= 1.2 && p.vs < -7) {
      s.phase = 'crash'; s.phaseT = 0; s.outcome = { water: false };
      touchdownSmoke(s);
    } else {
      s.phase = 'bolter'; s.phaseT = 0;
      s.message = relAlt > 6 ? 'WAVE OFF — TOO HIGH' : !centred ? 'WAVE OFF — OFF CENTRELINE' : 'BOLTER';
      s.messageT = 2;
    }
  }
}

function splash(s) {
  for (let i = 0; i < 26; i += 1) {
    s.particles.push({ x: s.plane.x + (s.rng() - 0.5) * 16, alt: 2 + s.rng() * 8, dist: s.plane.dist, life: 1.1, size: 3 + s.rng() * 5, kind: 'spray' });
  }
}

function touchdownSmoke(s) {
  for (let i = 0; i < 10; i += 1) {
    s.particles.push({ x: s.plane.x + (s.rng() - 0.5) * 10, alt: DECK_ALT + 1 + s.rng() * 2, dist: s.plane.dist - 10 - s.rng() * 8, life: 0.9, size: 1.1 + s.rng() * 1.5, kind: 'smoke' });
  }
}

function updateParticles(s, dt) {
  for (const pt of s.particles) {
    pt.life -= dt;
    pt.alt += (pt.kind === 'smoke' ? 1.6 : 0.4) * dt;
    pt.size += 3.2 * dt;
  }
  s.particles = s.particles.filter((pt) => pt.life > 0);
}

// ---------- rendering ----------

function project(s, ahead, lateral, alt) {
  const p = s.plane;
  const d = Math.max(6, ahead);
  const f = 760 / (d + 90);
  return {
    x: W / 2 + (lateral - p.x) * f,
    y: HORIZON - (alt - p.alt) * f + p.pitch * 26,
    f,
  };
}

function drawSky(ctx, s) {
  const g = ctx.createLinearGradient(0, 0, 0, HORIZON + 60);
  g.addColorStop(0, '#16204a');
  g.addColorStop(0.42, '#3d3a6e');
  g.addColorStop(0.72, '#9a5570');
  g.addColorStop(0.92, '#e8835a');
  g.addColorStop(1, '#f7b267');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, HORIZON + 60);
  // Stars fading in up top.
  for (const st of s.stars) {
    ctx.globalAlpha = st.a * clamp(1 - st.y / 220, 0, 1);
    ctx.fillStyle = '#e8ecff';
    ctx.beginPath(); ctx.arc(st.x, st.y, st.r, 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalAlpha = 1;
  // Sun glow low on the horizon, slightly left of the carrier.
  const sunX = W / 2 - 190 + s.plane.x * -0.4;
  const sunY = HORIZON - 16;
  const glow = ctx.createRadialGradient(sunX, sunY, 4, sunX, sunY, 260);
  glow.addColorStop(0, 'rgba(255,214,150,0.95)');
  glow.addColorStop(0.18, 'rgba(255,170,90,0.55)');
  glow.addColorStop(1, 'rgba(255,140,80,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(sunX - 280, sunY - 280, 560, 560);
  ctx.fillStyle = '#ffd9a0';
  ctx.beginPath(); ctx.arc(sunX, sunY, 21, 0, Math.PI * 2); ctx.fill();
  // Layered dusk clouds.
  for (const c of s.clouds) {
    const drift = ((s.time * (2 + c.layer * 5)) % (W + 400));
    const x = ((c.x + drift) % (W + 400)) - 200;
    ctx.globalAlpha = c.a;
    ctx.fillStyle = c.layer > 0.55 ? '#2c2a55' : '#6e4460';
    ctx.beginPath();
    ctx.ellipse(x, c.y, c.w / 2, 10 + c.layer * 12, 0, 0, Math.PI * 2);
    ctx.ellipse(x + c.w * 0.22, c.y + 7, c.w / 3, 8 + c.layer * 9, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = c.a * 0.55;
    ctx.fillStyle = '#f2a56b';
    ctx.beginPath(); ctx.ellipse(x, c.y + 9 + c.layer * 8, c.w / 2.2, 3.5, 0, 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function drawTerrain(ctx, s) {
  // Coastline silhouette on the left, a low islet on the right — parallax with lateral drift.
  const par = s.plane.x * -1.4;
  ctx.fillStyle = '#232046';
  ctx.beginPath();
  ctx.moveTo(0, HORIZON + 4);
  const pts = [[0, 26], [90, 44], [170, 30], [250, 58], [330, 40], [410, 22], [470, 8], [520, 0]];
  for (const [x, h] of pts) ctx.lineTo(x + par * 0.4, HORIZON - h);
  ctx.lineTo(520 + par * 0.4, HORIZON + 4);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#1b1838';
  ctx.beginPath();
  ctx.moveTo(W, HORIZON + 4);
  ctx.lineTo(W - 260 + par * 0.3, HORIZON - 6);
  ctx.lineTo(W - 150 + par * 0.3, HORIZON - 20);
  ctx.lineTo(W - 60 + par * 0.3, HORIZON - 10);
  ctx.lineTo(W, HORIZON - 14);
  ctx.closePath(); ctx.fill();
  // Lighthouse blink on the left headland.
  const blink = (s.time % 2.4) < 0.35;
  if (blink) {
    ctx.fillStyle = 'rgba(255,230,160,0.95)';
    ctx.beginPath(); ctx.arc(150 + par * 0.4, HORIZON - 46, 4, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(255,230,160,0.18)';
    ctx.beginPath(); ctx.arc(150 + par * 0.4, HORIZON - 46, 16, 0, Math.PI * 2); ctx.fill();
  }
}

function drawOcean(ctx, s) {
  const g = ctx.createLinearGradient(0, HORIZON, 0, H);
  g.addColorStop(0, '#7a4a5e');
  g.addColorStop(0.12, '#3c3f6e');
  g.addColorStop(0.45, '#1d2a55');
  g.addColorStop(1, '#0d1738');
  ctx.fillStyle = g;
  ctx.fillRect(0, HORIZON, W, H - HORIZON);
  // Sun glitter path.
  const sunX = W / 2 - 190 + s.plane.x * -0.4;
  ctx.fillStyle = 'rgba(255,180,110,0.10)';
  ctx.beginPath();
  ctx.moveTo(sunX - 14, HORIZON);
  ctx.lineTo(sunX + 14, HORIZON);
  ctx.lineTo(sunX + 120, H);
  ctx.lineTo(sunX - 120, H);
  ctx.closePath(); ctx.fill();
  // Moving wave bands, denser near the plane.
  ctx.strokeStyle = 'rgba(190,210,255,0.20)';
  ctx.lineWidth = 1.4;
  for (let i = 0; i < 15; i += 1) {
    const ahead = 40 + i * i * 9 + ((s.plane.dist * 1.0) % 36);
    const y = project(s, ahead, s.plane.x, 0).y;
    if (y < HORIZON + 2 || y > H) continue;
    ctx.globalAlpha = clamp(0.35 - i * 0.018, 0.05, 0.35);
    ctx.beginPath();
    for (let x = 0; x <= W; x += 64) {
      const yy = y + Math.sin(x * 0.02 + s.time * 1.4 + i) * 1.6;
      if (x === 0) ctx.moveTo(x, yy); else ctx.lineTo(x, yy);
    }
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

function drawCarrier(ctx, s) {
  const p = s.plane;
  const stern = Math.max(8, p.dist);
  const bow = stern + DECK_LEN;
  const sL = project(s, stern, -DECK_W / 2, DECK_ALT);
  const sR = project(s, stern, DECK_W / 2, DECK_ALT);
  const bL = project(s, bow, -DECK_W / 2, DECK_ALT);
  const bR = project(s, bow, DECK_W / 2, DECK_ALT);
  const sL0 = project(s, stern, -DECK_W / 2 - 4, 0);
  const sR0 = project(s, stern, DECK_W / 2 + 4, 0);
  const bL0 = project(s, bow, -DECK_W / 2 - 4, 0);
  const bR0 = project(s, bow, DECK_W / 2 + 4, 0);

  // Wake streaming from the stern toward the viewer.
  ctx.fillStyle = 'rgba(220,235,255,0.30)';
  const wL = project(s, Math.max(8, stern - 260), -DECK_W * 0.9, 0);
  const wR = project(s, Math.max(8, stern - 260), DECK_W * 0.9, 0);
  ctx.beginPath();
  ctx.moveTo(sL0.x, sL0.y); ctx.lineTo(sR0.x, sR0.y); ctx.lineTo(wR.x, wR.y); ctx.lineTo(wL.x, wL.y);
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = 'rgba(235,245,255,0.35)';
  ctx.lineWidth = Math.max(1, sL0.f * 0.5);
  ctx.beginPath(); ctx.moveTo((sL0.x + sR0.x) / 2, sL0.y); ctx.lineTo((wL.x + wR.x) / 2, wL.y); ctx.stroke();

  // Hull.
  ctx.fillStyle = '#141a2e';
  ctx.beginPath();
  ctx.moveTo(sL.x, sL.y); ctx.lineTo(sR.x, sR.y); ctx.lineTo(sR0.x, sR0.y); ctx.lineTo(sL0.x, sL0.y);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#1a2138';
  ctx.beginPath();
  ctx.moveTo(sR.x, sR.y); ctx.lineTo(bR.x, bR.y); ctx.lineTo(bR0.x, bR0.y); ctx.lineTo(sR0.x, sR0.y);
  ctx.closePath(); ctx.fill();
  ctx.beginPath();
  ctx.moveTo(sL.x, sL.y); ctx.lineTo(bL.x, bL.y); ctx.lineTo(bL0.x, bL0.y); ctx.lineTo(sL0.x, sL0.y);
  ctx.closePath(); ctx.fill();

  // Deck.
  const dg = ctx.createLinearGradient(0, bL.y, 0, sL.y);
  dg.addColorStop(0, '#3a4258');
  dg.addColorStop(1, '#59637c');
  ctx.fillStyle = dg;
  ctx.beginPath();
  ctx.moveTo(sL.x, sL.y); ctx.lineTo(sR.x, sR.y); ctx.lineTo(bR.x, bR.y); ctx.lineTo(bL.x, bL.y);
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = 'rgba(255,232,170,0.78)';
  ctx.lineWidth = Math.max(1.4, sL.f * 0.85);
  ctx.beginPath();
  ctx.moveTo(sL.x, sL.y); ctx.lineTo(sR.x, sR.y); ctx.lineTo(bR.x, bR.y); ctx.lineTo(bL.x, bL.y);
  ctx.closePath(); ctx.stroke();
  // Bright stern threshold stripes so the landing deck reads at a glance.
  ctx.strokeStyle = 'rgba(255,248,220,0.95)';
  for (let i = 0; i < 5; i += 1) {
    const lat = -DECK_W / 2 + 5 + i * ((DECK_W - 10) / 4);
    const a = project(s, stern + 4, lat, DECK_ALT);
    const b = project(s, stern + 16, lat, DECK_ALT);
    ctx.lineWidth = Math.max(1.2, a.f * 0.8);
    ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
  }

  // Centreline dashes and arrestor wires.
  ctx.strokeStyle = 'rgba(255,240,200,0.85)';
  for (let i = 0; i < 9; i += 1) {
    const d0 = stern + 18 + i * 27;
    const a = project(s, d0, 0, DECK_ALT);
    const b = project(s, d0 + 13, 0, DECK_ALT);
    ctx.lineWidth = Math.max(1, a.f * 0.9);
    ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(20,24,40,0.9)';
  for (let i = 0; i < 4; i += 1) {
    const d0 = stern + 26 + i * 13;
    const a = project(s, d0, -DECK_W / 2 + 3, DECK_ALT);
    const b = project(s, d0, DECK_W / 2 - 3, DECK_ALT);
    ctx.lineWidth = Math.max(1, a.f * 0.7);
    ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
  }
  // Deck edge lights.
  for (let i = 0; i <= 10; i += 1) {
    const d0 = stern + i * (DECK_LEN / 10);
    for (const side of [-1, 1]) {
      const pt = project(s, d0, side * (DECK_W / 2 - 1), DECK_ALT);
      const r = Math.max(1.4, pt.f * 0.85);
      ctx.fillStyle = 'rgba(255,214,140,0.28)';
      ctx.beginPath(); ctx.arc(pt.x, pt.y, r * 2.1, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = 'rgba(255,226,160,0.98)';
      ctx.beginPath(); ctx.arc(pt.x, pt.y, r, 0, Math.PI * 2); ctx.fill();
    }
  }
  // Island superstructure on the starboard side near the bow.
  const iBase = project(s, bow - 52, DECK_W / 2 - 2, DECK_ALT);
  const iTop = project(s, bow - 52, DECK_W / 2 - 2, DECK_ALT + 21);
  const iw = Math.max(5, iBase.f * 8.5);
  ctx.fillStyle = '#232b42';
  ctx.fillRect(iBase.x - iw / 2, iTop.y, iw, iBase.y - iTop.y);
  ctx.fillStyle = '#2d3752';
  ctx.fillRect(iBase.x - iw * 0.32, iTop.y - iw * 0.5, iw * 0.64, iw * 0.5);
  ctx.strokeStyle = '#39445f';
  ctx.lineWidth = Math.max(1, iBase.f * 0.4);
  ctx.beginPath(); ctx.moveTo(iBase.x, iTop.y - iw * 0.5); ctx.lineTo(iBase.x, iTop.y - iw * 1.7); ctx.stroke();
  ctx.fillStyle = 'rgba(255,120,110,0.95)';
  ctx.beginPath(); ctx.arc(iBase.x, iTop.y - iw * 1.7, Math.max(1.2, iBase.f * 0.5), 0, Math.PI * 2); ctx.fill();
  // Lit island windows.
  ctx.fillStyle = 'rgba(255,224,150,0.9)';
  for (let r = 0; r < 3; r += 1) {
    for (let c = 0; c < 2; c += 1) {
      ctx.fillRect(iBase.x - iw * 0.28 + c * iw * 0.34, iTop.y + (iBase.y - iTop.y) * (0.22 + r * 0.24), Math.max(1, iw * 0.16), Math.max(1, iw * 0.12));
    }
  }
}

function drawGates(ctx, s) {
  const p = s.plane;
  let next = null;
  for (const g of s.gates) if (g.state === 'open' && (next === null || g.dist > next.dist)) next = g;
  for (const g of s.gates) {
    const ahead = p.dist - g.dist;
    if (ahead <= 4) continue;
    const c = project(s, ahead, g.x, g.alt);
    const rx = g.r * c.f;
    const ry = g.r * c.f * 0.72;
    if (rx < 3) continue;
    const isNext = g === next;
    ctx.strokeStyle = g.state === 'hit' ? 'rgba(120,255,170,0.9)' : isNext ? 'rgba(255,205,90,0.98)' : 'rgba(110,220,255,0.75)';
    ctx.lineWidth = Math.max(2, c.f * (isNext ? 2.2 : 1.4));
    ctx.beginPath(); ctx.ellipse(c.x, c.y, rx, ry, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,0.35)';
    ctx.lineWidth = Math.max(1, c.f * 0.6);
    ctx.beginPath(); ctx.ellipse(c.x, c.y, rx * 0.86, ry * 0.86, 0, 0, Math.PI * 2); ctx.stroke();
    // Corner lights.
    ctx.fillStyle = isNext ? '#ffd76a' : '#9fe8ff';
    for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
      ctx.beginPath(); ctx.arc(c.x + dx * rx, c.y + dy * ry, Math.max(1.4, c.f * 0.8), 0, Math.PI * 2); ctx.fill();
    }
  }
}

function drawParticles(ctx, s) {
  for (const pt of s.particles) {
    const ahead = s.plane.dist - pt.dist;
    const c = project(s, Math.max(10, ahead + 14), pt.x, pt.alt);
    const maxR = pt.kind === 'smoke' ? 30 : 42;
    const r = Math.min(pt.size * c.f * 1.6, maxR);
    ctx.globalAlpha = pt.kind === 'smoke' ? clamp(pt.life * 0.22, 0, 0.30) : clamp(pt.life * 0.42, 0, 0.5);
    ctx.fillStyle = pt.kind === 'spray' ? '#dff1ff' : pt.kind === 'puff' ? '#3a3f4d' : '#565d6e';
    ctx.beginPath(); ctx.arc(c.x, c.y, Math.max(1.5, r), 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function drawAircraft(ctx, s) {
  const p = s.plane;
  const cx = W / 2;
  const cy = 478 + Math.sin(s.time * 2.1) * 2.5;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(p.bank * 0.85);

  // Propeller blur: a translucent disc at the nose; on engine trouble it stutters and fades.
  const propAlpha = s.sputter ? 0.06 + Math.abs(Math.sin(p.propAngle)) * 0.1 : 0.16 + s.thrust * 0.14;
  ctx.fillStyle = 'rgba(230,238,255,' + propAlpha.toFixed(3) + ')';
  ctx.beginPath(); ctx.ellipse(0, -118, 86, 15, 0, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = 'rgba(240,246,255,' + (propAlpha + 0.12).toFixed(3) + ')';
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.ellipse(0, -118, 86, 15, 0, 0, Math.PI * 2); ctx.stroke();
  if (s.sputter) {
    // Two visible stopped blades when the engine coughs.
    ctx.strokeStyle = 'rgba(30,34,48,0.85)';
    ctx.lineWidth = 5;
    const a = p.propAngle;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * -80, -118 + Math.sin(a) * -13);
    ctx.lineTo(Math.cos(a) * 80, -118 + Math.sin(a) * 13);
    ctx.stroke();
  }

  // Wings (slight gull bend), fictional stripes + number.
  const wing = (side) => {
    ctx.fillStyle = side < 0 ? '#46506b' : '#525e7d';
    ctx.beginPath();
    ctx.moveTo(side * 16, -34);
    ctx.lineTo(side * 196, -6);
    ctx.lineTo(side * 204, 12);
    ctx.lineTo(side * 120, 26);
    ctx.lineTo(side * 20, 20);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#c8cfdd';
    ctx.fillRect(side * 150 - 5, -2, 10, 16);
    ctx.fillStyle = '#e8ecf4';
    ctx.font = '700 17px ' + FONT;
    ctx.textAlign = 'center';
    ctx.fillText('9', side * 96, 16);
  };
  wing(-1); wing(1);

  // Battle damage: holes and a torn panel on the right wing.
  if (s.level === 3) {
    ctx.fillStyle = '#141926';
    for (const [hx, hy, hr] of [[70, 2, 6], [92, 10, 4.5], [122, 4, 5.5], [58, 12, 3.5]]) {
      ctx.beginPath(); ctx.arc(hx, hy, hr, 0, Math.PI * 2); ctx.fill();
    }
    ctx.strokeStyle = 'rgba(20,25,38,0.8)';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(66, 0); ctx.lineTo(96, 14); ctx.stroke();
  }

  // Fuselage from tail (near viewer) to nose.
  const fg = ctx.createLinearGradient(0, -128, 0, 120);
  fg.addColorStop(0, '#6a7592');
  fg.addColorStop(0.5, '#4c5670');
  fg.addColorStop(1, '#39415a');
  ctx.fillStyle = fg;
  ctx.beginPath();
  ctx.moveTo(0, -126);
  ctx.bezierCurveTo(20, -96, 24, -40, 20, 30);
  ctx.bezierCurveTo(17, 84, 10, 116, 0, 128);
  ctx.bezierCurveTo(-10, 116, -17, 84, -20, 30);
  ctx.bezierCurveTo(-24, -40, -20, -96, 0, -126);
  ctx.closePath(); ctx.fill();
  // Canopy.
  ctx.fillStyle = 'rgba(170,220,255,0.85)';
  ctx.beginPath(); ctx.ellipse(0, -58, 11, 26, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.5)';
  ctx.beginPath(); ctx.ellipse(-3, -66, 4, 12, -0.2, 0, Math.PI * 2); ctx.fill();
  // Tailplane + fin.
  ctx.fillStyle = '#46506b';
  ctx.beginPath();
  ctx.moveTo(-64, 96); ctx.lineTo(64, 96); ctx.lineTo(54, 116); ctx.lineTo(-54, 116);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#525e7d';
  ctx.beginPath();
  ctx.moveTo(-5, 84); ctx.lineTo(5, 84); ctx.lineTo(4, 126); ctx.lineTo(-4, 126);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#d7dde9';
  ctx.fillRect(-4, 96, 8, 7);
  // Landing gear + tailhook down.
  ctx.strokeStyle = '#20263a';
  ctx.lineWidth = 5;
  ctx.beginPath(); ctx.moveTo(-34, 26); ctx.lineTo(-42, 58); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(34, 26); ctx.lineTo(42, 58); ctx.stroke();
  ctx.fillStyle = '#141926';
  ctx.beginPath(); ctx.arc(-44, 64, 10, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(44, 64, 10, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#20263a';
  ctx.lineWidth = 3.5;
  ctx.beginPath(); ctx.moveTo(0, 122); ctx.lineTo(0, 146); ctx.lineTo(7, 150); ctx.stroke();
  // Exhaust glow.
  if (!s.sputter && s.thrust > 0) {
    ctx.fillStyle = 'rgba(255,170,90,0.35)';
    ctx.beginPath(); ctx.ellipse(-14, -96, 4, 9, 0.3, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.ellipse(14, -96, 4, 9, -0.3, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
}

function gauge(ctx, x, y, r, label, value, min, max, unit) {
  ctx.fillStyle = 'rgba(10,14,28,0.82)';
  ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = 'rgba(160,190,255,0.55)';
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.stroke();
  const a0 = Math.PI * 0.75;
  const a1 = Math.PI * 2.25;
  const t = clamp((value - min) / (max - min), 0, 1);
  ctx.strokeStyle = 'rgba(200,220,255,0.5)';
  ctx.lineWidth = 1.4;
  for (let i = 0; i <= 8; i += 1) {
    const a = a0 + (a1 - a0) * (i / 8);
    ctx.beginPath();
    ctx.moveTo(x + Math.cos(a) * (r - 7), y + Math.sin(a) * (r - 7));
    ctx.lineTo(x + Math.cos(a) * (r - 3), y + Math.sin(a) * (r - 3));
    ctx.stroke();
  }
  const na = a0 + (a1 - a0) * t;
  ctx.strokeStyle = '#ffd76a';
  ctx.lineWidth = 2.6;
  ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + Math.cos(na) * (r - 9), y + Math.sin(na) * (r - 9)); ctx.stroke();
  ctx.fillStyle = '#ffd76a';
  ctx.beginPath(); ctx.arc(x, y, 3, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#cfe0ff';
  ctx.font = '700 10px ' + FONT;
  ctx.textAlign = 'center';
  ctx.fillText(label, x, y + r - 9);
  ctx.font = '600 9px ' + FONT;
  ctx.fillStyle = '#8fa8d8';
  ctx.fillText(unit, x, y + r + 3);
}

function drawHUD(ctx, s) {
  const p = s.plane;
  // Top-left flight data — big and lit.
  ctx.fillStyle = 'rgba(8,12,26,0.72)';
  ctx.fillRect(18, 16, 330, 92);
  ctx.strokeStyle = 'rgba(150,185,255,0.4)';
  ctx.strokeRect(18, 16, 330, 92);
  ctx.textAlign = 'left';
  ctx.fillStyle = '#9fc4ff';
  ctx.font = '700 13px ' + FONT;
  ctx.fillText('ALT', 32, 40); ctx.fillText('SPEED', 32, 66); ctx.fillText('HDG', 32, 92);
  ctx.fillStyle = '#ffffff';
  ctx.font = '800 24px ' + FONT;
  ctx.fillText(Math.round(p.alt * 3.281) + ' FT', 96, 42);
  ctx.fillText(Math.round(p.speed) + ' KT', 96, 68);
  ctx.fillText(String(Math.round(p.heading)).padStart(3, '0') + '°', 96, 94);
  ctx.fillStyle = '#9fc4ff';
  ctx.font = '700 13px ' + FONT;
  ctx.fillText('DIST', 232, 40);
  ctx.fillStyle = '#ffffff';
  ctx.font = '800 20px ' + FONT;
  ctx.fillText(Math.max(0, Math.round(p.dist)) + ' M', 232, 66);
  ctx.fillStyle = '#9fc4ff';
  ctx.font = '700 13px ' + FONT;
  ctx.fillText('V/S', 232, 92);
  ctx.fillStyle = p.vs < -6 ? '#ff9a8a' : '#ffffff';
  ctx.font = '800 18px ' + FONT;
  ctx.fillText((p.vs >= 0 ? '+' : '') + p.vs.toFixed(1), 272, 94);

  // Top-right score block.
  ctx.fillStyle = 'rgba(8,12,26,0.72)';
  ctx.fillRect(W - 318, 16, 300, 92);
  ctx.strokeStyle = 'rgba(150,185,255,0.4)';
  ctx.strokeRect(W - 318, 16, 300, 92);
  ctx.fillStyle = '#9fc4ff';
  ctx.font = '700 13px ' + FONT;
  ctx.fillText('LEVEL ' + s.level + ' — ' + LEVELS[s.level].name, W - 304, 40);
  ctx.fillStyle = '#ffffff';
  ctx.font = '800 22px ' + FONT;
  ctx.fillText('SCORE ' + (s.score + gateScore(s)), W - 304, 68);
  ctx.fillStyle = '#cfe0ff';
  ctx.font = '600 14px ' + FONT;
  const hits = s.gates.filter((g) => g.state === 'hit').length;
  ctx.fillText('BEST ' + s.best + '   GATES ' + hits + '/3   TRAPS ' + s.traps, W - 304, 92);

  // Meatball: glide-slope indicator at centre-left of the deck picture.
  const err = p.alt - idealAlt(p.dist);
  const mx = W / 2 + 128;
  const my = 268;
  ctx.fillStyle = 'rgba(8,12,26,0.6)';
  ctx.fillRect(mx - 16, my - 64, 32, 128);
  ctx.strokeStyle = 'rgba(150,185,255,0.4)';
  ctx.strokeRect(mx - 16, my - 64, 32, 128);
  ctx.fillStyle = '#7dffb0';
  ctx.fillRect(mx - 16, my - 3, 32, 6);
  const ballY = my + clamp(-err * 2.2, -56, 56);
  ctx.fillStyle = Math.abs(err) <= 5 ? '#ffd76a' : '#ff9a5a';
  ctx.beginPath(); ctx.arc(mx, ballY, 9, 0, Math.PI * 2); ctx.fill();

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
    ctx.fillStyle = 'rgba(20,10,8,0.78)';
    ctx.fillRect(x - 66, 118, 132, 30);
    ctx.strokeStyle = col;
    ctx.strokeRect(x - 66, 118, 132, 30);
    ctx.fillStyle = col;
    ctx.font = '800 17px ' + FONT;
    ctx.fillText(txt, x, 139);
  });

  if (s.messageT > 0 && s.message) {
    ctx.fillStyle = 'rgba(8,12,26,0.7)';
    ctx.fillRect(W / 2 - 240, 156, 480, 34);
    ctx.fillStyle = '#ffe9b0';
    ctx.font = '700 18px ' + FONT;
    ctx.fillText(s.message, W / 2, 179);
  }

  // Bottom instrument strip: lit gauges + throttle.
  ctx.fillStyle = 'rgba(6,9,20,0.78)';
  ctx.fillRect(0, H - 108, W, 108);
  ctx.strokeStyle = 'rgba(150,185,255,0.35)';
  ctx.beginPath(); ctx.moveTo(0, H - 108); ctx.lineTo(W, H - 108); ctx.stroke();
  gauge(ctx, 120, H - 54, 42, 'SPEED', p.speed, 40, 190, 'KT');
  gauge(ctx, 250, H - 54, 42, 'ALT', p.alt * 3.281, 0, 900, 'FT');
  gauge(ctx, 380, H - 54, 42, 'HDG', p.heading, 0, 360, 'DEG');
  gauge(ctx, 510, H - 54, 42, 'V/S', p.vs, -12, 12, 'M/S');
  // Throttle bar.
  ctx.fillStyle = '#9fc4ff';
  ctx.font = '700 12px ' + FONT;
  ctx.textAlign = 'left';
  ctx.fillText('THROTTLE', 600, H - 84);
  ctx.fillStyle = 'rgba(40,52,84,0.9)';
  ctx.fillRect(600, H - 76, 220, 16);
  ctx.fillStyle = s.sputter ? '#ff7a6a' : '#ffd76a';
  ctx.fillRect(600, H - 76, 220 * p.throttle * (s.level === 2 ? s.thrust : 1), 16);
  ctx.fillStyle = '#cfe0ff';
  ctx.font = '600 12px ' + FONT;
  ctx.fillText('SHIFT/Ctrl or wheel', 600, H - 44);
  ctx.fillText('Arrows / WASD / mouse steer · P pause · R restart', 600, H - 24);
  // Approach cue text.
  ctx.textAlign = 'right';
  ctx.fillStyle = '#cfe0ff';
  ctx.font = '700 14px ' + FONT;
  const cue = s.phase === 'trap' ? 'WIRE CAUGHT — STOPPING' : p.dist > 1200 ? 'FLY THE GATES' : p.dist > 500 ? 'FINAL — BALL CENTERED' : 'IN CLOSE — TRAP THE WIRE';
  ctx.fillText(cue, W - 24, H - 44);
  ctx.font = '600 12px ' + FONT;
  ctx.fillStyle = '#8fa8d8';
  ctx.fillText('A-17 KESTREL · VF-9 · CVL DAWNBREAKER', W - 24, H - 24);
}

function drawScene(ctx, s) {
  drawSky(ctx, s);
  drawTerrain(ctx, s);
  drawOcean(ctx, s);
  drawCarrier(ctx, s);
  drawGates(ctx, s);
  drawParticles(ctx, s);
  drawAircraft(ctx, s);
}

function panel(ctx, x, y, w, h, alpha = 0.82) {
  ctx.fillStyle = 'rgba(7,10,22,' + alpha + ')';
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = 'rgba(150,185,255,0.45)';
  ctx.strokeRect(x, y, w, h);
}

function drawTitle(ctx, s) {
  panel(ctx, W / 2 - 290, 78, 580, 232, 0.55);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffd76a';
  ctx.font = '800 44px ' + FONT;
  ctx.fillText('DUSK TRAP', W / 2, 134);
  ctx.fillStyle = '#cfe0ff';
  ctx.font = '600 17px ' + FONT;
  ctx.fillText('Carrier landing at last light', W / 2, 164);
  ctx.font = '500 15px ' + FONT;
  ctx.fillStyle = '#e8ecf4';
  ctx.fillText('Fly the A-17 Kestrel through the approach gates and trap a wire', W / 2, 194);
  ctx.fillText('on the Dawnbreaker. Three levels: clear dusk, a sputtering engine,', W / 2, 216);
  ctx.fillText('then a battle-damaged aircraft with a leaking tank.', W / 2, 238);
  ctx.fillStyle = '#9fc4ff';
  ctx.font = '600 14px ' + FONT;
  ctx.fillText('Arrows / WASD / mouse — steer · Shift/Ctrl or wheel — throttle', W / 2, 264);
  ctx.fillText('P — pause · R — restart', W / 2, 284);
  ctx.fillStyle = '#ffd76a';
  ctx.font = '800 18px ' + FONT;
  ctx.fillText('PRESS SPACE OR CLICK TO FLY', W / 2, 304);
}

function drawEnd(ctx, s) {
  const o = s.outcome || { title: 'APPROACH COMPLETE', detail: '', points: 0, gates: 0 };
  panel(ctx, W / 2 - 320, 140, 640, 320);
  ctx.textAlign = 'center';
  ctx.fillStyle = o.kind === 'trap' ? '#7dffb0' : '#ffb35a';
  ctx.font = '800 40px ' + FONT;
  ctx.fillText(o.title, W / 2, 214);
  ctx.fillStyle = '#e8ecf4';
  ctx.font = '500 17px ' + FONT;
  ctx.fillText(o.detail, W / 2, 252);
  ctx.fillStyle = '#cfe0ff';
  ctx.font = '600 18px ' + FONT;
  ctx.fillText('Level ' + s.level + ' · Gates ' + o.gates + '/3 · +' + o.points + ' pts', W / 2, 296);
  ctx.fillText('Score ' + s.score + ' · Best ' + s.best + ' · Traps ' + s.traps, W / 2, 326);
  ctx.fillStyle = '#ffd76a';
  ctx.font = '800 19px ' + FONT;
  if (o.kind === 'trap' && s.level < 3) ctx.fillText('SPACE / CLICK — NEXT APPROACH: LEVEL ' + (s.level + 1), W / 2, 382);
  else if (o.kind === 'trap') ctx.fillText('SPACE / CLICK — FLY LEVEL 3 AGAIN', W / 2, 382);
  else ctx.fillText('SPACE / CLICK — RETRY LEVEL ' + s.level, W / 2, 382);
  ctx.fillStyle = '#9fc4ff';
  ctx.font = '600 14px ' + FONT;
  ctx.fillText('R — back to Level 1', W / 2, 412);
}

function drawPaused(ctx, s) {
  panel(ctx, W / 2 - 200, 240, 400, 150);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffd76a';
  ctx.font = '800 34px ' + FONT;
  ctx.fillText('PAUSED', W / 2, 306);
  ctx.fillStyle = '#cfe0ff';
  ctx.font = '600 16px ' + FONT;
  ctx.fillText('P or Space to resume', W / 2, 344);
}

function draw(ctx, s) {
  drawScene(ctx, s);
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
    s.plane.dist = 230;
    s.plane.alt = idealAlt(230) + 2;
    s.plane.x = -20;
    s.plane.speed = 123;
    s.plane.throttle = 0.64;
    s.plane.bank = 0.07;
    s.plane.heading = 271;
    s.gates[0].state = 'hit';
    s.gates[1].state = 'hit';
    s.message = 'FINAL — BALL CENTERED';
    s.messageT = 2;
    s.time = 14;
    return;
  }
  if (name === 'trap') {
    resetApproach(s, 3);
    s.screen = 'play';
    s.phase = 'trap';
    s.phaseT = 0.4;
    s.plane.dist = -16;
    s.plane.alt = DECK_ALT + 0.4;
    s.plane.x = 2;
    s.plane.speed = 64;
    s.plane.throttle = 0.2;
    s.plane.heading = 270;
    s.fuel = 41;
    s.outcome = { wire: 3, bonus: 260 };
    s.gates.forEach((g) => { g.state = 'hit'; });
    s.message = 'WIRE 3 — TRAPPED';
    s.messageT = 2;
    s.time = 38;
    for (let i = 0; i < 5; i += 1) {
      s.particles.push({ x: 2 + (s.rng() - 0.5) * 14, alt: DECK_ALT + 1.5 + s.rng() * 2, dist: -26 - s.rng() * 8, life: 0.8, size: 0.7 + s.rng() * 0.9, kind: 'smoke' });
    }
    return;
  }
  if (name === 'end') {
    resetApproach(s, 3);
    s.plane.dist = -30;
    s.plane.alt = DECK_ALT + 0.4;
    s.plane.x = 1;
    s.plane.speed = 0;
    s.plane.throttle = 0;
    s.fuel = 38;
    s.traps = 3;
    s.score = 3650;
    s.best = 3650;
    s.gates.forEach((g) => { g.state = 'hit'; });
    s.outcome = { kind: 'trap', title: 'TRAPPED — WIRE 3', detail: 'The hook caught and the Kestrel stopped on deck.', points: 1450, gates: 3 };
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

  window.addEventListener('keydown', (e) => {
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
    keys.add(e.code);
    if (e.code === 'Space' || e.code === 'Enter') confirmQueued = true;
    if (e.code === 'KeyP' || e.code === 'Escape') pauseQueued = true;
    if (e.code === 'KeyR') restartQueued = true;
  });
  window.addEventListener('keyup', (e) => keys.delete(e.code));
  canvas.addEventListener('pointermove', (e) => {
    const r = canvas.getBoundingClientRect();
    mouseSteer = {
      bank: clamp(((e.clientX - r.left) / r.width - 0.5) * 2.4, -1, 1),
      pitch: clamp((0.5 - (e.clientY - r.top) / r.height) * 2.2, -1, 1),
    };
  });
  canvas.addEventListener('pointerdown', () => { confirmQueued = true; });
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

  function startLevel(level) {
    resetApproach(s, level);
    s.screen = 'play';
    announce('Level ' + level + '. ' + LEVELS[level].name + '. Fly the gates and trap a wire.');
  }

  let last = performance.now();
  let acc = 0;
  function frame(now) {
    requestAnimationFrame(frame);
    acc += Math.min((now - last) / 1000, 0.25);
    last = now;

    if (restartQueued) {
      restartQueued = false;
      s.score = 0; s.traps = 0;
      startLevel(1);
    } else if (pauseQueued) {
      pauseQueued = false;
      if (s.screen === 'play') { s.screen = 'paused'; announce('Paused.'); }
      else if (s.screen === 'paused') { s.screen = 'play'; announce('Playing.'); }
    } else if (confirmQueued) {
      confirmQueued = false;
      if (s.screen === 'title') { s.score = 0; s.traps = 0; startLevel(1); }
      else if (s.screen === 'paused') { s.screen = 'play'; announce('Playing.'); }
      else if (s.screen === 'end') {
        const next = s.outcome && s.outcome.kind === 'trap' ? Math.min(3, s.level + 1) : s.level;
        startLevel(next);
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
  announce('Dusk Trap. Press Space or click to fly.');
  requestAnimationFrame(frame);
}
