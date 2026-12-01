export const RINK_THEMES = [
  { id: 'neon', name: 'Neon Arcade', surface: 0x0b1120, rail: 0x0f172a, trim: 0x22d3ee, p1: 0x38bdf8, p2: 0xf43f5e },
  { id: 'ice', name: 'Ice Rink', surface: 0xe0f2fe, rail: 0x1e293b, trim: 0x0284c7, p1: 0x2563eb, p2: 0xdc2626 },
  { id: 'emerald', name: 'Cyber Emerald', surface: 0x062c24, rail: 0x021410, trim: 0x10b981, p1: 0x34d399, p2: 0xfbbf24 },
];
const KEY = 'airhockey3d.themePrefs.v1';
export const getRinkTheme = (id) => RINK_THEMES.find((t) => t.id === id) || RINK_THEMES[0];
export function loadThemePrefs() {
  try {
    const p = JSON.parse(localStorage.getItem(KEY) || '{}');
    return { rinkId: getRinkTheme(p.rinkId).id };
  } catch { return { rinkId: RINK_THEMES[0].id }; }
}
export function saveThemePrefs(p) { try { localStorage.setItem(KEY, JSON.stringify(p)); } catch {} }
