# PLAN: Super Fight Club v70 "Feel" release

Lead: session_01ByytwYUFwJfjLqqwtg6oXL (Opus). Started 2026-12-01. Source plan: docs/v70-multi-agent-plan.md on main.

## Owner decisions (2026-12-01)

- No right-stick attacks, no ledge invulnerability, no limb hurtboxes. Not on the next-version list.
- "Use as many agents as you want": no fixed worker-session cap. Parallelism is limited only by file ownership.
- Everything else at the defaults in the source plan: main created from the branch head; waveland only (no full wavedash);
  old replays may break (existing version notice); ultimates untouched; FINAL PUBLISH waits for the owner's go;
  two GPU jobs (G1, G2); 30 hours wall clock.

## Setup facts

- main = 93b6162 (created 2026-12-01). Rollback point: branch release/v69 = 2e964e4 (tag pushes are refused by the proxy).
- The repo default branch is still claude/super-fight-club-m1: the proxy refuses settings writes. Owner can switch it in
  GitHub settings; PRs target main explicitly either way.
- GitHub GraphQL is blocked, so `gh pr create` / `gh pr merge` do not work. Use REST: `gh api repos/colinduke2-byte/super-fight-club/pulls -f title= -f head= -f base=main -f body=`,
  merge with `gh api -X PUT repos/colinduke2-byte/super-fight-club/pulls/N/merge -f merge_method=merge`, labels with
  `gh api repos/colinduke2-byte/super-fight-club/issues/N/labels -f 'labels[]=approved-pending'`.
- The session reported a seven-day usage warning at kickoff (status allowed_warning). Check get_session rate_limit_info
  at every watchdog check; if it reaches a hard limit, finish merges, back up and stop.

## Tool and model map

| Name | Tool / value |
|---|---|
| [START_SESSION] | create_session |
| [MESSAGE] | send_message |
| [READ_INBOX] | ReadNotifications |
| [SESSION_STATUS] | get_session / list_sessions / list_events |
| [SCHEDULE] | create_trigger / update_trigger / send_later |
| [NOTIFY_OWNER] | PushNotification |
| [PR] | gh api REST (see Setup facts) |
| [PUBLISH] | Artifact (lead only) |
| [USAGE] | get_session rate_limit_info (warning level only) |
| [MODEL_LEAD] | claude-opus-5-5 |
| [MODEL_WORKER] | claude-sonnet-5-5 |
| [MODEL_REVIEW] | claude-fable-5-2 |
| [MODEL_CHEAP] | claude-haiku-5-5 |

## Budget

30 hours wall clock (to 2026-12-02 ~05:00 UTC). Per stream: 2 attempts or ~3 hours. Fable: 12 jobs, at most 3 BUILDs.

## KNOWN FAILURES

None. Base main passes 1237 tests, 20 skipped by design (measurement tools gated on env vars).

## Plan (rewritten 2026-12-01 05:10 UTC after the Fable plan review; supersedes the S1-S11 table)

The source plan's mechanics list was built from a stale v52 audit. Already in the engine, so NOT planned: dash-dance,
skid turn, pivot grab, waveland, set knockback (`setKb`, 51 hitboxes), shield edge-slip, shield poke, victory poses /
lines / entrances, announcer fallback, 150 s minimum song length, kill-cam and final-hit freeze, clanks, perfect shield,
OoS options, dodge staleness, stale moves, rage, combo decay, SDI, crouch cancel, B-reverse, tech / tech roll, get-up
options, ledge trump, regrab limit, wall jump / cling, autocancels, moving-platform momentum.

Owner-cut: right-stick attacks, ledge invulnerability, limb hurtboxes. Lead-cut (low value, input collisions): shield tilt.

