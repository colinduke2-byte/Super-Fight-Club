# RETRO Super Fight Club v70 2026-12-01

Per stream: ID | attempts | gate failures | review verdicts | outcome
- M2 jab reset + defensive stats | 2 | 1 | Fable: 1 blocking -> fixed | merged #2
- P1 star/screen KO | 1 | 0 | lead only | merged #3
- H1 hazard shields | 1 | 0 | lead only | merged #4
- M1 footstool + teeter | 2 | 1 | Fable: 2 blocking -> fixed | merged #6
- M3 edge cancel + run turn | 2 | 0 (waited for C1) | Fable: no blockers, 2 fixes | merged #7
- A1 match music | 1 | 0 | lead only | merged #8
- E2E release smoke | 2 + extension | 1 | lead | merged #9, #18
- PERF1 faster start | 2 | 0 | Fable: no blockers | merged #10
- ART1 poses | 1 | 0 | lead visual | merged #11
- F12 Meridian | 2 | 1 | Fable: originality + balance -> fixed | merged #12
- C1 CPU | 3 PRs | 0 | Fable x2: no blockers | merged #13, #16, #19
- PERF2 bundle + CI | 2 | 1 | Fable: 2 blocking -> fixed; CI stall bisected (pre-existing) | merged #14
- B1 balance | 2 + follow-up | 1 | Fable: 1 blocking (owner rule) -> fixed; re-review clean | merged #15, #21
- T1 teaching/polish | 1 | 0 | lead visual | merged #20

What went wrong (top 3) and the rule that would have prevented it
1. The first plan was built from a stale audit (v52 list), so half its mechanics already existed. Rule: before planning, verify every planned item against the current code (or run audits first).
2. Lead-owned acceptance checks hard-coded the roster size (11), breaking when Meridian landed. Rule: acceptance checks derive rosters from the registry, never a literal count.
3. Balance measured the owner rule against one victim (nova) and missed hidden moves; a reviewer caught 85-105% kills. Rule: owner-rule checks sweep every victim class and every move including hidden/follow-up moves.

What worked better than expected
- Fable reviews caught real blockers in 5 of 9 PR reviews (footstool damage/armour, balance owner-rule break, Meridian originality, bundle with Meridian, jab-reset lag).
- Measure-first spikes and audits (edge cancel, run turn, CI stall bisect) turned guesses into small precise fixes.
- Statistically honest ladder test replaced a fixed-seed test that passed by luck.

Lessons for the playbook
- Check `gh pr` draft state before merging (one merge failed silently on a draft).
- Worker sessions can be blocked by their own permission check on approved out-of-scope edits; the lead can commit those lines directly.
- The proxy here refuses tags, settings writes and ref deletion; use branches for rollback points.
