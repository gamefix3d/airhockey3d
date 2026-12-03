# Air Hockey 3D — Implemented Features
- Real-time 3D neon air hockey table with mouse/touch mallet control and elastic puck physics.
- Reactive AI striker with Easy, Normal, and Hard difficulties; first to 7 goals wins.
- Rink Theme customization (Neon Arcade, Ice Rink, Cyber Emerald).

## Online (P2P) mode
- **Match Setup → Online** switches to a browser-to-browser match (WebRTC data channel; the PeerJS cloud broker is only used for the handshake, no game server).
- **Same-network (LAN) play + QR codes**: in the Online panel pick `Same network` for a serverless game on the same Wi-Fi/LAN (no matchmaking server — a direct WebRTC link using local addresses only). The host taps `Host on this network` and shows a QR code (or sends the link/code); the guest scans it with a phone camera (or pastes it), then shows a reply QR/code that the host scans or pastes under `Connect`. QR codes open in a modal on demand (also available for Internet room invites), the in-app `Scan QR` uses the camera (BarcodeDetector or jsQR) with an `Open image` fallback, and wrong/foreign/expired codes give friendly errors without ending the session. Needs both devices on the same network (guest/AP-isolated Wi-Fi blocks it).
- **Host a game** creates a 6-character room code and an invite link (`?join=CODE`). The other player pastes the code (or opens the link) and joins.
- The **host runs the physics** (puck, walls, goals, scoring, goal freeze/face-off, first to 7). The guest controls the far mallet with their own pointer; the host moves that mallet with the same smoothed-target mechanism as its own, so shots carry the same speed/power.
- **The guest sees the table flipped** so their own mallet is at the bottom; score/status/endgame overlay are always shown from your own perspective ("You x : y Opponent", Victory / Opponent Wins).
- **Reset / rematch**: either player can press Reset (or "Play again" on the endgame overlay); the host resets the match and both sides restart together.
- The AI never runs online and the difficulty selector is hidden. If the connection drops, the simulation freezes with a "paused" status; switch to vs AI or Host/Join again to continue.
- The host keeps simulating (capped time step) when its tab is in the background.
