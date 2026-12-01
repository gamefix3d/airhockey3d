import * as THREE from 'three';
import { GOAL_HALF_W, MALLET_R, PUCK_R, TABLE_HALF_D, TABLE_HALF_W } from './airhockey-engine.js';
import { getRinkTheme } from './themes.js';

function makeRinkTexture(surfaceHex, trimHex) {
  const W = 512, H = 1024;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const ctx = c.getContext('2d');
  ctx.fillStyle = surfaceHex;
  ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = trimHex;
  ctx.lineWidth = 6;
  ctx.beginPath(); ctx.moveTo(0, H / 2); ctx.lineTo(W, H / 2); ctx.stroke();
  ctx.beginPath(); ctx.arc(W / 2, H / 2, 72, 0, Math.PI * 2); ctx.stroke();
  ctx.beginPath(); ctx.arc(W / 2, 0, 95, 0, Math.PI); ctx.stroke();
  ctx.beginPath(); ctx.arc(W / 2, H, 95, Math.PI, Math.PI * 2); ctx.stroke();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class AirHockeyRenderer {
  constructor(canvas, prefs, onPointerMove) {
    this.canvas = canvas;
    this.theme = getRinkTheme(prefs.rinkId);
    this.onPointerMove = onPointerMove;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(45, 1, 0.1, 100);
    this.camera.position.set(0, 8.8, 7.6);
    this.camera.lookAt(0, 0, 0.4);

    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;

    this.scene.add(new THREE.HemisphereLight(0xf8fafc, 0x0f172a, 0.95));
    const key = new THREE.DirectionalLight(0xffffff, 1.4);
    key.position.set(4, 12, 6);
    key.castShadow = true;
    this.scene.add(key);

    this._buildTable();
    this._setupPointer();
    this.resize();
  }

  _buildTable() {
    this.surfaceMat = new THREE.MeshStandardMaterial({
      map: makeRinkTexture('#' + this.theme.surface.toString(16).padStart(6, '0'), '#' + this.theme.trim.toString(16).padStart(6, '0')),
      roughness: 0.25,
    });
    this.surface = new THREE.Mesh(new THREE.PlaneGeometry(TABLE_HALF_W * 2, TABLE_HALF_D * 2), this.surfaceMat);
    this.surface.rotation.x = -Math.PI / 2;
    this.surface.receiveShadow = true;
    this.scene.add(this.surface);

    this.railMat = new THREE.MeshStandardMaterial({ color: this.theme.rail, roughness: 0.45 });
    const railH = 0.32, railT = 0.22;
    const side = new THREE.BoxGeometry(railT, railH, TABLE_HALF_D * 2 + railT * 2);
    for (const sx of [-TABLE_HALF_W - railT / 2, TABLE_HALF_W + railT / 2]) {
      const m = new THREE.Mesh(side, this.railMat);
      m.position.set(sx, 0.12, 0);
      this.scene.add(m);
    }

    const segW = TABLE_HALF_W - GOAL_HALF_W + railT;
    const endGeo = new THREE.BoxGeometry(segW, railH, railT);
    for (const sz of [-TABLE_HALF_D - railT / 2, TABLE_HALF_D + railT / 2]) {
      for (const dir of [-1, 1]) {
        const m = new THREE.Mesh(endGeo, this.railMat);
        m.position.set(dir * (GOAL_HALF_W + segW / 2), 0.12, sz);
        this.scene.add(m);
      }
      // Goal pocket back & glowing goal line
      const goalBack = new THREE.Mesh(new THREE.BoxGeometry(GOAL_HALF_W * 2 + 0.2, railH * 0.8, 0.14), this.railMat);
      goalBack.position.set(0, 0.1, sz + (sz < 0 ? -0.45 : 0.45));
      this.scene.add(goalBack);

      const goalLine = new THREE.Mesh(
        new THREE.PlaneGeometry(GOAL_HALF_W * 2, 0.08),
        new THREE.MeshBasicMaterial({ color: sz < 0 ? 0xf43f5e : 0x38bdf8 })
      );
      goalLine.rotation.x = -Math.PI / 2;
      goalLine.position.set(0, 0.008, sz < 0 ? -TABLE_HALF_D : TABLE_HALF_D);
      this.scene.add(goalLine);
    }

    this.puckMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(PUCK_R, PUCK_R, 0.1, 24),
      new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.2 })
    );
    this.puckMesh.position.y = 0.05;
    this.puckMesh.castShadow = true;
    this.scene.add(this.puckMesh);

    const makeMallet = (col) => {
      const g = new THREE.Group();
      const mat = new THREE.MeshStandardMaterial({ color: col, roughness: 0.25, metalness: 0.3 });
      const base = new THREE.Mesh(new THREE.CylinderGeometry(MALLET_R, MALLET_R, 0.14, 24), mat);
      base.position.y = 0.07;
      const knob = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 0.22, 16), mat);
      knob.position.y = 0.22;
      g.add(base, knob);
      this.scene.add(g);
      return { g, mat };
    };
    const m1 = makeMallet(this.theme.p1);
    const m2 = makeMallet(this.theme.p2);
    this.p1Mesh = m1.g; this.p1Mat = m1.mat;
    this.p2Mesh = m2.g; this.p2Mat = m2.mat;
  }

  _setupPointer() {
    const ray = new THREE.Raycaster();
    const ptr = new THREE.Vector2();
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    const hit = new THREE.Vector3();

    this.canvas.addEventListener('pointermove', (e) => {
      const rect = this.canvas.getBoundingClientRect();
      ptr.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      ptr.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      ray.setFromCamera(ptr, this.camera);
      if (ray.ray.intersectPlane(plane, hit)) {
        this.onPointerMove(hit.x, hit.z);
      }
    });
  }

  sync(game) {
    this.puckMesh.position.set(game.puck.x, 0.05, game.puck.z);
    this.p1Mesh.position.set(game.p1.x, 0, game.p1.z);
    this.p2Mesh.position.set(game.p2.x, 0, game.p2.z);
  }

  setTheme(rinkId) {
    this.theme = getRinkTheme(rinkId);
    this.surfaceMat.map = makeRinkTexture('#' + this.theme.surface.toString(16).padStart(6, '0'), '#' + this.theme.trim.toString(16).padStart(6, '0'));
    this.surfaceMat.needsUpdate = true;
    this.railMat.color.setHex(this.theme.rail);
    this.p1Mat.color.setHex(this.theme.p1);
    this.p2Mat.color.setHex(this.theme.p2);
  }

  resize() {
    const p = this.canvas.parentElement;
    if (!p || !p.clientWidth || !p.clientHeight) return;
    this.camera.aspect = p.clientWidth / p.clientHeight;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(p.clientWidth, p.clientHeight, false);
  }

  render() {
    this.renderer.render(this.scene, this.camera);
  }
}
