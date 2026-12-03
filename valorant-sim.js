// Valorant plan simulation — pure functions, no DOM.
// Coordinates are in board units (0..1000 = full minimap). `k` converts game units (cm)
// to board units: k = |xMultiplier| * 1000 (from valorant-api map data).

export let ROUND_TIME = 100;   // seconds of buy-phase-free round time
export let RUN_SPEED = 675;    // cm/s with knife/rifle running (6.75 m/s)
export const WALK_FACTOR = 0.55; // shift-walk speed ratio
export const FLASH_BLIND = 2;    // seconds a flash keeps you blind

// Ability shapes by kind (radius / duration in game units / seconds).
export const KINDS = {
  smoke:  { label: 'ควัน', radius: 410, duration: 15, color: '#9aa6c7', blocks: true },
  wall:   { label: 'กำแพง', radius: 0, duration: 15, color: '#7fd1ff', blocks: true, line: true },
  flash:  { label: 'แฟลช', radius: 1200, duration: FLASH_BLIND, color: '#fff3a3' },
  damage: { label: 'ดาเมจ/โมลลี่', radius: 400, duration: 7, color: '#ff7b3a' },
  recon:  { label: 'สอดแนม', radius: 2500, duration: 3, color: '#4bd0ff' },
  util:   { label: 'อื่นๆ', radius: 300, duration: 10, color: '#c38bff' },
};

// Abilities the keyword guess gets wrong. Users can still change the kind per placement.
const KIND_OVERRIDE = {
  'Fast Lane': 'wall', 'Healing Orb': 'util', 'Pick-me-up': 'util', 'Not Dead Yet': 'util', 'Run it Back': 'util',
  'FAKEOUT': 'util', 'NULL/cmd': 'util', 'ALARMBOT': 'util', 'GravNet': 'util', 'Annihilation': 'util',
  'Seize': 'util', 'Nightfall': 'recon', 'Thrash': 'util', 'Trailblazer': 'util', 'Gravity Well': 'util',
  'Double Tap': 'util', 'Evolution': 'util', 'Chokehold': 'util', 'Tour De Force': 'util', 'Blast Pack': 'util',
  'Displacement': 'util', 'Fault Line': 'util', 'Rolling Thunder': 'util', 'Sonic Sensor': 'recon',
};

// Guess the kind of an ability from its name/description.
export function abilityKind(description = '', name = '') {
  if (KIND_OVERRIDE[name]) return KIND_OVERRIDE[name];
  const d = description.toLowerCase();
  if (/\bblind|flash|nearsight/.test(d)) return 'flash';
  if (/\bwall\b|screen|barrier/.test(d)) return 'wall';
  if (/smoke|vision-?block|blocks? vision|obscur|cloud|sphere that blocks/.test(d)) return 'smoke';
  if (/molly|burn|damag|decay|explod|incendiar/.test(d)) return 'damage';
  if (/reveal|recon|scan|mark/.test(d)) return 'recon';
  return 'util';
}

// Seeded RNG so a plan always gives the same simulation result.
export function rng(seed = 1) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6D2B79F5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

// Position of a token at time t, following its path from startTime.
export function positionAt(tok, t, k) {
  const pts = [tok.start, ...(tok.path || [])];
  const speed = RUN_SPEED * k * (tok.walk ? WALK_FACTOR : 1);
  let travel = Math.max(0, t - (tok.startTime || 0)) * speed;
  for (let i = 1; i < pts.length; i++) {
    const seg = dist(pts[i - 1], pts[i]);
    if (travel <= seg) {
      const f = seg ? travel / seg : 0;
      return { x: pts[i - 1].x + (pts[i].x - pts[i - 1].x) * f, y: pts[i - 1].y + (pts[i].y - pts[i - 1].y) * f, moving: t >= (tok.startTime || 0) };
    }
    travel -= seg;
  }
  const last = pts[pts.length - 1];
  return { x: last.x, y: last.y, moving: false };
}

export function pathDuration(tok, k) {
  const pts = [tok.start, ...(tok.path || [])];
  let len = 0;
  for (let i = 1; i < pts.length; i++) len += dist(pts[i - 1], pts[i]);
  return len / (RUN_SPEED * k * (tok.walk ? WALK_FACTOR : 1));
}

export const isActive = (ab, t) => t >= ab.time && t < ab.time + ab.duration;

function segCircle(a, b, c, r) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const L = dx * dx + dy * dy || 1;
  const u = Math.max(0, Math.min(1, ((c.x - a.x) * dx + (c.y - a.y) * dy) / L));
  return Math.hypot(a.x + u * dx - c.x, a.y + u * dy - c.y) < r;
}

function segSeg(p1, p2, p3, p4) {
  const d = (p2.x - p1.x) * (p4.y - p3.y) - (p2.y - p1.y) * (p4.x - p3.x);
  if (!d) return false;
  const u = ((p3.x - p1.x) * (p4.y - p3.y) - (p3.y - p1.y) * (p4.x - p3.x)) / d;
  const v = ((p3.x - p1.x) * (p2.y - p1.y) - (p3.y - p1.y) * (p2.x - p1.x)) / d;
  return u >= 0 && u <= 1 && v >= 0 && v <= 1;
}

export function visionBlocked(a, b, abilities, t, k) {
  for (const ab of abilities) {
    if (!KINDS[ab.kind]?.blocks || !isActive(ab, t)) continue;
    if (ab.kind === 'wall' && ab.x2 !== undefined) {
      if (segSeg(a, b, { x: ab.x, y: ab.y }, { x: ab.x2, y: ab.y2 })) return true;
    } else if (segCircle(a, b, ab, KINDS[ab.kind].radius * k)) return true;
  }
  return false;
}

