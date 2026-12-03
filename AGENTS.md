# Air Hockey 3D — Agent Guide
- Stack: Three.js, Tailwind CSS v4, Vite, Node test runner (`npm test`), PeerJS (online play).
- Files: `src/airhockey-engine.js` (physics), `src/renderer.js`, `src/themes.js`, `src/main.js` (UI + loop + online wiring), `src/online.js` (pure online protocol), `src/p2p-core.js` / `src/p2p-ui.js` (shared GameFix3D P2P session + panel; identical in every game, do not edit casually), `src/endgame.js`.

## Online (P2P) architecture
- Mode control in Match Setup (`#mode-ai`, `#mode-p2p`); the panel lives in `#p2p-panel` (mounted by `mountP2PPanel`, visible only in online mode). Leaving online mode closes the session. `?join=CODE` opens online mode and joins.
- **Host = authoritative.** `AirHockeyGame` runs only on the host (`advanceHost`: substeps of 1/60 s, tick capped at `MAX_ONLINE_DT`; a 50 ms `setInterval` keeps stepping while the tab is hidden). `game.setRemoteP2(true)` turns off the AI and makes the second mallet follow `p2Target` via the same smoothed-target + velocity code as the host mallet (`setRemoteTarget` clamps to the far half).
- **Guest = input + renderer.** The guest never simulates. `game` holds the *guest view* (table rotated 180°: `(x,z) -> (-x,-z)`, players/scores/winner swapped, `toGuestView` is an involution), so the renderer, HUD and endgame code are unchanged. Guest pointer -> `game.setPlayerTarget` (guest view) -> normalised `in` messages. The guest's own mallet is predicted locally (`followLocalMallet`); puck and the host mallet come from `SnapshotBuffer` (sampled `INTERP_DELAY_MS` in the past, short clamped extrapolation, no interpolation across puck teleports).
- Scores / winner / goal freeze come only from the host snapshots; goal/winner status texts are derived from snapshot state (no separate event messages). Endgame overlay uses local perspective (`game.winner === 0` means "me" on both sides).
- Everything inbound goes through `parseMessage(role, msg)` (direction-aware validation, never throws; invalid payloads are ignored).

### Message protocol (over `P2PSession.send(type, data)`)
| type | direction | payload | notes |
|------|-----------|---------|-------|
| `in` | guest → host | `{x, z}` normalised guest-view mallet target: `x∈[-1,1]`, `z∈[0,1]` | sent ≤ 40 Hz, only on change; host mirrors + clamps to the guest half |
| `snap` | host → guest | `{q, p:[x,z,vx,vz], a:[x,z], b:[x,z], s:[s0,s1], f, w, l}` host-frame state (`a`=host mallet, `b`=guest mallet, `f`=goalFreeze, `w`=winner, `l`=lastScorer) | ≤ 30 Hz + immediately on goals/new game; `q` monotonically increasing, stale ones dropped |
| `newgame` | host → guest | `null` | host reset the match; guest resets and clears its buffer |
| `rematch` | guest → host | `null` | request; host resets, then sends `newgame` + snapshot |

### Authority rules
- Only the host mutates scores, puck, winner, goal freeze. Nothing random exists (serve alternates deterministically).
- On `connect` both sides reset; the host immediately sends a snapshot.
- No connection (waiting, or opponent left) = simulation frozen; HUD shows the status.

### Tests / hooks
- `npm test` — `tests/airhockey.test.js` (engine), `tests/online.test.js` (mirroring, input clamping, snapshot validation/interpolation, authority flows), `tests/p2p-core.test.js` (shared core, fake PeerJS).
- `?e2e` exposes `window.__gf3d = { p2p, game, getMode, moveMallet(x,z), setPuck(x,z,vx,vz), state() }`.
- E2E (two real Chrome contexts, from the `gamefix3d.github.io` repo): build `VITE_BASE=/airhockey3d/ npm run build`, serve `VITE_BASE=/airhockey3d/ npx vite preview --port 5671 --strictPort`, then `node e2e/p2p/airhockey3d.mjs http://localhost:5671/airhockey3d/`.

