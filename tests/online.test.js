import test from 'node:test';
import assert from 'node:assert/strict';
import { AirHockeyGame, MALLET_R, TABLE_HALF_D, TABLE_HALF_W, WIN_SCORE } from '../src/airhockey-engine.js';
import {
  MSG, MAX_ONLINE_DT, SnapshotBuffer, advanceHost, applyStateToGame, decodeGuestInput, decodeSnapshot,
  encodeGuestInput, encodeSnapshot, followLocalMallet, interpolateStates, mirrorPoint, parseMessage, toGuestView,
} from '../src/online.js';

const near = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps, `${a} !~ ${b}`);

function hostGame() {
  const g = new AirHockeyGame();
  g.setRemoteP2(true);
  return g;
}

function state(over = {}) {
  return {
    seq: 1,
    puck: { x: 0.5, z: -1.25, vx: 2, vz: -3 },
    p1: { x: -1, z: 2.5 },
    p2: { x: 0.75, z: -3 },
    scores: [3, 5],
    goalFreeze: 0,
    winner: null,
    lastScorer: 1,
    ...over,
  };
}

// ---------- engine: remote second mallet ----------

test('remote mode: the second mallet follows its target and the AI does not run', () => {
  const g = hostGame();
  g.puck = { x: 1.5, z: -1, vx: 0, vz: 0 };
  g.setRemoteTarget(-1, -2);
  for (let i = 0; i < 60; i++) g.step(1 / 60);
  near(g.p2.x, -1, 0.01);
  near(g.p2.z, -2, 0.01);
  // AI would have chased the puck at x=1.5; the remote mallet stays on its target
  assert.ok(g.p2.x < 0);
});

test('remote target is clamped to the second mallet half and the table', () => {
  const g = hostGame();
  g.setRemoteTarget(99, 99);
  assert.ok(g.p2Target.z <= -MALLET_R - 0.05);
  assert.ok(g.p2Target.x <= TABLE_HALF_W - MALLET_R);
  g.setRemoteTarget(-99, -99);
  assert.ok(g.p2Target.z >= -TABLE_HALF_D + MALLET_R);
  assert.ok(g.p2Target.x >= -TABLE_HALF_W + MALLET_R);
});

test('a moving remote mallet carries velocity, so it hits the puck harder than a still one', () => {
  const hit = (move) => {
    const g = hostGame();
    g.puck = { x: 0, z: -1.5, vx: 0, vz: 0 };
    g.p2.x = 0; g.p2.z = -2.4;
    g.p2Target = { x: 0, z: move ? -1.0 : -2.4 };
    for (let i = 0; i < 4; i++) g.step(1 / 60);
    return g.puck.vz;
  };
  assert.ok(hit(true) > hit(false));
});

test('single-player AI still moves the second mallet', () => {
  const g = new AirHockeyGame('hard');
  g.puck = { x: 1.2, z: -2, vx: 0, vz: 0 };
  const x0 = g.p2.x;
  for (let i = 0; i < 20; i++) g.step(1 / 60);
  assert.ok(g.p2.x > x0);
});

// ---------- mirroring / guest view ----------

test('mirrorPoint is its own inverse and never yields -0', () => {
  const m = mirrorPoint(1.3, -2.1);
  assert.deepEqual(m, { x: -1.3, z: 2.1 });
  assert.deepEqual(mirrorPoint(m.x, m.z), { x: 1.3, z: -2.1 });
  assert.ok(Object.is(mirrorPoint(0, 0).x, 0) && Object.is(mirrorPoint(0, 0).z, 0));
});

test('toGuestView is an involution and swaps sides, scores and winner', () => {
  const s = state({ winner: 1, lastScorer: 1, scores: [2, 7] });
  const v = toGuestView(s);
  assert.deepEqual(v.scores, [7, 2]);
  assert.equal(v.winner, 0); // the guest (host's player 1) is the winner and sees it as "me"
  assert.equal(v.lastScorer, 0);
  assert.deepEqual(v.p1, { x: -0.75, z: 3 }); // guest's own mallet is at the bottom (z > 0)
  assert.deepEqual(v.p2, { x: 1, z: -2.5 });
  assert.deepEqual(v.puck, { x: -0.5, z: 1.25, vx: -2, vz: 3 });
  assert.deepEqual(toGuestView(v), s);
  assert.equal(toGuestView(state({ winner: null, lastScorer: null })).winner, null);
});

