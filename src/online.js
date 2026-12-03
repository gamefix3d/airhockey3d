// Pure protocol logic for Online (P2P) Air Hockey. No DOM, no networking.
//
// The host owns the simulation. The guest plays the engine's second mallet (far side, z < 0) but
// sees the table rotated 180° so their own mallet is at the bottom ("guest view"):
//   view = (-x, -z), the players swap roles and the scores / winner / lastScorer swap with them.
// That transform is an involution, so the same function maps host -> guest and guest -> host.
import { MALLET_R, TABLE_HALF_D, TABLE_HALF_W, WIN_SCORE } from './airhockey-engine.js';

export const MSG = {
  INPUT: 'in', // guest -> host: guest mallet target (normalised, guest view)
  SNAP: 'snap', // host -> guest: authoritative state snapshot
  NEWGAME: 'newgame', // host -> guest: a new match started
  REMATCH: 'rematch', // guest -> host: please start a new match
};

export const SNAPSHOT_HZ = 30;
export const INPUT_HZ = 40;
export const INTERP_DELAY_MS = 90;
export const MAX_EXTRAPOLATE_S = 0.08;
export const MAX_ONLINE_DT = 0.25; // cap for one host tick (hidden tabs deliver few, long ticks)
export const SUBSTEP_DT = 1 / 60;
const TELEPORT_DIST = 1.5; // puck moved farther than this between snapshots = reset, not motion
const MAX_ABS = 50; // generous bound for positions/velocities; real values are well below

const isNum = (n) => typeof n === 'number' && Number.isFinite(n);
const r3 = (n) => Math.round(n * 1000) / 1000;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const isSide = (v) => v === null || v === 0 || v === 1;
const isCoords = (a, len) => Array.isArray(a) && a.length === len && a.every((n) => isNum(n) && Math.abs(n) <= MAX_ABS);

// Local player index (into the host's scores array) for a session role.
export const playerIndex = (role) => (role === 'guest' ? 1 : 0);

export function mirrorPoint(x, z) {
  return { x: -x + 0, z: -z + 0 }; // "+ 0" turns -0 into 0
}

// ---------- guest input ----------

// Guest view coordinates (own mallet at z > 0) -> normalised wire form: x in [-1, 1], z in [0, 1].
export function encodeGuestInput(viewX, viewZ) {
  return {
    x: r3(clamp(viewX / TABLE_HALF_W, -1, 1)),
    z: r3(clamp(viewZ / TABLE_HALF_D, 0, 1)),
  };
}

// Validate a guest input payload and map it to host table coordinates, clamped to the guest's half
// (the far half, z < 0) so a modified client cannot reach across the centre line or off the table.
export function decodeGuestInput(d) {
  if (!d || typeof d !== 'object' || !isNum(d.x) || !isNum(d.z)) return null;
  const nx = clamp(d.x, -1, 1);
  const nz = clamp(d.z, 0, 1);
  const m = mirrorPoint(nx * TABLE_HALF_W, nz * TABLE_HALF_D);
  return {
    x: clamp(m.x, -TABLE_HALF_W + MALLET_R, TABLE_HALF_W - MALLET_R),
    z: clamp(m.z, -TABLE_HALF_D + MALLET_R, -MALLET_R - 0.05),
  };
}

// ---------- snapshots ----------

// Host game -> wire payload (compact arrays, rounded).
export function encodeSnapshot(game, seq) {
  const q = (n) => r3(n);
  return {
    q: seq,
    p: [q(game.puck.x), q(game.puck.z), q(game.puck.vx), q(game.puck.vz)],
    a: [q(game.p1.x), q(game.p1.z)],
    b: [q(game.p2.x), q(game.p2.z)],
    s: [game.scores[0], game.scores[1]],
    f: r3(game.goalFreeze),
    w: game.winner,
    l: game.lastScorer,
  };
}

// Wire payload -> validated host-frame state object, or null when malformed.
export function decodeSnapshot(d) {
  if (!d || typeof d !== 'object') return null;
  if (!Number.isInteger(d.q) || d.q < 0) return null;
  if (!isCoords(d.p, 4) || !isCoords(d.a, 2) || !isCoords(d.b, 2)) return null;
  if (!Array.isArray(d.s) || d.s.length !== 2 || !d.s.every((n) => Number.isInteger(n) && n >= 0 && n <= WIN_SCORE)) return null;
  if (!isNum(d.f) || d.f < 0 || d.f > 5) return null;
  if (!isSide(d.w) || !isSide(d.l)) return null;
  return {
    seq: d.q,
    puck: { x: d.p[0], z: d.p[1], vx: d.p[2], vz: d.p[3] },
    p1: { x: d.a[0], z: d.a[1] },
    p2: { x: d.b[0], z: d.b[1] },
    scores: [d.s[0], d.s[1]],
    goalFreeze: d.f,
    winner: d.w,
    lastScorer: d.l,
  };
}

const flipSide = (v) => (v === null ? null : 1 - v);

// Host-frame state <-> guest-view state (involution).
export function toGuestView(s) {
  const m = (p) => ({ ...p, ...mirrorPoint(p.x, p.z) });
  const mv = (p) => {
    const out = m(p);
    if ('vx' in p) { out.vx = -p.vx + 0; out.vz = -p.vz + 0; }
    return out;
  };
  return {
    seq: s.seq,
    puck: mv(s.puck),
    p1: mv(s.p2),
    p2: mv(s.p1),
    scores: [s.scores[1], s.scores[0]],
    goalFreeze: s.goalFreeze,
    winner: flipSide(s.winner),
    lastScorer: flipSide(s.lastScorer),
  };
}

