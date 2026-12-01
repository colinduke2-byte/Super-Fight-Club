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

## Plan

## Owner rules

- Feel and correctness over speed of delivery.
- Ultimates are not changed (decision 7).
- Kill moves start KOing middleweights from centre stage at 110-140%.
- No change to the sprite filter (crisp nearest-neighbour pixels stay).
- No online play, no unlocks in this run.
- No right-stick attacks, no ledge invulnerability and no limb hurtboxes (owner decision).
- All characters, art, names, sounds and stages stay original. Mechanics may follow the genre; nothing copies another game's characters, stages, art, music or names.
- `src/engine/` keeps its rules: no `Math.random`, no wall clock, no Phaser imports, no branching on a fighter id.
- Publish only to the existing artifact, https://claude.ai/artifact/6jy1SBiWnaLn7jakZNhtSH. Only the lead publishes.
- The owner's personal details never go in commits, PRs or external requests.

## Core files (a PR touching any of these gets the mandatory review)

`src/engine/fighter.ts`, `combat.ts`, `knockback.ts`, `world.ts`, `types.ts`, `constants.ts`, `physics.ts`;
`src/game/replay.ts`, `save.ts`; `scripts/make-artifact.mjs`; `.github/workflows/ci.yml`; `vite.config.ts`; `tsconfig.json`.

## Streams

One owner per file. A stream may read anything; it edits only its own files. Acceptance checks are written by the
lead before the brief and live in `tests/accept/<stream>.test.ts`, which no worker may edit.

| ID | Stream | Model | Wave | Owns | Depends on | Flags |
|---|---|---|---|---|---|---|
| S1 | Movement: dash dance, run pivot, teeter at edges, footstool jump | Sonnet | 1 | `src/engine/fighter.ts`, `constants.ts`, `genericMoves.ts`, `tests/movement*.ts` | none | core |
| S3 | KO presentation: star KO, screen KO, final-hit zoom and freeze | Sonnet | 1 | `src/ui/KoBlast.ts`, `src/scenes/WorldEventFx.ts`, `src/scenes/match/camera.ts` | none | GPU |
| S4 | Victory screens and match entrances | Sonnet | 1 | `src/scenes/ResultsScene.ts`, `src/scenes/match/countdown.ts`, new pose data under `src/art/` | none | GPU |
| S5 | Audio: announcer fallback when the browser has no voices, longer music loops, last-stock music layer | Sonnet | 1 | `src/audio/*` | none | |
| S6 | Defence: edge slip, shield tilt and shield poke, jab reset, waveland | Opus specialist | 2 | `src/engine/fighter.ts` (handed over from S1), shield code in `combat.ts` | S1 merged | core |
| S7 | Fixed-knockback hits: engine support, then convert jabs and multi-hits | Sonnet | 3 | `src/engine/knockback.ts`, `combat.ts` (handed over from S6), `types.ts`, hitbox fields in `src/characters/*.moves.json` | S6 merged | core |
| S8 | CPU learns the new tools: footstool edge-guards, shield tilt, dash-dance spacing | Opus specialist | 3 | `src/ai/*` | S1, S6 merged | |
| S9 | Balance: wider weights, kill power that differs by fighter, per-fighter air friction and fall speed, median KO back in range | Opus specialist | 4 | `src/characters/*.ts`, `*.moves.json` (handed over from S7), generated `docs/` | S7, S8 merged | |
| S11 | Teaching: How to Play pages, tutorial lessons, training scenarios, move list and README for everything new | Sonnet | 4 | `src/game/howToPlay.ts`, `tutorial.ts`, `moveList.ts`, `src/scenes/match/training.ts`, `README.md` | S1, S6, S7 merged | |

Kickoff staffing (owner: "use as many agents as you want"): S1, S3, S4 and S5 plus QA from the start, since their files do not overlap. The RC integrator starts when the first PR is approved.

**Rules that apply to several streams**

- S3 and S4 are presentation only. They may not change the sim: world hash and replay tests must be identical before and after.
- `fighter.ts` has exactly one owner at a time: S1, then S6. `combat.ts`: S6, then S7. Move files: S7, then S9.
- Every new mechanic ships with a constant in `constants.ts` that turns it off, so the balance stream and a late revert are cheap.
- S9 changes numbers only. It may not edit engine code; if a number can't fix something, it reports to the lead.

## Acceptance checks (lead writes these first; each must fail on the base commit)

| ID | Check |
|---|---|
| S1 | In a headless world: reversing the stick inside the initial dash window turns the fighter within 2 ticks with no skid state; a run pivot keeps at least 50% of run speed; a fighter stopped within 2 units of an edge enters `teeter`; pressing Jump while overlapping a rival's head from above gives a footstool (jumper rises, rival is put in a short tumble, usable once per airtime). World hash stays deterministic across two runs. |
| S3 | A KO through the top blast zone emits a `starKo` or `screenKo` presentation event (seeded choice, never both); the last stock's final hit emits `finalHit` and the camera reaches its zoom target within 20 frames; sim tick count, stock timing and world hash are identical to the base commit for a recorded match; all three effects respect REDUCE MOTION and REDUCE FLASHES. |
| S4 | Every one of the 11 fighters has a distinct `victory` pose set and a victory line, and a distinct `entrance`; the results scene shows the winner's pose within 1 s; entrances finish before the countdown ends and never delay the first actionable frame; pose-diff test shows each victory pose differs from idle by more than a set pixel threshold. |
| S5 | With `speechSynthesis` absent, every announcer cue still plays a synthesised fallback (audio wiring test counts cues); every stage track renders at least 60 s before looping; a `lastStock` music layer starts within 1 s of any fighter reaching the last stock; the existing audio level tests still pass. |
| S6 | A shielding fighter pushed past a platform edge slips off instead of stopping; tilting the stick while shielding moves the shield centre and a hit on the uncovered part connects; a hit of 7% or less on a fighter lying after a missed tech forces a stand-up with a set vulnerable window; an air dodge angled into a platform within 3 units slides. `tests/loops.test.ts` still finds no infinite. |
| S7 | A hitbox with `fixedKb` launches a 88-weight and a 120-weight fighter the same distance at 0% and at 150% (within 1 unit); every jab and every multi-hit move's linking hits use it; for each fighter, all hits of each multi-hit move connect on a standing dummy at 0%, 60% and 120%. |
| S8 | Match sim, 120 games per fighter at skill 7: self-destruct rate no higher than on the base commit; the CPU uses each new tool at least once per 10 matches (counted by event tags); skill N still beats skill N-1 in the existing ladder test. |
| S9 | Match sim and kill table: median KO percent 115-140 at CPU level 3 (154% today); every fighter's 1v1 win rate 45-55% over 120 games on all 13 stages; the lightest fighter's weight is at most 80 and the heaviest at least 125; the heaviest fighter's best kill move KOs at least 15 points earlier than the lightest fighter's; ultimates' data unchanged (hash check). |
| S11 | Every new mechanic and setting name appears in How to Play for keyboard, pad and touch; the tutorial or a training scenario exercises each one; the How to Play and move-list tests pass; the README mechanics section lists them. |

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

