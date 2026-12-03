import './style.css';
import './focus.js';
import Peer from 'peerjs';
import { showEndgame, hideEndgame } from './endgame.js';
import { sfx } from './sfx.js';
import { AirHockeyGame, TABLE_HALF_D, TABLE_HALF_W, PUCK_R, MALLET_R } from './airhockey-engine.js';
import { AirHockeyRenderer } from './renderer.js';
import { RINK_THEMES, loadThemePrefs, saveThemePrefs } from './themes.js';
import { P2PSession, readJoinCodeFromUrl } from './p2p-core.js';
import { mountP2PPanel } from './p2p-ui.js';
import {
  INPUT_HZ, MSG, SNAPSHOT_HZ, SnapshotBuffer,
  advanceHost, applyStateToGame, encodeGuestInput, encodeSnapshot, followLocalMallet, parseMessage, toGuestView,
} from './online.js';

const $ = (id) => document.getElementById(id);
let prefs = loadThemePrefs();
let endgameShown = false;
let playMode = 'ai'; // 'ai' | 'p2p'
const game = new AirHockeyGame('normal');
const statusPill = $('status-pill');
const scorePill = $('score-pill');
const diffSelect = $('diff-select');
const themeRink = $('theme-rink');
const modeAiBtn = $('mode-ai');
const modeP2pBtn = $('mode-p2p');
const aiOptionsEl = $('ai-options');
const hintEl = $('hint-text');
const boardParent = $('board').parentElement;

// ---------- toast ----------
const toastEl = document.createElement('div');
toastEl.className = 'pointer-events-none absolute left-1/2 top-14 z-30 -translate-x-1/2 rounded-full border border-white/15 bg-black/70 px-4 py-1.5 text-xs font-semibold text-zinc-100 opacity-0 transition-opacity duration-200';
toastEl.setAttribute('role', 'status');
boardParent.appendChild(toastEl);
let toastTimer = 0;
function showToast(text) {
  toastEl.textContent = text;
  toastEl.style.opacity = '1';
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toastEl.style.opacity = '0'; }, 2200);
}

// ---------- online session ----------
const p2p = new P2PSession({ gameId: 'airhockey3d', PeerCtor: Peer });
const p2pPanel = mountP2PPanel($('p2p-panel'), p2p, {
  roleHint: (role) => (role === 'host' ? 'You are the host (blue mallet)' : 'You are the guest (blue mallet, table flipped for you)'),
});
const snapBuf = new SnapshotBuffer();
let snapSeq = 0;
let lastSnapAt = 0;
let lastInputAt = 0;
let lastInputKey = '';
const localMallet = { x: 0, z: 2.8 }; // guest: predicted own mallet (guest view)

const onlineLive = () => playMode === 'p2p' && p2p.connected;
const isHostLive = () => onlineLive() && p2p.isHost;
const isGuestLive = () => onlineLive() && p2p.isGuest;

const renderer = new AirHockeyRenderer($('board'), prefs, (x, z) => {
  if (playMode === 'p2p' && !p2p.connected) return;
  game.setPlayerTarget(x, z); // on the guest this is already the guest-view target
});
window.addEventListener('resize', () => renderer.resize());

// ---------- HUD ----------
const rivalName = () => (playMode === 'p2p' ? 'Opponent' : 'AI');

function updateHUD() {
  const rival = rivalName();
  const score = `You ${game.scores[0]} : ${game.scores[1]} ${rival}`;
  if (scorePill.textContent !== score) scorePill.textContent = score;

  const offline = playMode === 'p2p' && !p2p.connected;
  let text;
  if (offline) {
    text = p2p.state === 'closed' || p2p.state === 'error' ? '⏸ Opponent disconnected — paused' : '🌐 Online — host or join a game';
  } else if (game.winner !== null) {
    text = game.winner === 0 ? '🏆 You win 7!' : `${rival} wins!`;
  } else if (game.goalFreeze > 0 && game.lastScorer !== null) {
    text = game.lastScorer === 0 ? '🎯 GOAL! You scored!' : `💥 ${rival} scored!`;
  } else {
    text = 'First to 7 wins!';
  }
  if (statusPill.textContent !== text) statusPill.textContent = text;

  if (game.winner !== null && !endgameShown && !offline) {
    endgameShown = true;
    const humanWon = game.winner === 0;
    showEndgame({
      container: boardParent,
      outcome: humanWon ? 'win' : 'loss',
      title: humanWon ? 'Victory!' : `${rival} Wins`,
      subtitle: humanWon ? 'First to 7 goals on the neon rink!' : `${rival === 'AI' ? 'The AI' : 'Your opponent'} reached 7 goals first.`,
      stats: [
        { label: 'You', value: String(game.scores[0]) },
        { label: rival, value: String(game.scores[1]) },
      ],
      onPlayAgain: () => $('btn-reset').click(),
    });
  }
}

