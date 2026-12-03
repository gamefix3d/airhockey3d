export const TABLE_HALF_W = 2.4;
export const TABLE_HALF_D = 4.2;
export const GOAL_HALF_W = 1.05;
export const PUCK_R = 0.22;
export const MALLET_R = 0.34;
export const WIN_SCORE = 7;

export class AirHockeyGame {
  constructor(difficulty = 'normal') {
    this.difficulty = difficulty;
    this.remoteP2 = false; // online play: the second mallet follows p2Target instead of the AI
    this.reset(difficulty);
  }

  setRemoteP2(on) {
    this.remoteP2 = !!on;
  }

  reset(difficulty = this.difficulty) {
    this.difficulty = difficulty;
    this.scores = [0, 0]; // [Human (z > 0), AI (z < 0)]
    this.winner = null;
    this.goalFreeze = 0;
    this.lastScorer = null;
    this.p1 = { x: 0, z: 2.8, vx: 0, vz: 0 };
    this.p1Target = { x: 0, z: 2.8 };
    this.p2 = { x: 0, z: -2.8, vx: 0, vz: 0 };
    this.p2Target = { x: 0, z: -2.8 };
    this.resetPuck(0);
  }

  resetPuck(serveTo = 0) {
    this.puck = {
      x: 0,
      z: serveTo === 0 ? 0.9 : -0.9,
      vx: 0,
      vz: 0,
    };
  }

  setPlayerTarget(x, z) {
    this.p1Target.x = Math.max(-TABLE_HALF_W + MALLET_R, Math.min(TABLE_HALF_W - MALLET_R, x));
    this.p1Target.z = Math.max(MALLET_R + 0.05, Math.min(TABLE_HALF_D - MALLET_R, z));
  }

  // Online guest input, already mapped into table coordinates; clamped to the second mallet's half.
  setRemoteTarget(x, z) {
    this.p2Target.x = Math.max(-TABLE_HALF_W + MALLET_R, Math.min(TABLE_HALF_W - MALLET_R, x));
    this.p2Target.z = Math.max(-TABLE_HALF_D + MALLET_R, Math.min(-MALLET_R - 0.05, z));
  }

  _followTarget(m, target, dt) {
    const prevX = m.x;
    const prevZ = m.z;
    const lerp = Math.min(1, dt * 24);
    m.x += (target.x - m.x) * lerp;
    m.z += (target.z - m.z) * lerp;
    m.vx = (m.x - prevX) / Math.max(dt, 0.001);
    m.vz = (m.z - prevZ) / Math.max(dt, 0.001);
  }

  // AI striker movement (realistic capped speed & defense/attack logic)
  _stepAI(dt) {
    const aiSpeed = this.difficulty === 'hard' ? 6.0 : this.difficulty === 'easy' ? 2.6 : 4.1;
    let targetX = Math.max(-GOAL_HALF_W * 0.85, Math.min(GOAL_HALF_W * 0.85, this.puck.x));
    let targetZ = -3.35;
    if (this.puck.z < 0 && this.puck.z > this.p2.z + 0.1) {
      targetX = this.puck.x;
      targetZ = Math.min(-MALLET_R - 0.1, this.puck.z);
    }

    const dxAI = targetX - this.p2.x;
    const dzAI = targetZ - this.p2.z;
    const dAI = Math.hypot(dxAI, dzAI) || 1;
    const move = Math.min(dAI, aiSpeed * dt);
    this.p2.vx = dAI > 0.02 ? (dxAI / dAI) * aiSpeed : 0;
    this.p2.vz = dAI > 0.02 ? (dzAI / dAI) * aiSpeed : 0;
    this.p2.x = Math.max(-TABLE_HALF_W + MALLET_R, Math.min(TABLE_HALF_W - MALLET_R, this.p2.x + (dxAI / dAI) * move));
    this.p2.z = Math.max(-TABLE_HALF_D + MALLET_R, Math.min(-MALLET_R - 0.05, this.p2.z + (dzAI / dAI) * move));
  }

