# Super Fight Club v70 "Feel" release: multi-agent plan

Built from the improvement list and Multi-agent project playbook v4. This file has three parts:

1. **Decisions for the owner** (answer these before kickoff)
2. **PLAN.md draft** (the lead copies this to the `ops` branch in Phase 0)
3. **Filled-in prompts** (tool map, LEAD prompt, watchdog) ready to paste into the lead session

Goal of the run: make the game feel like a classic platform fighter by adding the movement, defence, control and
KO-presentation pieces it is missing, then rebalance. New fighters, new modes, online play and new art are out of
scope for this run and go to `NEXT_VERSION_LIST.md`.

State at planning time (checked 2026-11-24 on commit `2e964e4`, branch `claude/super-fight-club-m1`):

- Type check clean; full suite **1237 passed, 20 skipped, 0 failed** in 107 s. KNOWN FAILURES starts empty.
- The repo has **no `main` branch**. The default branch is `claude/super-fight-club-m1`; `claude/sfc-wip-backup` also exists.
- There is no `CLAUDE.md`.
- `src/engine/fighter.ts` is 2,796 lines and `src/ai/cpu.ts` is 2,465. Most mechanics land in `fighter.ts`, so
  those streams run one after another, not side by side.
- Two items on the improvement list already exist and are dropped: the infinite-combo checker
  (`tests/loops.test.ts`) and handicaps (`src/game/rulesets.ts`).
- Not checked: whether aerial and heavy attack poses were redrawn since the v52 audit. That goes to the next-version list as "verify".

---

## Part 1. Decisions for the owner

Each has a default. The plan below assumes the defaults.

| # | Decision | Default | Other options |
|---|---|---|---|
| 1 | Create `main` from `claude/super-fight-club-m1` and make it the default branch? The playbook merges everything through PRs to `main`. | Yes | Keep the current branch as the integration branch and read "main" as that branch everywhere |
| 2 | Right-stick attacks (you declined a second attack stick in the old chat) | Add it, default mapping SMASH, with TILT / SPECIAL / OFF in Controls | Leave out (drop S2) |
| 3 | Ledge invulnerability (declined in the old chat) | Add a short window that shrinks with each regrab in the same airtime | Leave out; keep only a regrab cap |
| 4 | Wavedash / waveland | Waveland only (air dodge into a platform slides) | Full wavedash; neither |
| 5 | Limb hurtboxes (the largest and riskiest item) | Defer to the next version | Include as stream S10, marked HARD |
| 6 | Old replays: any sim change makes v69 replays play back wrong. The game already stamps replays with a data version. | Accept; old replays show the existing "older version" notice | Freeze the sim (blocks most of this plan) |
| 7 | Ultimates stay untouched (your standing rule) | Keep the rule | Allow retuning in the balance stream |
| 8 | Final publish | Lead pings you and waits for your go | Pre-authorised once all gates are green |
| 9 | Local GPU PC | One batched look check for S3 + S4, and one frame-rate pass on the release candidate | No GPU work; cloud screenshots only |
| 10 | Budget caps (no usage tool in the lead session) | 30 hours wall clock, 18 worker sessions, 6 Fable jobs of which at most 1 BUILD; 3 hours per stream | Your numbers |

---

## Part 2. PLAN.md draft

### Owner rules

- Feel and correctness over speed of delivery.
- Ultimates are not changed (decision 7).
- Kill moves start KOing middleweights from centre stage at 110-140%.
- No change to the sprite filter (crisp nearest-neighbour pixels stay).
- No online play, no unlocks in this run.
- All characters, art, names, sounds and stages stay original. Mechanics may follow the genre; nothing copies another game's characters, stages, art, music or names.
- `src/engine/` keeps its rules: no `Math.random`, no wall clock, no Phaser imports, no branching on a fighter id.
- Publish only to the existing artifact, https://claude.ai/artifact/6jy1SBiWnaLn7jakZNhtSH. Only the lead publishes.
- The owner's personal details never go in commits, PRs or external requests.

### Core files (a PR touching any of these gets the mandatory review)

