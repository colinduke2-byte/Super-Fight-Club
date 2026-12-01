# RUN LOG

## STATE OF PLAY (2026-12-01)
- Phase 0 in progress. main=93b6162, rollback release/v69=2e964e4.
- Streams: none started. Counts: worker sessions 0, Fable jobs 0.

## Log
2026-12-01 05:00 UTC main created from claude/super-fight-club-m1 93b6162 -> lead
2026-12-01 05:00 UTC tag v69 refused by proxy; branch release/v69 at 2e964e4 instead -> lead
2026-12-01 05:00 UTC default-branch change refused by proxy -> owner (optional, GitHub settings)
2026-12-01 05:00 UTC owner: use as many agents as wanted; worker cap removed; Fable cap 12 / 3 BUILDs -> owner
2026-12-01 05:10 UTC PR #1 CLAUDE.md (docs only, lead-written) merged -> main aa7aa3b
2026-12-01 05:10 UTC Fable PLAN REVIEW started: session_01Byytwb16t4yuzFoGsRnHrL (Fable jobs 1/12) -> lead
2026-12-01 05:15 UTC SCOPE FINDING: much of the plan already exists in the engine (dash-dance, skid turn, pivot grab, waveland, setKb on 51 hitboxes, victory poses/lines, entrances, announcer fallback, min song length, kill-cam). Plan's improvement list was built from the stale v52 audit. Streams S4, S5, S7 likely cut or reduced; S1, S6 shrink. Holding all workers until the plan review returns -> lead, owner informed
2026-12-01 05:05 UTC owner: "I want to hit my limit, it resets in 2 hours" -> burn usage on useful parallel work; plan-review gate relaxed for clearly-missing items only
2026-12-01 05:05 UTC streams re-IDed after scope finding: M1 movement (teeter, footstool), M2 defence (shield edge slip, shield tilt, jab reset), P1 star/screen KO, A1 last-stock music, B1 balance identity. Old S1-S11 table superseded; PLAN.md to be rewritten after the plan review.
2026-12-01 05:05 UTC acceptance checks M1 M2 P1 A1 being written by lead helper agents on branches v70/M1 v70/M2 v70/P1 v70/A1 -> lead
2026-12-01 05:03 UTC B1 started (Opus specialist, metric acceptance): session_01ByytwbCtoQnDu8RQ9axCL3, branch v70/B1 -> B1
2026-12-01 05:03 UTC audits of the v52 list started: AUD-1 session_01ByytwbrMKMxgULp9MMidPt (bugs/crash/speed), AUD-2 session_01ByytwY3VvN3mPEFyiGQx82 (play/cpu/bal), AUD-3 session_01ByytwcEwcfJwYQjJSJVmFe (phone/ux/modes), AUD-4 session_01ByytwXwmPXohxVjMZYPMdp (art/stage/audio/tech) -> lead
2026-12-01 05:05 UTC Fable PLAN REVIEW reported (10 findings + follow-up): plan not sound; applied: scope cut to footstool, teeter-as-anim, jab reset, per-fighter defensive stats, star/screen KO, last-stock music, balance; shield tilt cut; B1 targets corrected; E2E stream and SPIKE added. Session closed after report -> lead
2026-12-01 05:04 UTC E2E started session_01Byytwc5JRyayh6yiWSis88; SPIKE started session_01ByytwZBpm1Kg64JobyEB6K -> lead
2026-12-01 05:05 UTC P1 check 177bed9 verified failing 6/8 for intended reasons; P1 worker started session_01ByytwbvGxfSoAcBEeRCvmf -> P1
2026-12-01 05:05 UTC M1 check 8b8c1ad failing 5/13 for intended reasons; M1 worker started session_01ByytwbXdRjnhrHBStHoNgX -> M1
2026-12-01 05:06 UTC AUD-2 (play/cpu/bal) reported: 21 FIXED, 3 OPEN, 12 UNCLEAR of 37. Wave-2 candidates: H1 hazards (KO% vs 110 floor via STAGEAUDIT on reactor/storm; hazards respect shields), item spawn interval (P3). CPU items mostly fixed. -> lead
2026-12-01 05:06 UTC AUD-3 (phone/ux/modes) reported: ~39 FIXED, 7 OPEN, ~15 UNCLEAR of 61. OPEN: training help keyboard text (P2), screen readers (P3), story/campaign (P2), more fighters (P2), coin battle / KOTH (P3), 5-8 players (P3), wide-screen char select (P3). -> lead
2026-12-01 05:06 UTC M2 check 7f6a812 failing 10/13 for intended reasons (jab reset + defensive stats; edge slip confirmed existing). Lead accepts "2 resets" reading (hit during forced-up state counts). M2 worker started session_01ByytwY2oFTKGHzxonz6qHZ, parallel with M1, rebases on M1 before merge -> M2
2026-12-01 05:07 UTC M1 asked to edit src/characters/common.ts (2 anim rows) and src/engine/movePoses.ts (STATE_ANIMS) outside its list -> approved, art-budget numbers to be reported
2026-12-01 05:07 UTC AUD-1 (bugs/crash/speed) reported: 46 FIXED, 6 OPEN of 52; all 34 bugs fixed. OPEN: fighter art GPU memory ~220 MB (P1, needs owner OK on sharpness), title waits for all fighter art (P2), phones default to full DPR (P3, sharpness), ~45 bg textures on main thread (P3), temp canvas on upload (P3), art worker shipped twice (P3) -> wave-2 candidate PERF1 (non-sharpness items)
2026-12-01 05:08 UTC WAVE 2: H1 hazards (check being written, v70/H1), F12 12th fighter: original sword fighter with a counter (check being written, v70/F12; owner can veto), PERF1 faster start started session_01ByytwXq5JF74ZzJAmZnBne (specialist, A/B metric, art hashes must not change; GPU-memory item held for owner sharpness decision). Coin battle / KOTH deferred until P1 merges (flow.ts). -> lead
2026-12-01 05:09 UTC SPIKE reported: A1 grounded attacks slide off edges stuck in attack (dashAttack to f33, 55-119 px) -> fix; A2 stale lagFrames after slide-off landing (8-10f vs 2) -> bug fix; A3 brake fine; B plain run turnaround 10-12f to half speed vs 5f sprint, attack during skid fires old way -> fix (RUN_TURN_BURST, owner feel sign-off flagged). New stream M3 (fighter.ts, rebases after M1/M2); check being written on v70/M3. SPIKE session done -> lead
2026-12-01 05:10 UTC F12 check 4c2e3b2 fails 10/10 on base (validated by a temp run treating rime as new: 10/10 pass). F12 worker started session_01ByytwbuFC4rS36tpDvRG5A (Opus, ~4 h budget) -> F12
2026-12-01 05:11 UTC H1 check 75ea6a5: all hazard KOs already >= 125% (geyser 125, bolts 185-205, spouts 145, avalanche >= 225, stalactites none); audit's ~93% was wrong. Only shield interaction fails (11 tests). H1 worker started session_01ByytwaKMxNPSuUTWFM1jTu, scope = shields block hazards -> H1
2026-12-01 05:11 UTC F12 asked to add one literal to the helmet union in engine/types.ts (type-only) -> approved
2026-12-01 05:12 UTC M2 PR #2 head 9c13c53: lead gate PASS (scope ok, tests/accept untouched, defaults preserve hash; concern: jab reset keyed on damage not knockback). Fable PR REVIEW started session_01ByytwbfoKNAZTm5LQzwnkb (Fable jobs 2/12); lead suite rerun in progress -> M2
2026-12-01 05:12 UTC M1 worker blocked by its own permission check on common.ts / movePoses.ts; lead committed the 2 approved lines to v70/M1 as 75792da -> M1 continues
2026-12-01 05:12 UTC AUD-4 (art/stage/audio/tech) reported: 23 FIXED, 4 OPEN (P3 tech/stage), 9 UNCLEAR (P1 art items not visually verified). ART-AUDIT started (Opus, renders every fighter's rows) -> lead
2026-12-01 05:12 UTC M3 check f26d34a: 46/63 fail on base for intended reasons; guards are exact base traces of up-specials/full hops (fragile vs B1). M3 worker started session_01ByytwbmCzxABqqY7dkHgXQ -> M3
2026-12-01 05:14 UTC P1 PR #3 head 9c1b566: lead gate PASS (presentation only, seeded, screenshots checked: star + screen read well). Not core -> no Fable. Suite rerun in progress (worker skipped final full run) -> merge next
2026-12-01 05:15 UTC H1 PR #4 head abaa5b1: lead gate PASS (hazards.ts only; mirrors deliverHit parry/shield branches; duplication noted P3). Merge after P1 with branch update + suite -> H1
2026-12-01 05:15 UTC ART-AUDIT reported: systemic aerial pose gap (dair no downward strike for 9/11, bair forward for 4, grounded leg stance in aerials for 7), overseer-versus reuses one pose x8 + hurt/taunt = idle, obelisk/riptide hurt/lose ~ idle. ART1 stream: check being written on v70/ART1; worker after M1 merges (poses.ts) -> lead
2026-12-01 05:17 UTC P1 suite on head 9c1b566: 1245 passed, 20 skipped, 0 failed -> PR #3 MERGED, main b4b875b. batch 1 - star/screen KO
2026-12-01 05:17 UTC H1 PR #4 branch updated onto main (head 571809c); lead suite run in progress -> merge if green
2026-12-01 05:20 UTC H1 suite on main+H1 (571809c): 1280 passed, 20 skipped, 0 failed -> PR #4 MERGED. batch 2 - shields block hazards
2026-12-01 05:20 UTC Fable review of #2 (comment 7301641055): 1 BLOCKING (stale lagFrames after cut-short stand-up), HIGH (gate reset on base/setKb <= 32), MEDIUM (reset count restarts per knockdown, 4 resets seen), launch() never clears lagFrames on main. Verdict SENT BACK (attempt 1/2) with fix list -> M2
2026-12-01 05:20 UTC CLAUDE.md constants rule corrected (docs-only PR #5, merged) -> lead
2026-12-01 05:21 UTC A1 check ae47169: 16/17 fail on base for intended reasons (no intensity system exists). A1 worker started (Sonnet) -> A1
2026-12-01 05:27 UTC M1 PR #6 head 731be57: lead gate PASS (tests/accept untouched, guard against repeat footstools, switchable). Lead added brick/halcyon teeter+footstooled rows + regenerated art hashes (ceea647). Fable PR REVIEW started session_01ByytwYsJ356ppGk7iTtujF (Fable jobs 3/12) -> M1
2026-12-01 05:27 UTC ART1 check f2fa1ef: 24/42 fail on base (skeleton/alpha measured, calibrated on nova/halcyon/vex/agni); 4 audit claims not reproduced in data (overseer bair, obelisk hurtL/U, riptide lose) so not flagged. ART1 worker started session_01ByytwXr5pj5S5HYsj2FsM1, builds on v70/M1 -> ART1
2026-12-01 05:28 UTC M3 PR #7 head 1bb5043: accept 63/63, suite 2 FAIL (ai lunge test: brick charged neutralB slides off; aiLadder 6v5 fixed seeds 52-48) from RUN_TURN_BURST changing seeded play; 600-match ladder .570 base vs .542 (~1 SE); SD not worse. Decision: keep burst; waits for C1 -> M3
2026-12-01 05:28 UTC M2 round 1 head 481300c: fixes 1,2,3,5,6 done; item 4 (launch clears lagFrames generally) held back (shifts fixed-seed aiLadder). Lead suite rerun in progress; no Fable re-review (fixes are the reviewer's own patch + tests) -> merge if green
2026-12-01 05:28 UTC C1 CPU specialist started session_01ByytwYy9WPyGSn798YMGLU: lungesOff fix for lunging specials, robust aiLadder (test change -> mandatory review), verify vs M1/M2/M3, then footstool + jab reset in AI -> C1
2026-12-01 05:30 UTC M2 suite on 481300c (based on main 340da3a): 1306 passed, 20 skipped, 0 failed -> PR #2 MERGED. batch 3 - jab reset + per-fighter defensive stats. Deferred: launch() general lagFrames clear (to C1)
2026-12-01 05:35 UTC A1 PR #8 lead gate PASS; updated onto main (1ebb3fd), A1.test.ts unchanged since ae47169; suite 1323 passed, 20 skipped, 0 failed -> MERGED. batch 4 - match-state music intensity + final-stock stinger
2026-12-01 05:33 UTC E2E PR #9 (0a2c1a0): green on pre-P1 main; SENT BACK attempt 1: merge main, real star/screen assertion, robust winner-pose check, music intensity check -> E2E
2026-12-01 05:38 UTC PERF1 PR #10 head c7e485f: title-interactive 9.0 s -> 0.97 s, first match frame 9.2 -> 3.4 s, art pixel-identical, fixes pre-existing Container crash in LOADING card; 643+/209- lines -> mandatory Fable review started (Fable jobs 4/12) -> PERF1
2026-12-01 05:40 UTC Fable review of #6 (comment 7301995987): 2 BLOCKING (footstool deals splat damage; bypasses armour/counters/ultimates/boss), 2v1 near-lock, shield crumple + true combo, no kill credit, teammate cancel, REPLAY_ENGINE_REV not bumped. SENT BACK attempt 1/2 with 7 fixes incl. replay rev bump -> M1
2026-12-01 05:42 UTC watchdog: all active sessions progressing (B1 v6b band 44-56, F12 'Meridian' fixing trial plans, C1 lunge sweep, ART1 measuring atlas, M1 applying fixes, Fable #10 reviewing, E2E revising). Usage: seven_day allowed_warning. NEW ISSUE: CI bundle budget fails on main (2691 KB vs 2400) per PERF1 -> lead to decide before release. Next watchdog 06:02
2026-12-01 05:45 UTC ART1 PR #11 head ccfd3fe: 42/42, suite 1387 passed, atlases same or smaller; lead looked at dair + overseer sheets: PASS. Contains M1@ceea647 -> waits for M1 merge, then re-merge main -> ART1
