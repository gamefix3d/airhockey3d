import test from 'node:test';
import assert from 'node:assert/strict';
import { AirHockeyGame, TABLE_HALF_D, TABLE_HALF_W, WIN_SCORE } from '../src/airhockey-engine.js';

test('bounces puck off side walls and clamps player mallet to own half', () => {
  const g = new AirHockeyGame();
  g.setPlayerTarget(10, -5);
  assert.ok(g.p1Target.x < TABLE_HALF_W);
  assert.ok(g.p1Target.z > 0);

  g.puck = { x: TABLE_HALF_W - 0.1, z: -1.5, vx: 5, vz: 0 };
  g.step(0.05);
  assert.ok(g.puck.vx < 0);
});

test('scores goals and ends match at WIN_SCORE', () => {
  const g = new AirHockeyGame();
  for (let i = 0; i < WIN_SCORE; i++) {
    g.goalFreeze = 0;
    g.puck = { x: 0, z: -TABLE_HALF_D - 0.02, vx: 0, vz: -10 };
    const ev = g.step(0.05);
    assert.deepEqual(ev, { scoredBy: 0 });
  }
  assert.equal(g.scores[0], WIN_SCORE);
  assert.equal(g.winner, 0);
});