// Writes a state object (host frame, or guest view on the guest) into an AirHockeyGame for rendering/HUD.
export function applyStateToGame(game, s) {
  game.puck.x = s.puck.x; game.puck.z = s.puck.z; game.puck.vx = s.puck.vx; game.puck.vz = s.puck.vz;
  game.p1.x = s.p1.x; game.p1.z = s.p1.z;
  game.p2.x = s.p2.x; game.p2.z = s.p2.z;
  game.scores[0] = s.scores[0]; game.scores[1] = s.scores[1];
  game.goalFreeze = s.goalFreeze;
  game.winner = s.winner;
  game.lastScorer = s.lastScorer;
}

const lerp = (a, b, t) => a + (b - a) * t;

// Interpolates between two decoded states (t in [0, 1]). Discrete fields come from the earlier state.
export function interpolateStates(a, b, t) {
  const k = clamp(t, 0, 1);
  const jump = Math.hypot(b.puck.x - a.puck.x, b.puck.z - a.puck.z) > TELEPORT_DIST;
  const puck = jump
    ? { ...(k < 1 ? a.puck : b.puck) }
    : { x: lerp(a.puck.x, b.puck.x, k), z: lerp(a.puck.z, b.puck.z, k), vx: lerp(a.puck.vx, b.puck.vx, k), vz: lerp(a.puck.vz, b.puck.vz, k) };
  return {
    seq: a.seq,
    puck,
    p1: { x: lerp(a.p1.x, b.p1.x, k), z: lerp(a.p1.z, b.p1.z, k) },
    p2: { x: lerp(a.p2.x, b.p2.x, k), z: lerp(a.p2.z, b.p2.z, k) },
    scores: [...a.scores],
    goalFreeze: a.goalFreeze,
    winner: a.winner,
    lastScorer: a.lastScorer,
  };
}

// Holds recent snapshots (host frame) and samples them a little in the past for smooth motion.
export class SnapshotBuffer {
  constructor({ delayMs = INTERP_DELAY_MS, max = 24 } = {}) {
    this.delayMs = delayMs;
    this.max = max;
    this.items = [];
    this.lastSeq = -1;
  }

  clear() {
    this.items = [];
    this.lastSeq = -1;
  }

  push(state, atMs) {
    if (state.seq <= this.lastSeq) return false;
    this.lastSeq = state.seq;
    this.items.push({ state, t: atMs });
    if (this.items.length > this.max) this.items.shift();
    return true;
  }

  get latest() {
    return this.items.length ? this.items[this.items.length - 1].state : null;
  }

  sample(nowMs) {
    const n = this.items.length;
    if (!n) return null;
    const target = nowMs - this.delayMs;
    if (n === 1 || target <= this.items[0].t) return this.items[0].state;
    const last = this.items[n - 1];
    if (target >= last.t) return this._hold(last.state, (target - last.t) / 1000);
    for (let i = n - 1; i > 0; i--) {
      const a = this.items[i - 1];
      const b = this.items[i];
      if (target >= a.t) return interpolateStates(a.state, b.state, (target - a.t) / Math.max(1, b.t - a.t));
    }
    return this.items[0].state;
  }

  // Short dead-reckoning for the puck when snapshots are late; never past the walls.
  _hold(state, overS) {
    const e = Math.min(overS, MAX_EXTRAPOLATE_S);
    if (e <= 0 || state.goalFreeze > 0 || state.winner !== null) return state;
    return {
      ...state,
      puck: {
        ...state.puck,
        x: clamp(state.puck.x + state.puck.vx * e, -TABLE_HALF_W, TABLE_HALF_W),
        z: clamp(state.puck.z + state.puck.vz * e, -TABLE_HALF_D, TABLE_HALF_D),
      },
    };
  }
}

// ---------- message routing ----------

// Direction-aware validation of an incoming {t, d}. Returns a typed action or null (ignore).
export function parseMessage(role, msg) {
  if (!msg || typeof msg !== 'object' || typeof msg.t !== 'string') return null;
  if (role === 'host') {
    if (msg.t === MSG.INPUT) {
      const target = decodeGuestInput(msg.d);
      return target ? { type: 'input', target } : null;
    }
    if (msg.t === MSG.REMATCH) return { type: 'rematch' };
    return null;
  }
  if (role === 'guest') {
    if (msg.t === MSG.SNAP) {
      const state = decodeSnapshot(msg.d);
      return state ? { type: 'snapshot', state } : null;
    }
    if (msg.t === MSG.NEWGAME) return { type: 'newgame' };
  }
  return null;
}

// ---------- host stepping ----------

// Advances the authoritative simulation by `elapsed` seconds (capped), in fixed substeps.
// Returns the goal events that happened, in order: [{ scoredBy }].
export function advanceHost(game, elapsed, { maxDt = MAX_ONLINE_DT, substep = SUBSTEP_DT } = {}) {
  let left = Math.min(Math.max(0, elapsed), maxDt);
  const events = [];
  while (left > 1e-9) {
    const dt = Math.min(substep, left);
    left -= dt;
    const ev = game.step(dt);
    if (ev) events.push(ev);
  }
  return events;
}

// Smooths the guest's own (locally predicted) mallet toward its target like the engine does.
export function followLocalMallet(mallet, target, dt) {
  const k = Math.min(1, dt * 24);
  mallet.x += (target.x - mallet.x) * k;
  mallet.z += (target.z - mallet.z) * k;
}
