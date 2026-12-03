# Air Hockey 3D — Backlog
- **[High]** Sound effects for mallet hits, wall bounces, and goal horn.
- **[Medium]** Local 2-player split-keyboard / dual-touch mode.
- **[Medium]** Online: TURN relay fallback for strict NATs / corporate networks (direct WebRTC only today).
- **[Medium]** Online: guest-side prediction of puck/hit feedback (latency hiding); today only the guest's own mallet is predicted, puck is interpolated ~90 ms behind the host.
- **[Medium]** Online: unthrottled host timer (Web Worker) so a hidden host tab keeps a smooth 30 Hz snapshot rate (browsers throttle background timers to ~1 Hz).
- **[Low]** Online: in-game chat/emotes, rematch with side swap, reconnect/resume after a drop, spectators.
- **[Low]** Online: lag/ping indicator and an adaptive snapshot rate.