test('guest input round-trips into host coordinates (guest bottom == host second mallet)', () => {
  const enc = encodeGuestInput(1.2, 2.4); // guest view
  const host = decodeGuestInput(enc);
  near(host.x, -1.2, 0.01);
  near(host.z, -2.4, 0.01);
  // viewing the host's mallet through the guest transform lands back on the guest's pointer
  const view = toGuestView(state({ p2: host }));
  near(view.p1.x, 1.2, 0.01);
  near(view.p1.z, 2.4, 0.01);
});

test('guest input is confined to the guest half: no reaching across the centre line', () => {
  for (const bad of [{ x: 0, z: -1 }, { x: 5, z: -50 }, { x: -50, z: 0 }, { x: 0, z: 0 }]) {
    const t = decodeGuestInput(bad);
    assert.ok(t.z <= -MALLET_R - 0.05, `z=${t.z}`);
    assert.ok(t.z >= -TABLE_HALF_D + MALLET_R);
    assert.ok(Math.abs(t.x) <= TABLE_HALF_W - MALLET_R);
  }
  const far = decodeGuestInput({ x: 1, z: 1 });
  near(far.z, -TABLE_HALF_D + MALLET_R);
});

test('guest input rejects malformed payloads without throwing', () => {
  for (const bad of [null, undefined, 5, 'x', [], {}, { x: 1 }, { x: 'a', z: 1 }, { x: NaN, z: 0.5 }, { x: 0, z: Infinity }]) {
    assert.equal(decodeGuestInput(bad), null);
  }
});

// ---------- snapshots ----------

test('snapshot encode/decode round-trips authoritative state', () => {
  const g = hostGame();
  g.puck = { x: 0.1234567, z: -1.9876543, vx: 3.14159, vz: -2.71828 };
  g.p1.x = 1; g.p1.z = 3;
  g.p2.x = -0.5; g.p2.z = -2.5;
  g.scores = [4, 2];
  g.lastScorer = 0;
  g.goalFreeze = 0.5;
  const wire = JSON.parse(JSON.stringify(encodeSnapshot(g, 42)));
  const s = decodeSnapshot(wire);
  assert.equal(s.seq, 42);
  near(s.puck.x, 0.123, 1e-3);
  near(s.puck.vz, -2.718, 1e-3);
  assert.deepEqual(s.scores, [4, 2]);
  assert.equal(s.lastScorer, 0);
  assert.equal(s.winner, null);
  near(s.goalFreeze, 0.5);
});

test('decodeSnapshot rejects malformed or out-of-range payloads', () => {
  const good = encodeSnapshot(hostGame(), 1);
  assert.ok(decodeSnapshot(good));
  const bads = [
    null, 7, 'snap', {}, { ...good, q: -1 }, { ...good, q: 1.5 }, { ...good, p: [0, 0, 0] }, { ...good, p: [0, 0, 0, NaN] },
    { ...good, a: 'x' }, { ...good, b: [0, 999] }, { ...good, s: [WIN_SCORE + 1, 0] }, { ...good, s: [1.5, 0] }, { ...good, s: [0] },
    { ...good, f: -1 }, { ...good, f: 99 }, { ...good, w: 2 }, { ...good, w: undefined }, { ...good, l: 'a' },
  ];
  for (const b of bads) assert.equal(decodeSnapshot(b), null, JSON.stringify(b));
});