function blinded(pos, team, abilities, t, k) {
  return abilities.some(ab => ab.kind === 'flash' && ab.team !== team && isActive(ab, t) &&
    dist(pos, ab) < KINDS.flash.radius * k);
}

function inDamage(pos, team, abilities, t, k) {
  return abilities.some(ab => ab.kind === 'damage' && ab.team !== team && isActive(ab, t) &&
    dist(pos, ab) < KINDS.damage.radius * k);
}

// One simulated round. Returns kill events and the winner.
export function simulateRound(plan, { k, sight = 20, step = 0.25, random = Math.random, defender = 'enemy' } = {}) {
  const range = sight * UNITS_PER_METER * k;
  const toks = plan.tokens.map(tk => ({ tok: tk, alive: true }));
  const events = [];
  for (let t = 0; t < ROUND_TIME; t += step) {
    const live = toks.filter(x => x.alive);
    for (const x of live) x.pos = positionAt(x.tok, t, k);
    const allies = live.filter(x => x.tok.team === 'ally');
    const enemies = live.filter(x => x.tok.team === 'enemy');
    for (const a of allies) {
      for (const e of enemies) {
        if (!a.alive || !e.alive) continue;
        if (dist(a.pos, e.pos) > range) continue;
        if (visionBlocked(a.pos, e.pos, plan.abilities, t, k)) continue;
        // Duel: start even, then adjust by situation
        let p = 0.5;
        const reasons = [];
        const aBlind = blinded(a.pos, 'ally', plan.abilities, t, k);
        const eBlind = blinded(e.pos, 'enemy', plan.abilities, t, k);
        if (eBlind && !aBlind) { p = 0.9; reasons.push('ศัตรูโดนแฟลช'); }
        else if (aBlind && !eBlind) { p = 0.1; reasons.push('เราโดนแฟลช'); }
        else {
          if (a.pos.moving && !e.pos.moving) { p -= 0.15; reasons.push('ศัตรูถือมุม'); }
          if (e.pos.moving && !a.pos.moving) { p += 0.15; reasons.push('เราถือมุม'); }
          if (inDamage(e.pos, 'enemy', plan.abilities, t, k)) { p += 0.1; reasons.push('ศัตรูโดนสกิลดาเมจ'); }
          if (inDamage(a.pos, 'ally', plan.abilities, t, k)) { p -= 0.1; reasons.push('เราโดนสกิลดาเมจ'); }
          const na = allies.filter(x => x.alive && dist(x.pos, e.pos) <= range).length;
          const ne = enemies.filter(x => x.alive && dist(x.pos, a.pos) <= range).length;
          if (na !== ne) { p += 0.1 * (na - ne); reasons.push(na > ne ? 'เราคนเยอะกว่า' : 'ศัตรูคนเยอะกว่า'); }
        }
        p = Math.max(0.05, Math.min(0.95, p));
        const allyWins = random() < p;
        const loser = allyWins ? e : a;
        loser.alive = false;
        events.push({ t, winner: allyWins ? a.tok : e.tok, loser: loser.tok, at: { x: loser.pos.x, y: loser.pos.y }, p, reasons });
      }
    }
    if (!toks.some(x => x.alive && x.tok.team === 'ally') || !toks.some(x => x.alive && x.tok.team === 'enemy')) break;
  }
  const allyLeft = toks.filter(x => x.alive && x.tok.team === 'ally').length;
  const enemyLeft = toks.filter(x => x.alive && x.tok.team === 'enemy').length;
  // A wiped team loses; time running out without a wipe = the defending team wins
  const winner = !allyLeft ? 'enemy' : !enemyLeft ? 'ally' : defender;
  return { events, allyLeft, enemyLeft, winner };
}

export function monteCarlo(plan, opts, runs = 200, seed = 42) {
  const random = rng(seed);
  let wins = 0, allyLeft = 0, enemyLeft = 0;
  const deaths = new Map();
  const firstFight = new Map();
  let sample;
  for (let i = 0; i < runs; i++) {
    const r = simulateRound(plan, { ...opts, random });
    if (i === 0) sample = r;
    if (r.winner === 'ally') wins++;
    allyLeft += r.allyLeft; enemyLeft += r.enemyLeft;
    for (const ev of r.events) deaths.set(ev.loser.id, (deaths.get(ev.loser.id) || 0) + 1);
    if (r.events[0]) {
      const key = Math.round(r.events[0].t);
      firstFight.set(key, (firstFight.get(key) || 0) + 1);
    }
  }
  return {
    runs, winRate: wins / runs, avgAllyLeft: allyLeft / runs, avgEnemyLeft: enemyLeft / runs,
    deathRate: new Map([...deaths].map(([id, n]) => [id, n / runs])),
    firstFightTime: [...firstFight].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null,
    sample,
  };
}

// Game scale (Valorant defaults above). Another game calls this once before planning:
// runSpeed in game units/s, unitsPerMeter, roundTime in s, radii/durations per ability kind.
export let UNITS_PER_METER = 100;
export function configureGame({ runSpeed, unitsPerMeter, roundTime, kinds = {}, durations = {} } = {}) {
  if (runSpeed) RUN_SPEED = runSpeed;
  if (unitsPerMeter) UNITS_PER_METER = unitsPerMeter;
  if (roundTime) ROUND_TIME = roundTime;
  for (const [kind, r] of Object.entries(kinds)) if (KINDS[kind]) KINDS[kind].radius = r;
  for (const [kind, d] of Object.entries(durations)) if (KINDS[kind]) KINDS[kind].duration = d;
}