// ---------- sound ----------
// Puck hits are inferred from sudden velocity changes between frames, so the same code works for the
// local simulation, the online host and the interpolated guest view.
const sound = { prev: null, scoreSum: 0 };

function resetSoundTracking() {
  sound.prev = null;
  sound.scoreSum = game.scores[0] + game.scores[1];
}

function trackSounds(now) {
  const { puck, scores } = game;
  const sum = scores[0] + scores[1];
  if (sum !== sound.scoreSum) {
    if (sum > sound.scoreSum) {
      sfx.play('goal');
      if (game.lastScorer === 1) sfx.play('bad', { delay: 0.25, vol: 0.6 });
    }
    sound.scoreSum = sum;
    sound.prev = null;
    return;
  }
  const prev = sound.prev;
  sound.prev = { x: puck.x, z: puck.z, vx: 0, vz: 0, t: now, valid: false };
  if (game.goalFreeze > 0 || game.winner !== null) { sound.prev = null; return; }
  if (!prev) return;
  const dt = (now - prev.t) / 1000;
  if (dt < 0.002 || dt > 0.1 || Math.hypot(puck.x - prev.x, puck.z - prev.z) > 0.6) return;
  const cur = sound.prev;
  cur.vx = (puck.x - prev.x) / dt;
  cur.vz = (puck.z - prev.z) / dt;
  cur.valid = true;
  if (!prev.valid) return;
  if (Math.hypot(cur.vx - prev.vx, cur.vz - prev.vz) < 3) return;
  const speed = Math.max(Math.hypot(cur.vx, cur.vz), Math.hypot(prev.vx, prev.vz));
  const v = Math.min(1, speed / 12);
  const reach = PUCK_R + MALLET_R + 0.1;
  const byMallet = [game.p1, game.p2].some((m) => Math.hypot(puck.x - m.x, puck.z - m.z) < reach);
  if (byMallet) sfx.play('puck', { vol: 0.3 + 0.7 * v, rate: 0.95 + v * 0.15, throttleMs: 80 });
  else sfx.play('clack', { vol: 0.2 + 0.5 * v, throttleMs: 80 });
}

// ---------- match control ----------
function resetMatch() {
  hideEndgame(boardParent);
  endgameShown = false;
  game.reset(diffSelect.value);
  snapBuf.clear();
  localMallet.x = 0; localMallet.z = 2.8;
  lastInputKey = '';
  lastSnapAt = 0;
  resetSoundTracking();
  sfx.play('whoosh', { vol: 0.5 });
  updateHUD();
}

function requestNewGame() {
  if (playMode !== 'p2p') { resetMatch(); return; }
  if (!p2p.connected) { showToast('Not connected yet'); return; }
  if (p2p.isHost) {
    resetMatch();
    p2p.send(MSG.NEWGAME, null);
    sendSnapshot(performance.now());
  } else {
    p2p.send(MSG.REMATCH, null);
    showToast('Rematch requested');
  }
}

$('btn-reset').addEventListener('click', requestNewGame);
diffSelect.addEventListener('change', () => { if (playMode === 'ai') resetMatch(); });

// ---------- simulation loop ----------
function sendSnapshot(now) {
  lastSnapAt = now;
  p2p.send(MSG.SNAP, encodeSnapshot(game, ++snapSeq));
}

function sendGuestInput(now) {
  if (now - lastInputAt < 1000 / INPUT_HZ) return;
  const enc = encodeGuestInput(game.p1Target.x, game.p1Target.z);
  const key = `${enc.x},${enc.z}`;
  if (key === lastInputKey) return;
  lastInputKey = key;
  lastInputAt = now;
  p2p.send(MSG.INPUT, enc);
}

let last = performance.now();
function tick(now) {
  const elapsed = (now - last) / 1000;
  if (elapsed <= 0) return;
  last = now;

  if (playMode === 'ai') {
    game.step(Math.min(0.035, elapsed));
  } else if (isHostLive()) {
    const events = advanceHost(game, elapsed);
    if (events.length || now - lastSnapAt >= 1000 / SNAPSHOT_HZ - 1) sendSnapshot(now);
  } else if (isGuestLive()) {
    followLocalMallet(localMallet, game.p1Target, Math.min(0.1, elapsed));
    sendGuestInput(now);
    const s = snapBuf.sample(now);
    if (s) applyStateToGame(game, toGuestView(s));
    game.p1.x = localMallet.x; game.p1.z = localMallet.z;
  }
  // Online but not connected (waiting, or the opponent left): the simulation stays frozen.
}