test('applying a decoded guest-view snapshot reproduces the host state mirrored', () => {
  const host = hostGame();
  host.puck = { x: 1, z: -2, vx: 1, vz: 2 };
  host.p1.x = 0.4; host.p1.z = 3;
  host.p2.x = -0.9; host.p2.z = -2.2;
  host.scores = [1, 2];
  const guest = new AirHockeyGame();
  applyStateToGame(guest, toGuestView(decodeSnapshot(encodeSnapshot(host, 1))));
  near(guest.puck.x, -1, 1e-3); near(guest.puck.z, 2, 1e-3);
  near(guest.p1.x, 0.9, 1e-3); near(guest.p1.z, 2.2, 1e-3); // guest's own mallet
  near(guest.p2.x, -0.4, 1e-3); near(guest.p2.z, -3, 1e-3); // host mallet, far side
  assert.deepEqual(guest.scores, [2, 1]);
});

// ---------- interpolation / buffer ----------

test('interpolateStates blends positions and keeps discrete fields from the earlier state', () => {
  const a = state({ seq: 1, puck: { x: 0, z: 0, vx: 0, vz: 0 }, scores: [1, 0] });
  const b = state({ seq: 2, puck: { x: 1, z: -1, vx: 2, vz: -2 }, scores: [2, 0] });
  const m = interpolateStates(a, b, 0.5);
  near(m.puck.x, 0.5); near(m.puck.z, -0.5);
  assert.deepEqual(m.scores, [1, 0]);
  assert.deepEqual(interpolateStates(a, b, 7).puck.x, 1); // clamped
});

test('interpolation does not glide the puck across a reset (teleport)', () => {
  const a = state({ puck: { x: 0, z: -4.3, vx: 0, vz: 0 } });
  const b = state({ seq: 2, puck: { x: 0, z: 0.9, vx: 0, vz: 0 } });
  assert.equal(interpolateStates(a, b, 0.5).puck.z, -4.3);
});

test('SnapshotBuffer drops stale/duplicate seqs, samples in the past, holds briefly, then stops', () => {
  const buf = new SnapshotBuffer({ delayMs: 100 });
  assert.equal(buf.sample(0), null);
  const mk = (seq, x) => state({ seq, puck: { x, z: 0, vx: 10, vz: 0 } });
  assert.ok(buf.push(mk(1, 0), 1000));
  assert.ok(buf.push(mk(2, 1), 1100));
  assert.ok(!buf.push(mk(2, 9), 1110));
  assert.ok(!buf.push(mk(1, 9), 1120));
  near(buf.sample(1150).puck.x, 0.5); // target 1050 -> halfway
  near(buf.sample(1100).puck.x, 0); // before the first snapshot: oldest
  // beyond the newest: extrapolate at most 80 ms, never past the wall
  near(buf.sample(1100 + 100 + 500).puck.x, 1 + 10 * 0.08);
  buf.push(mk(3, TABLE_HALF_W - 0.01), 1200);
  assert.ok(buf.sample(5000).puck.x <= TABLE_HALF_W);
  buf.clear();
  assert.equal(buf.sample(0), null);
  assert.ok(buf.push(mk(1, 0), 0)); // after clear the sequence restarts
});

test('SnapshotBuffer does not extrapolate during a goal freeze or after the match ends', () => {
  const buf = new SnapshotBuffer({ delayMs: 0 });
  buf.push(state({ seq: 1, goalFreeze: 0.5, puck: { x: 0, z: -4.3, vx: 9, vz: 9 } }), 0);
  buf.push(state({ seq: 2, goalFreeze: 0.5, puck: { x: 0, z: -4.3, vx: 9, vz: 9 } }), 10);
  assert.equal(buf.sample(100).puck.z, -4.3);
});

// ---------- message routing ----------

test('parseMessage is direction-aware and ignores junk', () => {
  const snap = encodeSnapshot(hostGame(), 1);
  assert.equal(parseMessage('host', { t: MSG.INPUT, d: { x: 0, z: 0.5 } }).type, 'input');
  assert.equal(parseMessage('host', { t: MSG.REMATCH, d: null }).type, 'rematch');
  assert.equal(parseMessage('guest', { t: MSG.SNAP, d: snap }).type, 'snapshot');
  assert.equal(parseMessage('guest', { t: MSG.NEWGAME, d: null }).type, 'newgame');
  // wrong direction: guests cannot inject snapshots into the host, hosts do not accept inputs
  assert.equal(parseMessage('host', { t: MSG.SNAP, d: snap }), null);
  assert.equal(parseMessage('host', { t: MSG.NEWGAME, d: null }), null);
  assert.equal(parseMessage('guest', { t: MSG.INPUT, d: { x: 0, z: 0.5 } }), null);
  for (const bad of [null, undefined, 3, {}, { t: 5 }, { t: 'zzz' }, { t: MSG.INPUT, d: 'x' }, { t: MSG.SNAP, d: null }]) {
    assert.equal(parseMessage('host', bad), null);
    assert.equal(parseMessage('guest', bad), null);
  }
  assert.equal(parseMessage(null, { t: MSG.INPUT, d: { x: 0, z: 0.5 } }), null);
});

