export const TABLE_HALF_W = 2.4;
export const TABLE_HALF_D = 4.2;
export const GOAL_HALF_W = 0.95;
export const PUCK_R = 0.22;
export const MALLET_R = 0.34;
export const WIN_SCORE = 7;

export class AirHockeyGame {
  constructor(difficulty = 'normal') {
    this.difficulty = difficulty;
    this.reset(difficulty);
  }

  reset(difficulty = this.difficulty) {
    this.difficulty = difficulty;
    this.scores = [0, 0]; // [Human (z > 0), AI (z < 0)]
    this.winner = null;
    this.p1 = { x: 0, z: 2.8, vx: 0, vz: 0 };
    this.p2 = { x: 0, z: -2.8, vx: 0, vz: 0 };
    this.resetPuck(1);
  }

  resetPuck(towardPlayer = 1) {
    this.puck = {
      x: 0,
      z: towardPlayer === 0 ? 0.6 : -0.6,
      vx: (Math.random() - 0.5) * 1.2,
      vz: towardPlayer === 0 ? 2.2 : -2.2,
    };
  }

  setPlayerTarget(x, z) {
    const nx = Math.max(-TABLE_HALF_W + MALLET_R, Math.min(TABLE_HALF_W - MALLET_R, x));
    const nz = Math.max(MALLET_R + 0.05, Math.min(TABLE_HALF_D - MALLET_R, z));
    this.p1.vx = (nx - this.p1.x) * 18;
    this.p1.vz = (nz - this.p1.z) * 18;
    this.p1.x = nx;
    this.p1.z = nz;
  }

  step(dt) {
    if (this.winner !== null) return null;

    // AI striker movement
    const aiSpeed = this.difficulty === 'hard' ? 7.5 : this.difficulty === 'easy' ? 3.5 : 5.2;
    let targetX = this.puck.x;
    let targetZ = this.puck.z < 0 ? Math.max(-TABLE_HALF_D + MALLET_R, this.puck.z - 0.1) : -3.1;
    if (this.puck.z > 0) targetX = Math.max(-1.1, Math.min(1.1, this.puck.x * 0.6));

    const dxAI = targetX - this.p2.x;
    const dzAI = targetZ - this.p2.z;
    const dAI = Math.hypot(dxAI, dzAI) || 1;
    const move = Math.min(dAI, aiSpeed * dt);
    this.p2.vx = (dxAI / dAI) * aiSpeed;
    this.p2.vz = (dzAI / dAI) * aiSpeed;
    this.p2.x = Math.max(-TABLE_HALF_W + MALLET_R, Math.min(TABLE_HALF_W - MALLET_R, this.p2.x + (dxAI / dAI) * move));
    this.p2.z = Math.max(-TABLE_HALF_D + MALLET_R, Math.min(-MALLET_R - 0.05, this.p2.z + (dzAI / dAI) * move));

    // Puck movement + air cushion friction
    this.puck.x += this.puck.vx * dt;
    this.puck.z += this.puck.vz * dt;
    const damp = Math.pow(0.985, dt * 60);
    this.puck.vx *= damp;
    this.puck.vz *= damp;

    // Side walls
    if (this.puck.x < -TABLE_HALF_W + PUCK_R) {
      this.puck.x = -TABLE_HALF_W + PUCK_R;
      this.puck.vx = Math.abs(this.puck.vx) * 0.94;
    } else if (this.puck.x > TABLE_HALF_W - PUCK_R) {
      this.puck.x = TABLE_HALF_W - PUCK_R;
      this.puck.vx = -Math.abs(this.puck.vx) * 0.94;
    }

    // End walls & goals
    if (this.puck.z < -TABLE_HALF_D + PUCK_R) {
      if (Math.abs(this.puck.x) < GOAL_HALF_W) {
        this.scores[0] += 1;
        if (this.scores[0] >= WIN_SCORE) this.winner = 0;
        else this.resetPuck(1);
        return { scoredBy: 0 };
      }
      this.puck.z = -TABLE_HALF_D + PUCK_R;
      this.puck.vz = Math.abs(this.puck.vz) * 0.94;
    } else if (this.puck.z > TABLE_HALF_D - PUCK_R) {
      if (Math.abs(this.puck.x) < GOAL_HALF_W) {
        this.scores[1] += 1;
        if (this.scores[1] >= WIN_SCORE) this.winner = 1;
        else this.resetPuck(0);
        return { scoredBy: 1 };
      }
      this.puck.z = TABLE_HALF_D - PUCK_R;
      this.puck.vz = -Math.abs(this.puck.vz) * 0.94;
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

        const rvx = this.puck.vx - m.vx * 0.6;
        const rvz = this.puck.vz - m.vz * 0.6;
        const vn = rvx * nx + rvz * nz;
        if (vn < 0) {
          this.puck.vx -= 1.85 * vn * nx;
          this.puck.vz -= 1.85 * vn * nz;
        }
        // Cap max puck speed
        const spd = Math.hypot(this.puck.vx, this.puck.vz);
        if (spd > 14) {
          this.puck.vx = (this.puck.vx / spd) * 14;
          this.puck.vz = (this.puck.vz / spd) * 14;
        }
      }
    }
    return null;
  }
}