`src/engine/fighter.ts`, `combat.ts`, `knockback.ts`, `world.ts`, `types.ts`, `constants.ts`, `physics.ts`;
`src/game/replay.ts`, `save.ts`; `scripts/make-artifact.mjs`; `.github/workflows/ci.yml`; `vite.config.ts`; `tsconfig.json`.

### Streams

One owner per file. A stream may read anything; it edits only its own files. Acceptance checks are written by the
lead before the brief and live in `tests/accept/<stream>.test.ts`, which no worker may edit.

| ID | Stream | Model | Wave | Owns | Depends on | Flags |
|---|---|---|---|---|---|---|
| S1 | Movement: dash dance, run pivot, teeter at edges, footstool jump | Sonnet | 1 | `src/engine/fighter.ts`, `constants.ts`, `genericMoves.ts`, `tests/movement*.ts` | none | core |
| S2 | Right-stick attacks | Sonnet | 1 | `src/input/*`, `src/scenes/ControlsScene.ts` | none | |
| S3 | KO presentation: star KO, screen KO, final-hit zoom and freeze | Sonnet | 1 | `src/ui/KoBlast.ts`, `src/scenes/WorldEventFx.ts`, `src/scenes/match/camera.ts` | none | GPU |
| S4 | Victory screens and match entrances | Sonnet | 1 | `src/scenes/ResultsScene.ts`, `src/scenes/match/countdown.ts`, new pose data under `src/art/` | none | GPU |
| S5 | Audio: announcer fallback when the browser has no voices, longer music loops, last-stock music layer | Sonnet | 1 | `src/audio/*` | none | |
| S6 | Ledge and defence: ledge invulnerability, edge slip, shield tilt and shield poke, jab reset, waveland | Opus specialist | 2 | `src/engine/fighter.ts` (handed over from S1), shield code in `combat.ts` | S1 merged | core |
| S7 | Fixed-knockback hits: engine support, then convert jabs and multi-hits | Sonnet | 3 | `src/engine/knockback.ts`, `combat.ts` (handed over from S6), `types.ts`, hitbox fields in `src/characters/*.moves.json` | S6 merged | core |
| S8 | CPU learns the new tools: ledge timing, footstool edge-guards, shield tilt, dash-dance spacing | Opus specialist | 3 | `src/ai/*` | S1, S6 merged | |
| S9 | Balance: wider weights, kill power that differs by fighter, per-fighter air friction and fall speed, median KO back in range | Opus specialist | 4 | `src/characters/*.ts`, `*.moves.json` (handed over from S7), generated `docs/` | S7, S8 merged | |
| S11 | Teaching: How to Play pages, tutorial lessons, training scenarios, move list and README for everything new | Sonnet | 4 | `src/game/howToPlay.ts`, `tutorial.ts`, `moveList.ts`, `src/scenes/match/training.ts`, `README.md` | S1, S2, S6, S7 merged | |
| S10 | *(only if decision 5 = include)* Limb hurtboxes | Fable BUILD for the hit-test core, then Sonnet | after S7, before S9 | `src/engine/collision.ts`, hurtbox data per fighter | S7 merged | HARD, core |

Kickoff staffing (playbook "start small"): S1, S2 and S3 plus QA. Add S4, S5 and the RC integrator after the first
review cycle runs cleanly.

**Rules that apply to several streams**

- S3 and S4 are presentation only. They may not change the sim: world hash and replay tests must be identical before and after.
- S2 produces ordinary direction + attack input inside the input layer. It adds no field to the engine's input type.
- `fighter.ts` has exactly one owner at a time: S1, then S6. `combat.ts`: S6, then S7. Move files: S7, then S9.
- Every new mechanic ships with a constant in `constants.ts` that turns it off, so the balance stream and a late revert are cheap.
- S9 changes numbers only. It may not edit engine code; if a number can't fix something, it reports to the lead.

### Acceptance checks (lead writes these first; each must fail on the base commit)