- **Same-network (LAN) mode + QR**: serverless WebRTC with `iceServers: []` (host candidates only) and a manual two-code exchange. `src/p2p-lan.js` (code format `GFO|GFA` + `z|r` + base64url of `gameId\n` + slimmed SDP, `LanLink`), `src/qr.js` (QR matrix/SVG/RGBA via `qrcode-generator`), `src/p2p-scan.js` (camera scanner; `jsqr` loaded lazily). `P2PSession` gained `hostLan()`, `joinLan(code)`, `submitLanAnswer(code)` → `{ok, error?}`, and snapshot fields `transport` (`internet|lan`), `lanStep`, `lanCode`; `join()` auto-routes LAN codes, and `readJoinCodeFromUrl` also reads `?lan=` so each game's existing `?join=` handler works unchanged. These files are identical across games; keep them game-agnostic.
- UI hooks (`data-p2p`): `tab-net`, `tab-lan`, `host-lan`, `lan-qr`, `lan-copy-link`, `lan-copy-code`, `lan-answer-input`, `lan-scan-answer`, `lan-connect`, `lan-error`, `lan-join-input`, `lan-scan-join`, `lan-join`, `qr-net`, plus `qr-modal` (with `data-qr-payload`) / `qr-svg`. The QR modal closes on connect/leave/ESC and never blocks the board.
- Tests: `tests/qr.test.js`, `tests/p2p-lan.test.js` (fake RTCPeerConnection pair). Browser check: `node e2e/p2p/lan.mjs <id> http://localhost:<port>/<id>/` from the shell repo (real Chrome pair, faked camera).

## Focus mode
- `src/focus.js` (identical in every game; self-initialising via `import './focus.js'` in `main.js`): header `Focus` button / `Alt+F`, `Esc` or `Exit focus` to leave, `?focus` / remembered preference (`localStorage['gf3d.focus']`). While focused the header and `<aside>` are hidden and every `[data-focus-keep]` node inside `<main>` is MOVED (same node, ids and listeners intact) into `#gf3d-focus-dock` under the field, then moved back on exit.
- Rules for tagging in `index.html`: tag the OUTERMOST wrapper of each side-panel control group a player needs *during play* (roll/deal/bet/draw/score sheet/hand/sliders/new game…); never tag mode/side/difficulty/theme pickers, P2P panel, logs, tips or rules. If game code toggles `hidden` on a container, tag the container (not its children). Keep the dock compact (< ~15% of the height; tag rows, not whole big cards) and remember the dock has `.hidden {display:none!important}`.
- Controls deliberately not needed while focused go in `gamefix3d.github.io/e2e/p2p/focus-skip/<id>.json` (array of CSS selectors; defaults skip selects, `[id^="mode-"]`, `[data-diff]`, `[id^="side-"]`, `[data-p2p]`).
- Tests: `tests/focus.test.js` (key handling, nesting). Browser check: `node e2e/p2p/focus.mjs <id> http://localhost:<port>/<id>/` from the shell repo (field grows, controls reachable/hit-testable, nodes restored on exit, no scroll/errors).

## Sound effects
- `src/sfx.js` (identical in every game, imported from `main.js`): `sfx.play(name, { vol, rate, delay, throttleMs })`. Names: click select deselect move place stone slide capture clack flip deal shuffle chip chips dice bounce hit pop good bad error turn check chime cash coin tick flag reveal whoosh explode wheel ratchet twist buy jail lock puck goal pocket strike. Recipes are plain data (`recipe(name)`), so they are unit-tested (`tests/sfx.test.js`) with a fake AudioContext. Global mute + header toggle persist in `localStorage['gf3d.sound']`; `endgame.js` respects it. Every ordinary button gets a soft click automatically (`data-sfx="off"` opts out).
- Add sounds at gameplay moments (after the animation lands, for human + AI + remote moves); no sounds on pure re-renders. Run `node e2e/p2p/sound.mjs <id> <url>` (spec in `e2e/p2p/sound/<id>.json`; `?e2e` logs names to `window.__sfxLog`).

