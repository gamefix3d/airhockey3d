import './style.css';
import { AirHockeyGame } from './airhockey-engine.js';
import { AirHockeyRenderer } from './renderer.js';
import { RINK_THEMES, loadThemePrefs, saveThemePrefs } from './themes.js';

let prefs = loadThemePrefs();
const game = new AirHockeyGame('normal');
const statusPill = document.getElementById('status-pill');
const scorePill = document.getElementById('score-pill');
const diffSelect = document.getElementById('diff-select');
const themeRink = document.getElementById('theme-rink');

const renderer = new AirHockeyRenderer(document.getElementById('board'), prefs, (x, z) => {
  game.setPlayerTarget(x, z);
});
window.addEventListener('resize', () => renderer.resize());

function updateHUD(ev = null) {
  scorePill.textContent = `You ${game.scores[0]} : ${game.scores[1]} AI`;
  if (game.winner !== null) {
    statusPill.textContent = game.winner === 0 ? '🏆 You win 7!' : 'AI wins!';
  } else if (ev?.scoredBy === 0) {
    statusPill.textContent = '🎯 GOAL! You scored!';
  } else if (ev?.scoredBy === 1) {
    statusPill.textContent = '💥 AI scored!';
  } else if (game.goalFreeze <= 0) {
    statusPill.textContent = 'First to 7 wins!';
  }
}

let last = performance.now();
function loop(now) {
  requestAnimationFrame(loop);
  const dt = Math.min(0.035, (now - last) / 1000);
  last = now;
  const ev = game.step(dt);
  if (ev || game.goalFreeze <= 0) updateHUD(ev);
  renderer.sync(game);
  renderer.render();
}
requestAnimationFrame(loop);

document.getElementById('btn-reset').addEventListener('click', () => {
  game.reset(diffSelect.value);
  updateHUD();
});
diffSelect.addEventListener('change', () => { game.reset(diffSelect.value); updateHUD(); });

for (const t of RINK_THEMES) {
  const o = document.createElement('option'); o.value = t.id; o.textContent = t.name; if (t.id === prefs.rinkId) o.selected = true; themeRink.appendChild(o);
}
themeRink.addEventListener('change', () => { prefs.rinkId = themeRink.value; saveThemePrefs(prefs); renderer.setTheme(prefs.rinkId); });

for (const tab of document.querySelectorAll('[data-tab]')) {
  tab.addEventListener('click', () => {
    const t = tab.dataset.tab;
    document.querySelectorAll('[data-tab]').forEach((x) => x.setAttribute('aria-selected', String(x === tab)));
    document.getElementById('panel-play').classList.toggle('hidden', t !== 'play');
    document.getElementById('panel-rules').classList.toggle('hidden', t !== 'rules');
    document.getElementById('panel-rules').classList.toggle('flex', t === 'rules');
  });
}

updateHUD();