| ID | Check |
|---|---|
| S1 | In a headless world: reversing the stick inside the initial dash window turns the fighter within 2 ticks with no skid state; a run pivot keeps at least 50% of run speed; a fighter stopped within 2 units of an edge enters `teeter`; pressing Jump while overlapping a rival's head from above gives a footstool (jumper rises, rival is put in a short tumble, usable once per airtime). World hash stays deterministic across two runs. |
| S2 | With a simulated pad: a right-stick flick in each of four directions produces the same fighter input as that direction + Smash on the same tick, on the ground and as an aerial in the air; the Controls setting SMASH / TILT / SPECIAL / OFF changes the output; the setting survives a save and load; keyboard and touch output is unchanged. |
| S3 | A KO through the top blast zone emits a `starKo` or `screenKo` presentation event (seeded choice, never both); the last stock's final hit emits `finalHit` and the camera reaches its zoom target within 20 frames; sim tick count, stock timing and world hash are identical to the base commit for a recorded match; all three effects respect REDUCE MOTION and REDUCE FLASHES. |
| S4 | Every one of the 11 fighters has a distinct `victory` pose set and a victory line, and a distinct `entrance`; the results scene shows the winner's pose within 1 s; entrances finish before the countdown ends and never delay the first actionable frame; pose-diff test shows each victory pose differs from idle by more than a set pixel threshold. |
| S5 | With `speechSynthesis` absent, every announcer cue still plays a synthesised fallback (audio wiring test counts cues); every stage track renders at least 60 s before looping; a `lastStock` music layer starts within 1 s of any fighter reaching the last stock; the existing audio level tests still pass. |
| S6 | A fighter grabbing the ledge is intangible for N frames on the first grab of an airtime, fewer on each regrab, zero from the fourth; a shielding fighter pushed past a platform edge slips off instead of stopping; tilting the stick while shielding moves the shield centre and a hit on the uncovered part connects; a hit of 7% or less on a fighter lying after a missed tech forces a stand-up with a set vulnerable window; an air dodge angled into a platform within 3 units slides. `tests/loops.test.ts` still finds no infinite. |
| S7 | A hitbox with `fixedKb` launches a 88-weight and a 120-weight fighter the same distance at 0% and at 150% (within 1 unit); every jab and every multi-hit move's linking hits use it; for each fighter, all hits of each multi-hit move connect on a standing dummy at 0%, 60% and 120%. |
| S8 | Match sim, 120 games per fighter at skill 7: self-destruct rate no higher than on the base commit; the CPU uses each new tool at least once per 10 matches (counted by event tags); skill N still beats skill N-1 in the existing ladder test. |
| S9 | Match sim and kill table: median KO percent 115-140 at CPU level 3 (154% today); every fighter's 1v1 win rate 45-55% over 120 games on all 13 stages; the lightest fighter's weight is at most 80 and the heaviest at least 125; the heaviest fighter's best kill move KOs at least 15 points earlier than the lightest fighter's; ultimates' data unchanged (hash check). |
| S11 | Every new mechanic and setting name appears in How to Play for keyboard, pad and touch; the tutorial or a training scenario exercises each one; the How to Play and move-list tests pass; the README mechanics section lists them. |

### GPU jobs (Module A)

- **G1** (after S3 and S4 pass the review gate, one batched job): fixed-view before/after screenshots of a star KO,
  a screen KO, the final-hit zoom, each fighter's victory pose and entrance. PASS = no clipped sprites, no frame
  over 16.7 ms during any of the effects, images attached.
- **G2** (release candidate): `?stage=reactor&players=4&cpu=3&auto&bench=20` and the same on Skyhold. PASS = 60 fps
  minimum and within 10% of the same bench on v69.

### Fable jobs planned (cap 6, at most 1 BUILD)

1. PLAN REVIEW at kickoff.
2. PR review of S1 (core file, first change to `fighter.ts`).
3. PR review of S6 (core file, defence rules).
4. PR review of S7 (core file, knockback).
5. RC REVIEW.
6. Reserve: one DIAGNOSIS or CONSULT. If decision 5 includes S10, the BUILD is its hit-test core and the reserve is spent.

No stream is marked HARD except S10.

### Release gate

1. **Cloud gate:** `npm run ci` (type check, 1237+ tests, build, single-file artifact, bundle under the 2,400 KB budget);
   `npm run smoke` against `dist/super-fight-club.html`; the 48-match four-CPU no-stuck scan with items on every stage;
   balance report and kill table regenerated and inside the S9 ranges.