function loop() {
  requestAnimationFrame(loop);
  const now = performance.now();
  tick(now);
  trackSounds(now);
  updateHUD();
  renderer.sync(game);
  renderer.render();
}
requestAnimationFrame(loop);
// Browsers pause requestAnimationFrame in background tabs; keep the authoritative host simulating.
setInterval(() => { if (document.hidden && isHostLive()) tick(performance.now()); }, 50);

// ---------- online wiring ----------
p2p.on('connect', ({ role }) => {
  game.setRemoteP2(role === 'host');
  resetMatch();
  if (role === 'host') sendSnapshot(performance.now());
  showToast(role === 'host' ? 'Connected — you are the host' : 'Connected — table flipped, you play at the bottom');
});

p2p.on('message', ({ t, d }) => {
  if (playMode !== 'p2p') return;
  let action = null;
  try { action = parseMessage(p2p.role, { t, d }); } catch { action = null; }
  if (!action) return;
  if (action.type === 'input') {
    game.setRemoteTarget(action.target.x, action.target.z);
  } else if (action.type === 'rematch') {
    resetMatch();
    p2p.send(MSG.NEWGAME, null);
    sendSnapshot(performance.now());
    showToast('Opponent requested a rematch');
  } else if (action.type === 'snapshot') {
    snapBuf.push(action.state, performance.now());
  } else if (action.type === 'newgame') {
    resetMatch();
    showToast('New match started');
  }
});

p2p.on('disconnect', ({ reason }) => {
  if (playMode === 'p2p' && reason !== 'local') showToast('Opponent disconnected');
  snapBuf.clear();
  updateHUD();
});

function setPlayMode(mode, { toast } = {}) {
  if (playMode === 'p2p' && mode !== 'p2p' && p2p.active) p2p.close();
  playMode = mode;
  modeAiBtn.setAttribute('aria-pressed', String(mode === 'ai'));
  modeP2pBtn.setAttribute('aria-pressed', String(mode === 'p2p'));
  aiOptionsEl.classList.toggle('hidden', mode !== 'ai');
  p2pPanel.setVisible(mode === 'p2p');
  game.setRemoteP2(false);
  hintEl.textContent = mode === 'p2p'
    ? 'Online: the host runs the physics; the guest plays from the bottom of a flipped table'
    : 'Move mouse/finger over your half to strike the puck';
  resetMatch();
  if (toast) showToast(toast);
}

modeAiBtn.addEventListener('click', () => setPlayMode('ai', { toast: 'Switched to vs AI' }));
modeP2pBtn.addEventListener('click', () => setPlayMode('p2p', { toast: 'Online mode — host a game or join with a code' }));

for (const t of RINK_THEMES) {
  const o = document.createElement('option'); o.value = t.id; o.textContent = t.name; if (t.id === prefs.rinkId) o.selected = true; themeRink.appendChild(o);
}
themeRink.addEventListener('change', () => { prefs.rinkId = themeRink.value; saveThemePrefs(prefs); renderer.setTheme(prefs.rinkId); });

for (const tab of document.querySelectorAll('[data-tab]')) {
  tab.addEventListener('click', () => {
    const t = tab.dataset.tab;
    document.querySelectorAll('[data-tab]').forEach((x) => x.setAttribute('aria-selected', String(x === tab)));
    $('panel-play').classList.toggle('hidden', t !== 'play');
    $('panel-rules').classList.toggle('hidden', t !== 'rules');
    $('panel-rules').classList.toggle('flex', t === 'rules');
  });
}

updateHUD();

// Automation hook used by end-to-end tests (only active with ?e2e in the URL).
if (new URLSearchParams(window.location.search).has('e2e')) {
  window.__gf3d = {
    p2p,
    game,
    getMode: () => playMode,
    // Same path as pointer movement; on the guest the coordinates are in the flipped guest view.
    moveMallet: (x, z) => game.setPlayerTarget(x, z),
    // Host only: place the puck (e.g. just before a goal line) to force a goal.
    setPuck: (x, z, vx = 0, vz = 0) => { game.puck.x = x; game.puck.z = z; game.puck.vx = vx; game.puck.vz = vz; },
    state: () => ({
      puck: { ...game.puck }, p1: { ...game.p1 }, p2: { ...game.p2 }, scores: [...game.scores],
      winner: game.winner, goalFreeze: game.goalFreeze, bounds: { w: TABLE_HALF_W, d: TABLE_HALF_D },
    }),
  };
}

const initialJoinCode = readJoinCodeFromUrl(window.location.search);
if (initialJoinCode) {
  setPlayMode('p2p');
  p2p.join(initialJoinCode);
}