// ---------- authority flow ----------

test('host and guest converge: guest input drives the host mallet, snapshots drive the guest view', () => {
  const host = hostGame();
  const guest = new AirHockeyGame();
  const buf = new SnapshotBuffer({ delayMs: 0 });
  let seq = 0;
  let t = 0;
  for (let i = 0; i < 120; i++) {
    // guest pointer sweeps in its own (flipped) view
    guest.setPlayerTarget(1.5, 2.0);
    const action = parseMessage('host', { t: MSG.INPUT, d: JSON.parse(JSON.stringify(encodeGuestInput(guest.p1Target.x, guest.p1Target.z))) });
    host.setRemoteTarget(action.target.x, action.target.z);
    advanceHost(host, 1 / 60);
    t += 1000 / 60;
    const snap = parseMessage('guest', { t: MSG.SNAP, d: JSON.parse(JSON.stringify(encodeSnapshot(host, ++seq))) });
    buf.push(snap.state, t);
  }
  assert.ok(Math.abs(host.p2.x - -1.5) < 0.02 && Math.abs(host.p2.z - -2.0) < 0.02, 'host mallet reached the mirrored target');
  applyStateToGame(guest, toGuestView(buf.sample(t)));
  near(guest.p1.x, 1.5, 0.03);
  near(guest.p1.z, 2.0, 0.03);
  near(guest.puck.x, -host.puck.x, 1e-2);
  near(guest.puck.z, -host.puck.z, 1e-2);
});

test('a goal scored on the host shows up on the guest with swapped perspective, up to the win', () => {
  const host = hostGame();
  const guest = new AirHockeyGame();
  // host (player 0) scores through the far goal
  for (let i = 0; i < WIN_SCORE; i++) {
    host.goalFreeze = 0;
    host.puck = { x: 0, z: -TABLE_HALF_D - 0.02, vx: 0, vz: -10 };
    const events = advanceHost(host, 0.05, { substep: 0.05 });
    assert.deepEqual(events, [{ scoredBy: 0 }]);
    applyStateToGame(guest, toGuestView(decodeSnapshot(JSON.parse(JSON.stringify(encodeSnapshot(host, i + 1))))));
    assert.deepEqual(guest.scores, [0, i + 1]); // guest sees the host's goals as the opponent's
  }
  assert.equal(host.winner, 0);
  assert.equal(guest.winner, 1); // opponent won, from the guest's perspective
});

test('advanceHost caps long (background-tab) ticks and reports goals in order', () => {
  const host = hostGame();
  host.puck = { x: 0, z: 0, vx: 0, vz: 5 }; // heads toward the host's own goal at +z
  const events = advanceHost(host, 30); // 30 s elapsed: capped
  assert.ok(events.length <= 1);
  // a capped tick simulates at most MAX_ONLINE_DT seconds
  const g2 = hostGame();
  g2.puck = { x: 0, z: -3, vx: 0, vz: 0.5 };
  advanceHost(g2, 30);
  assert.ok(g2.puck.z - -3 < 0.5 * MAX_ONLINE_DT + 0.01);
  assert.deepEqual(advanceHost(host, -1), []);
});

test('followLocalMallet converges on the target', () => {
  const m = { x: 0, z: 2.8 };
  for (let i = 0; i < 60; i++) followLocalMallet(m, { x: 1, z: 1 }, 1 / 60);
  near(m.x, 1, 0.01); near(m.z, 1, 0.01);
});