| ID | Stream | Model | Owns | Depends on | Session | Status |
|---|---|---|---|---|---|---|
| M1 | Footstool (engine) + teeter (anim only) + their poses | Opus | fighter.ts, WorldEventType in world.ts, art/poses.ts, poseBook.ts, FighterView.ts anim map, artHashes.json | - | session_01ByytwbXdRjnhrHBStHoNgX | MERGED #6 |
| H1 | Shields block stage hazards | Sonnet | engine/hazards.ts | - | session_01ByytwaKMxNPSuUTWFM1jTu | MERGED #4 |
| M2 | Jab reset (cap 2 per knockdown) + optional per-fighter roll/spot-dodge/air-dodge/shield stats | Opus | fighter.ts (rebases on M1), types.ts CharacterStats, combat.ts | M1 for merge order only | session_01ByytwY2oFTKGHzxonz6qHZ | MERGED #2 |
| P1 | Star KO + screen KO (presentation only) | Sonnet | ui/koStyle.ts, KoBlast.ts, KoStarScreen.ts, match/flow.ts, match/state.ts, KO lines of MatchScene/WorldEventFx, 2 sounds | - | session_01ByytwbvGxfSoAcBEeRCvmf | MERGED #3 |
| A1 | Last-stock / final-30 s / sudden-death music intensity + stinger | Sonnet | src/audio/* (except P1's 2 sounds), one call in flow.ts | - | - | check being written |
| B1 | Balance identity: weights 80..125+, kill power by class, air feel; later sets M2's new stats | Opus specialist | src/characters/* numbers, docs tables | - | session_01ByytwbCtoQnDu8RQ9axCL3 | building (targets corrected 05:06) |
| K1 | setKb audit: jabs and multi-hit links connect at 0/60/120% on lightest and heaviest | Sonnet | moves.json setKb fields | B1 merged | - | later |
| C1 | CPU: footstool edge-guards, jab-reset tech chase, self-destructs not worse | Opus specialist | src/ai/* | M1, M2 merged | - | later |
| E2E | Release smoke on the built file (top KO, results pose, reduce motion, replay hash, bench) | Sonnet | tests/e2e/* | - | session_01Byytwc5JRyayh6yiWSis88 | building |
| T1 | How to Play / tutorial / training / README for new mechanics | Sonnet | howToPlay.ts, tutorial.ts, moveList.ts, match/training.ts, README | M1, M2 | - | later |
| SPIKE | Measure edge-cancel and run-turn stiffness; propose smallest fix | Opus | none (report only) | - | session_01ByytwZBpm1Kg64JobyEB6K | measuring |
| AUD-1..4 | Re-verify the v52 list against v69 (feeds a second wave) | Sonnet | none (report only) | - | see RUN_LOG | auditing |

Rules: S-old "constants.ts" rule replaced: every new mechanic ships an exported on/off constant next to its code.
M1/M2 may add names to WorldEventType in world.ts and nothing else there. Acceptance checks: lead-owned under
tests/accept/, each confirmed failing on its BASE SHA before briefing.

## Acceptance targets (B1, corrected)

Kill table (victim nova, centre, best recovery): strongest non-ultimate 110-130%, typical 120-145%, KILL_TARGETS=1 passes,
heavy-vs-light strongest gap >= 15 points. Match-sim median KO at CPU level 3 reported, not above 154. Win rates 42-58%
with >= 400 games per fighter, flag outside 45-55. Weights lightest <= 80, heaviest >= 125. Ultimates' data hash unchanged.

## GPU jobs (Module A)

- **G1** (after S3 and S4 pass the review gate, one batched job): fixed-view before/after screenshots of a star KO,
  a screen KO, the final-hit zoom, each fighter's victory pose and entrance. PASS = no clipped sprites, no frame
  over 16.7 ms during any of the effects, images attached.
- **G2** (release candidate): `?stage=reactor&players=4&cpu=3&auto&bench=20` and the same on Skyhold. PASS = 60 fps
  minimum and within 10% of the same bench on v69.

## Fable jobs planned (cap 12, at most 3 BUILDs)

1. PLAN REVIEW at kickoff.
2. PR review of S1 (core file, first change to `fighter.ts`).
3. PR review of S6 (core file, defence rules).
4. PR review of S7 (core file, knockback).
5. RC REVIEW.
6. Reserve: one DIAGNOSIS, CONSULT or BUILD.

No stream is marked HARD.

## Release gate

1. **Cloud gate:** `npm run ci` (type check, 1237+ tests, build, single-file artifact, bundle under the 2,400 KB budget);
   `npm run smoke` against `dist/super-fight-club.html`; the 48-match four-CPU no-stuck scan with items on every stage;
   balance report and kill table regenerated and inside the S9 ranges.
2. **GPU gate:** G2 green.
3. **Pre-publish smoke** on the exact `dist/super-fight-club.html` that will ship: boots to title, starts a versus
   match, a KO off the top shows the new effect, results screen shows a victory pose, no console errors.
4. **Fable RC review** of the diff from `release/v69` (commit `2e964e4`) to the candidate.
5. **Rollback snapshot:** branch `release/v69` on `2e964e4` (the proxy refuses tag pushes), and save the live page with the Artifact tool's read action to
   `rollback/v69.html` on the `ops` branch before publishing.
6. **Publish** to the artifact URL with label "v70 feel release", then read the live page back and confirm it matches the built file.

## Next-version list (seeded)

New fighters (counter swordfighter, puppet or summoner pair, stance-switcher); stage builder; 5-8 player matches;
collectibles and unlocks; story or adventure mode; tournament bracket; CPU spectator mode with betting; per-fighter
voices and a recorded announcer; hand-drawn sprite sheets; online play with rollback; verify aerial and heavy attack poses against the v52 audit; the remaining unchecked items from
the v52 improvement list (https://claude.ai/artifact/17ggefEnU9aXAeDY4Yu8vX).

---