  step(dt) {
    if (this.winner !== null) return null;

    if (this.goalFreeze > 0) {
      this.goalFreeze -= dt;
      this._followTarget(this.p1, this.p1Target, dt);
      if (this.remoteP2) this._followTarget(this.p2, this.p2Target, dt);
      if (this.goalFreeze <= 0) {
        this.goalFreeze = 0;
        this.resetPuck(this.lastScorer === 0 ? 1 : 0);
      }
      return null;
    }

    // Update human mallet smoothly toward pointer target
    this._followTarget(this.p1, this.p1Target, dt);

    if (this.remoteP2) {
      this._followTarget(this.p2, this.p2Target, dt);
    } else {
      this._stepAI(dt);
    }

    // Puck movement + air cushion friction
    this.puck.x += this.puck.vx * dt;
    this.puck.z += this.puck.vz * dt;
    const damp = Math.pow(0.99, dt * 60);
    this.puck.vx *= damp;
    this.puck.vz *= damp;

    // Side walls
    if (this.puck.x < -TABLE_HALF_W + PUCK_R) {
      this.puck.x = -TABLE_HALF_W + PUCK_R;
      this.puck.vx = Math.abs(this.puck.vx) * 0.92;
    } else if (this.puck.x > TABLE_HALF_W - PUCK_R) {
      this.puck.x = TABLE_HALF_W - PUCK_R;
      this.puck.vx = -Math.abs(this.puck.vx) * 0.92;
    }

    // End walls & goals
    if (this.puck.z < -TABLE_HALF_D + PUCK_R) {
      if (Math.abs(this.puck.x) < GOAL_HALF_W - PUCK_R * 0.25) {
        if (this.puck.z < -TABLE_HALF_D - PUCK_R * 0.2) {
          this.scores[0] += 1;
          this.lastScorer = 0;
          this.puck.vx = 0;
          this.puck.vz = 0;
          if (this.scores[0] >= WIN_SCORE) this.winner = 0;
          else this.goalFreeze = 0.95;
          return { scoredBy: 0 };
        }
      } else {
        this.puck.z = -TABLE_HALF_D + PUCK_R;
        this.puck.vz = Math.abs(this.puck.vz) * 0.92;
      }
    } else if (this.puck.z > TABLE_HALF_D - PUCK_R) {
      if (Math.abs(this.puck.x) < GOAL_HALF_W - PUCK_R * 0.25) {
        if (this.puck.z > TABLE_HALF_D + PUCK_R * 0.2) {
          this.scores[1] += 1;
          this.lastScorer = 1;
          this.puck.vx = 0;
          this.puck.vz = 0;
          if (this.scores[1] >= WIN_SCORE) this.winner = 1;
          else this.goalFreeze = 0.95;
          return { scoredBy: 1 };
        }
      } else {
        this.puck.z = TABLE_HALF_D - PUCK_R;
        this.puck.vz = -Math.abs(this.puck.vz) * 0.92;
      }
    }

    // Mallet collisions
    for (const m of [this.p1, this.p2]) {
      const dx = this.puck.x - m.x;
      const dz = this.puck.z - m.z;
      const dist = Math.hypot(dx, dz);
      const minDist = PUCK_R + MALLET_R;
      if (dist < minDist && dist > 0.0001) {
        const nx = dx / dist;
        const nz = dz / dist;
        this.puck.x = m.x + nx * minDist;
        this.puck.z = m.z + nz * minDist;

        const rvx = this.puck.vx - m.vx * 0.75;
        const rvz = this.puck.vz - m.vz * 0.75;
        const vn = rvx * nx + rvz * nz;
        if (vn < 0) {
          this.puck.vx -= 1.8 * vn * nx;
          this.puck.vz -= 1.8 * vn * nz;
        }
        const spd = Math.hypot(this.puck.vx, this.puck.vz);
        if (spd < 4.5) {
          this.puck.vx += nx * 4.5;
          this.puck.vz += nz * 4.5;
        } else if (spd > 15) {
          this.puck.vx = (this.puck.vx / spd) * 15;
          this.puck.vz = (this.puck.vz / spd) * 15;
        }
      }
    }
    return null;
  }
}
