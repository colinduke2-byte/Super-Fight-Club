# Super Fight Club: rules for every session

A browser platform fighter (Phaser 3 + TypeScript + Vite). Read README.md for the game and the layout.

## Commands

```bash
npm ci                    # install
npx tsc --noEmit -p .     # type check
npx vitest run            # full suite, ~2-3 minutes; some tests are skipped by design (env-gated measurement tools)
npx vitest run tests/<file>.test.ts   # one file
npm run artifact          # build the single page dist/super-fight-club.html
npm run smoke             # browser smoke test of the built page (Playwright is preinstalled)
npm run framedata         # regenerate docs/frame-data-*.md after move-data changes
```

Measurement tools in `tests/tools/` are slow and skipped unless their environment variable is set (see README,
"Measurement tools"). Run them one at a time and only when your task needs them.

## Engine rules (tests enforce most of these)

- `src/engine/` has no `Math.random`, no wall clock, no Phaser imports. Same inputs give the same world hash.
- Shared code never branches on a fighter id. Per-fighter behaviour lives in `src/characters/`.
- Every new gameplay mechanic gets an exported on/off constant next to its code (most live in `src/engine/fighter.ts`).
- Presentation code (`src/ui/`, `src/scenes/`, `src/audio/`) never changes the simulation.

## Owner rules

- Feel and correctness over speed.
- Ultimates are not changed.
- Kill moves start KOing middleweights from centre stage at 110-140%.
- No sprite-filter change, no online play, no unlocks, no right-stick attacks, no ledge invulnerability, no limb hurtboxes.
- Everything stays original: no other game's characters, stages, art, music or names.
- Never put the owner's personal details in commits, PRs or external requests.

## Worker rules

- Never push to `main`. Work on your own branch; open a PR to `main` and never merge it.
- Edit only the files your brief says you own.
- Never edit anything under `tests/accept/`. If an acceptance check looks wrong, stop and tell the lead why.
- Never delete or skip a test without saying so in your PR.
- `gh pr create` does not work here (GraphQL is blocked). Open PRs with:
  `gh api repos/colinduke2-byte/super-fight-club/pulls -f title='...' -f head='<branch>' -f base=main -f body='...'`
- Put your report in the PR description: what changed, evidence (test output, numbers), risks.
- Then send the lead one message: PR link, head SHA, files touched, test result, open risks.
- If you are blocked, or your approach fails its own check, say so plainly. Don't ship a guess.