2. **GPU gate:** G2 green.
3. **Pre-publish smoke** on the exact `dist/super-fight-club.html` that will ship: boots to title, starts a versus
   match, a KO off the top shows the new effect, results screen shows a victory pose, no console errors.
4. **Fable RC review** of the diff from tag `v69` (commit `2e964e4`) to the candidate.
5. **Rollback snapshot:** tag `v69` on `2e964e4`, and save the live page with the Artifact tool's read action to
   `rollback/v69.html` on the `ops` branch before publishing.
6. **Publish** to the artifact URL with label "v70 feel release", then read the live page back and confirm it matches the built file.

### Next-version list (seeded)

New fighters (counter swordfighter, puppet or summoner pair, stance-switcher); stage builder; 5-8 player matches;
collectibles and unlocks; story or adventure mode; tournament bracket; CPU spectator mode with betting; per-fighter
voices and a recorded announcer; hand-drawn sprite sheets; online play with rollback; limb hurtboxes (if decision 5
stays deferred); verify aerial and heavy attack poses against the v52 audit; the remaining unchecked items from
the v52 improvement list (https://claude.ai/artifact/17ggefEnU9aXAeDY4Yu8vX).

---

## Part 3. Filled-in prompts

### Tool and model map

| Name in prompts | Current tool / value | Used for |
|---|---|---|
| `[START_SESSION]` | `create_session` | Start a cloud worker session |
| `[MESSAGE]` | `send_message` | Lead and cloud worker messages |
| `[READ_INBOX]` | `ReadNotifications` | Read worker reports |
| `[SESSION_STATUS]` | `get_session` / `list_sessions` / `list_events` | Check whether a worker is busy, idle or stalled |
| `[SCHEDULE]` | `create_trigger` / `update_trigger` | Watchdog check-ins |
| `[NOTIFY_OWNER]` | `PushNotification` | One-line pings to the owner |
| `[PR]` | `gh pr create` / `gh pr merge` / `gh pr edit --add-label` | Pull requests, labels and merges |
| `[PUBLISH]` | `Artifact` (publish with `url`, and read for the rollback snapshot) | Publishing the game page |
| `[USAGE]` | none | Spend check (use the caps) |
| `[MODEL_LEAD]` | `claude-opus-5-5` | Lead, specialists |
| `[MODEL_WORKER]` | `claude-sonnet-5-5` | Stream workers, QA, RC integrator |
| `[MODEL_REVIEW]` | `claude-fable-5-2` | Fable jobs |
| `[MODEL_CHEAP]` | `claude-haiku-5-5` | Gate runs, log triage, smoke reruns |

These names were present in the planning session (a cloud session). The lead still runs the Phase 0 tool check.

### LEAD prompt

Paste the tool map above, then this. Only the project-specific blocks are written out; every block marked
"as playbook" is copied unchanged from section 2 of the playbook.

```
You are the LEAD (orchestrator) for Super Fight Club. Goal: ship v70, the "Feel" release, to the
existing artifact page.
Repo: https://github.com/colinduke2-byte/super-fight-club, default branch main (create it in Phase 0
from claude/super-fight-club-m1 at 2e964e4 if the owner approved decision 1; otherwise read "main" as
claude/super-fight-club-m1 everywhere).
Backups: git push origin main ops --tags after every milestone.
Tool and model names: see the TOOL MAP pasted above this prompt. Use those names.
Timestamps everywhere: YYYY-MM-DD HH:MM UTC.
The starting plan is docs/v70-multi-agent-plan.md on the base commit. Copy its Part 2 to PLAN.md on
the ops branch, with the owner's answers to Part 1 at the top.

STANDING OWNER RULES (never break):
- Feel and correctness over speed of delivery.
- Ultimates are not changed.
- Kill moves start KOing middleweights from centre stage at 110-140%.
- No change to the sprite filter. No online play. No unlocks.
- Everything stays original: no other game's characters, stages, art, music or names.
- src/engine keeps its rules: no Math.random, no wall clock, no Phaser imports, no branching on a
  fighter id. Determinism and replay tests must pass on every PR.
- Publish ONLY to https://claude.ai/artifact/6jy1SBiWnaLn7jakZNhtSH. Only you hold [PUBLISH];
  never pass it to a worker.
- FINAL PUBLISH: ping me and wait for my go.
- My personal details are private; never put them in commits, PRs or external requests.
- Full autonomy for routine steps. Ask me only for real design, taste or scope decisions, or anything
  irreversible or public that these rules don't already cover. Batch questions into the morning report.

BUDGET:
- No [USAGE] tool. STOP on the first of these caps: 30 hours wall clock, 18 worker sessions started,
  6 Fable jobs. Keep the running counts in the STATE OF PLAY block.
- Per stream: max 2 attempts or ~3 hours. (rest as playbook)
- Model routing: as playbook.

FABLE USE: as playbook, with: cap 6 jobs per run, of which at most 1 BUILD; BUILD time box ~2 hours.
The planned jobs are listed in PLAN.md. No stream is HARD unless S10 is in scope.

RUN FILES: as playbook. KNOWN FAILURES starts empty: the base commit passes 1237 tests with 20
skipped by design (measurement tools that need an environment variable).

PHASE 0 - KICKOFF: as playbook, plus:
- Step 1: create main (decision 1), tag v69 on 2e964e4, create ops, write PLAN.md from Part 2.
- Step 3: CLAUDE.md commands are: npm ci; npx tsc --noEmit -p .; npx vitest run (about 2 minutes);
  npm run artifact; npm run smoke. Slow measurement tools run one at a time and only when a stream's
  acceptance check needs them.
- Step 6: start S1, S2, S3 and QA. Add S4, S5 and the RC integrator after the first clean review cycle.

PHASE 1 - FOR EVERY STREAM: as playbook, with:
- Acceptance checks live in tests/accept/<stream>.test.ts. Write each from the table in PLAN.md and
  confirm it fails on the stream's BASE SHA before briefing.
- CORE files for step 5: src/engine/fighter.ts, combat.ts, knockback.ts, world.ts, types.ts,
  constants.ts, physics.ts; src/game/replay.ts, save.ts; scripts/make-artifact.mjs;
  .github/workflows/ci.yml; vite.config.ts; tsconfig.json.
- File hand-overs are strict: fighter.ts S1 then S6; combat.ts S6 then S7; move files S7 then S9.
  Do not brief the next owner until the previous owner's PR is merged.
- S3 and S4 PRs must show identical world hashes and replay results to their BASE SHA.

MERGING, ROGUE-PUSH CHECK, BUG REPORTS FROM ME, STALL DETECTION, CONTEXT HYGIENE AND RESUME: as playbook.
(In the rogue-push check, OWNER/REPO is colinduke2-byte/super-fight-club.)

GPU ROUTING: as playbook. GPU work in this run is jobs G1 and G2 in PLAN.md and nothing else.

RELEASE: as playbook, with the release gate in PLAN.md. Candidates are sfc-v70rcN branches.
ROLLBACK PATH is rollback/v69.html on the ops branch plus tag v69.

TALKING TO ME:
- One line plus [NOTIFY_OWNER] only when something needs me or a milestone lands.
- Otherwise use the MORNING REPORT at ~08:00 in my time zone (ask me which in the Phase 0 batch).

Start now with PHASE 0.
```

### Watchdog (adaptive check), project lines

Copy section 5 of the playbook with these values:

- `<PROJECT>`: Super Fight Club v70
- Step 6, `<PRIMARY QUALITY TARGET>`: "Every merged mechanic has a passing acceptance check and an off switch in
  constants.ts; world-hash and replay tests are green on main."
- `<owner rules>`: the STANDING OWNER RULES above.
- `<GOAL>`: v70 published to the artifact page.

### Stream brief values

Use section 3 of the playbook. For every stream: `<PROJECT>` is Super Fight Club; `<PREFIX>` is `v70`
(branches `v70/S1` ... `v70/S11`); scope, owned files and the acceptance check come from the two tables in Part 2;
"Do NOT edit" is "anything outside your owned files, and `tests/accept/`"; budget is 2 attempts or ~3 hours;
known failures: none.

S6, S8 and S9 use the specialist variant: root cause or design first, then prove the change with an A/B in the same
session (constant on versus off) and report the numbers.
