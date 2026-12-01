# NEXT VERSION LIST

New fighters (counter swordfighter, puppet or summoner pair, stance-switcher); stage builder; 5-8 player matches;
collectibles and unlocks; story or adventure mode; tournament bracket; CPU spectator mode with betting; per-fighter
voices and a recorded announcer; hand-drawn sprite sheets; online play with rollback; verify aerial and heavy attack poses against the v52 audit; the remaining unchecked items from
the v52 improvement list (https://claude.ai/artifact/17ggefEnU9aXAeDY4Yu8vX).

- Shield tilt (cut 2026-12-01: collides with roll / spot dodge on the stick, no keyboard or touch input).
- Teeter on a platform narrower than 2x half-width teeters permanently and faces right (M1 leftover).
- Held-item overlay uses sim facing, not teeter facing (M1 leftover).
- 'footstool' world event has no FX or sound yet (M1 leftover).
- Gated scenes: VersusSplash/Results wait for base sheets only; a missing outfit builds on the main thread (PERF1 review, pre-existing).
- StoryScene drops back-up rivals whose sheet is missing (only via ?scene=Story).
- Stamina mode has no music-intensity trigger (A1).
- CPU skill levels 6-8 are thin steps (~56% each); retune interpolation or strengthen the 9 anchor (C1 finding).
- Older arcade routes never meet Meridian (runs.test exemption from F12); add her as a foe in some routes and remove the exemption.
- CPU lunge check doesn't model teleport/behaviour travel (Vex Blink Strike, Rime upB, Overseer-versus upB) (C1 review).
- Investigate per-match GPU warm-up (shader/texture first use) on low-end devices; CI SwiftShader shows ~4 s at match start (PERF2 bisect). Consider prewarming programs during the VS splash.
- CPU: 2 remaining lunge-off paths not covered by the lunge check (Riptide ftilt->sideB from the lip; Brick neutralB with 7 px room) (C1 follow-up).
- CPU: with team attack on, a recovery double jump can footstool a teammate (engine picks nearest body).
- world.hash() doesn't mix new sim state (stoolGuard, footstoolUsed, jabResets, skidFrom); add them (RC review).
- Check whether a grounded footstool (26f stun) gives a guaranteed aerial follow-up (RC review).
- Cold deep link into a gated screen waits for the whole roster on slow devices (13 s under software GL) (RC review).
- Bundle headroom only ~37 KB under the 2400 KB budget.
- Balance margin: several middleweight kill cells sit exactly at 110% (best-recovery rule); 105% on the stricter CPU-recovery figure and with Brick's Heat bonus; build a ~5 pt margin. Charged smashes / Brick Vent at high Heat not measured (B1 re-review).
- Jab finishers already eligible for jab reset (base <= 32): nova jab3, rime jab3, meridian jab3 hitbox 0; decide whether finishers should launch a downed fighter.
- Artifact viewer blocks plain download links (publish warning): save/replay/code export downloads don't work inside the claude.ai page (pre-existing in v69). Use the artifact 'downloads' capability or a copy-to-clipboard fallback.
