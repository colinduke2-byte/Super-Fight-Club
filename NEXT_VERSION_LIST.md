# NEXT VERSION LIST

Larger fixes and improvements, from the whole-game review of version 70 (2026-12-22) plus what was already open.
Size: S = under a day of agent work's worth of change, M = one focused change, L = several, XL = a project.
"Owner" = needs the owner's decision before anyone starts. Small bugs from the same review were fixed in version 71 (PR 22, main fb61eb42).

## 1. Do first: players hit these

1. **Arrow keys in the menus switch off WASD in the match (M).** One player who presses an arrow key in a menu starts the match on
   the arrow-key set: WASD and J do nothing, though the page says "WASD move, J attack". Let both sets drive a lone keyboard
   player until a second one joins (training already does). Check replays, rebinding, prompts. `src/input/menuInput.ts:143`.
2. **CPUs can't get past projectile spam (M).** A Rime standing still and tapping neutral special held off level 9 Nova, Halcyon,
   Riptide, Obelisk and Meridian for 60 s (190-227 damage dealt, 13 or less taken). Needs shield-walk / jump-over approaches.
   Freeze immunity after a freeze would be a balance change (owner).
3. **"Rotate your phone" has no way out (M, owner picks the wording).** With rotation lock on you can't play or quit. Add QUIT and
   PLAY ANYWAY. `src/display.ts:216`.
4. **Small-screen layouts (M).** Records (MATCHUPS, HISTORY, STATS) unreadable in phone landscape; Settings help over the last row; titles under BACK and
   tiny How to Play text in portrait.
5. **Arcade, Gauntlet and Endless runs are lost if the page closes (M).** Offer CONTINUE RUN between fights.
6. **TEXT SIZE 150% makes some text smaller (M).** Character select and stage select shrink to fit; both need a real large layout.
7. **Automatic tests for phones and the hosted frame (M).** CI is desktop only: add sandboxed-frame boot, one-tap sound, pause and
   resume, stick plus button, fullscreen, rotate; WebKit and Firefox boots; run release.mjs in CI.

## 2. Look and feel

8. **Stronger poses (L-XL, owner).** Idle, walk, dash, landing and get-up differ mostly in the legs; Meridian's jab, forward tilt, dash
   attack, side special and ultimate share nearly one lunge. The biggest lift to perceived quality.
9. **Art cut flat at the frame edge (M).** Brick's fists at the top of up smash; knocked-down poses of Brick, Meridian and others.
10. **Stage and rules picking (M).** Thumbnail next to the stage chip; STANDARD and COMPETITIVE in the rules panel.
11. **Training's frame-data view (M-L).** A proper startup / active / recovery bar with damage and advantage instead of raw debug text.
12. **Results damage graph with 4 players (M).** About 15 px tall; give it its own panel.
13. **Home, MORE and the first loading screen are bare (M, owner).** Art in the tiles; MORE opens on SOLO; silhouettes while loading.
14. **Spectator banner covers the fight (S-M, owner).** Shrink to a corner chip after a few seconds.
15. **Colours (S, owner).** Unearned medal goals and the results quote are dim; damage numbers get darker, not brighter, past 200%.

## 3. Fighting rules (all owner decisions)

16. **Hold Down to skip the ledge (S).** Fast-falling past the edge always grabs it, which blocks low edge-guards. Best depth for its size.
17. **Footstool on a grounded rival guarantees a follow-up (S).** Every fighter has an aerial that lands inside the 26-frame stun.
    About 18-20 frames would remove most of them, but not Vex's.
18. **Obelisk's Crystal Spire goes through shields (S).** Nothing in the game says so. Make it blockable, or say so.
19. **Super armour doesn't stop hazards, bombs, thrown items or pillars (M).** One shared path for every non-fighter hit.
20. **Close games run long (M).** CPU matches end at a median 154-160%, against a 110-140% target for kill moves. Room is in down
    smash, back air and back throw. Part of it may be the CPU missing kills.
21. **Cinematic ultimates miss a rival in hitstun and still spend the meter.** Ultimates stay as they are; add a line to How to Play?

## 4. Modes, records and saves

22. **Player names in replays, history and results (M).**
23. **Records mix difficulties and co-op (S-M, owner).** An Easy Gauntlet time erases a Very Hard one; co-op clears count as solo.
24. **Target Smash ghosts have no game version (S-M).** They can drift after a fighter changes; also after changing SMASH ATTACKS mid-run.
25. **Full progress in the save export (M).** Course bests, ghosts, settings, bindings.
26. **More reasons to come back (M-L).** Daily calendar with past days, medals per difficulty, a "next goal" line on Home.
27. **CPU can't reach Skyhold's high cloud, or Apex's top as Riptide (S-M).**
28. **Older arcade routes never meet Meridian (S-M).** Remove the runs.test exemption with it.
29. Stamina mode has no music-intensity trigger. CPU skill 6-8 are thin steps (~56% each).

## 5. Phones and devices

30. **Fighter art memory (L, owner).** About 240 MB of textures at the title, 325-347 MB in a 4-player match with alternate looks.
    Smaller sheets on phones, or load only the fighters in use (keeps quality, adds loading at character select).
31. **Controllers without the standard layout (M).** Wrong buttons and a dead D-pad; needs a "press each button" setup screen.
32. **Keyboard player 2's Smash is Right Shift (S-M, owner).** Five taps opens the Windows Sticky Keys prompt.
33. Announcer on iPhone and all real-device behaviour: needs someone with the hardware. Screen-reader support.
34. GPU warm-up per match on low-end devices: prewarm during the VS splash.

## 6. Engine housekeeping

35. world.hash() skips stoolGuard, footstoolUsed, jabResets, skidFrom, facing, hitstun, hitlag, invuln, shield health, item vy; states
    are mixed in by name length, so "idle" and "roll" look the same.
36. Balance margin: several middleweight kills sit exactly at 110%; charged smashes and Vent at high Heat are unmeasured.
37. Jab finishers eligible for jab reset (nova jab3, rime jab3, meridian jab3 hitbox 0).
38. CPU lunge check gaps (Vex Blink Strike, Rime upB, Overseer-versus upB; Riptide ftilt->sideB from the lip; Brick neutralB with 7 px).
39. CPU with team attack on: a recovery double jump can footstool a teammate.
40. Teeter on platforms narrower than twice the half-width; held-item overlay uses sim facing.
41. VersusSplash / Results wait for base sheets only; StoryScene drops back-up rivals whose sheet is missing; cold deep links wait for
    the whole roster.
42. Damage inside a cinematic ultimate ignores the damage-ratio rule (left alone: ultimates are off limits).
43. Bundle headroom is small (2400 KiB budget).

## 7. Big ideas

More fighters (puppet or summoner pair, stance-switcher), stage builder, 5-8 players, story mode, tournament bracket, king of the hill
and coin modes, CPU spectator betting, per-fighter voices and a recorded announcer, hand-drawn sheets.

Not wanted by the owner: online play, unlocks, right-stick attacks, ledge invulnerability, limb hurtboxes, sprite-filter change.
Closed: "download links do nothing" (there are none; exports copy as text and work in the sandbox).
