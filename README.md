# Emberfall Tactics

[![make.fun](https://make.fun/badge/best-turn-based-tactics-game-20261213-1600.svg)](https://make.fun/bounty/best-turn-based-tactics-game-20261213-1600)
[![rank](https://make.fun/badge/best-turn-based-tactics-game-20261213-1600/Richkys1/best-turn-based-tactics-game-20261213-1600/rank.svg)](https://make.fun/bounty/best-turn-based-tactics-game-20261213-1600)
[![reward](https://make.fun/badge/best-turn-based-tactics-game-20261213-1600/Richkys1/best-turn-based-tactics-game-20261213-1600/reward.svg)](https://make.fun/bounty/best-turn-based-tactics-game-20261213-1600)

Six heroes. Three maps. One road home through the ash.

**Emberfall Tactics** is a complete turn-based tactics campaign in plain
HTML/CSS/JavaScript — every tile, unit silhouette and ember painted in code
on one canvas, every sound synthesized with WebAudio, no assets and no
network. Entered in the make.fun
[best turn-based tactics game bounty](https://make.fun/bounty/best-turn-based-tactics-game-20261213-1600)
($100 across 50 paid places). Referral code: `xmc7n7gx`.

## The campaign

1. **The Cinderwood Road** — rout the ash patrol that burned the tollhouse.
2. **Glasswater Bridge** — one stone bridge, one bastion, a warden who never
   steps aside. Seize the gold point; reinforcements arrive on turn 4.
3. **The Ashen Gate** — break Warlord Vess and his gate guard between the
   slag peaks.

Levels, XP, kills and wounds carry between maps; heroes heal half their
wounds while resting, and the fallen stay fallen.

## The oath-band

| Hero | Class | Role |
| --- | --- | --- |
| Kael | Oathblade | Balanced Edge sword arm |
| Mira | Ash Lancer | Cavalry, MOV 7, Canto (moves after attacking) |
| Tobin | Thorn Archer | Range 2–3, double damage to flyers |
| Sera | Embermage | Tome ignores half of defence |
| Juno | Field Mender | Heals an adjacent ally for 12 HP |
| Pip | Skyrider | Flies over any terrain, Canto, fears bows |

Against them: ash raiders, haft brutes, hex archers, cinder cultists,
armoured gate wardens, an enemy mender, and Warlord Vess.

## Systems

- **Grid tactics** on a 14×10 board: blue movement range (Dijkstra over
  terrain costs), red weapon-reach overlay, dotted path preview, undo move
  before committing, action menu, target markers.
- **Combat forecast** before every strike: exact damage, hit % and crit %
  for attacker *and* counterattack, weapon-triangle note, support bonus,
  terrain note, lethal warning. The forecast is the resolver's own numbers.
- **Weapon triangle** — Edge > Haft > Point > Edge (+2 damage, +15 hit);
  bows double against flyers; tomes ignore half of defence; a unit 4+ SPD
  faster strikes twice; hit rolls use a two-roll average.
- **Terrain that matters** — cinderwood +20 avoid, bastion +20 avoid/+2
  def/heals 6, village heals 4, high knoll +1 bow/tome range, glasswater
  and slag peaks crossed only by flyers, a bridge worth holding.
- **Support** — adjacent allies grant +5 hit and +1 damage each (max two).
- **Enemy AI** — scores every reachable tile/target pair by expected damage,
  kill priority, counter risk and terrain safety; menders heal the most
  wounded ally and retreat; wardens hold their post; reinforcements arrive.
- **Growth** — XP for fighting and mending, stat level-ups with growth
  rates, hero report card after every map.
- **Feel** — unit slide/hop movement, attack lunges, arrows and ember
  projectiles, hit flash, screen shake on crits, floating damage/XP
  numbers, miss feedback that explains *why* ("the cinderwood hid the
  mark"), phase banners, turn-order strip with HP arcs, synthesized SFX and
  a plucked-string war loop (M to mute).
- **Deterministic** — one seeded RNG stream (`?seed=`); `?shot=cover|title|
  forecast|victory` renders arranged battle states; a title-screen demo
  mode lets the AI fight itself.

## How to play

Serve the `game/` folder with any static server and open `index.html`
(desktop Chrome, keyboard + mouse):

```sh
npx serve game        # or: python3 -m http.server -d game
```

- **Click a hero** — blue tiles are movement, red tiles weapon reach.
  Click a blue tile, then **Attack / Mend / Wait** (or **Undo move**).
- **Arrows/WASD** move the cursor, **Enter/Space** confirm, **Esc** cancel,
  **Tab** next ready hero, **E** end turn, **H** help, **M** mute.

## Structure

- `game/src/data.js` — terrain, classes, weapon triangle, the three maps
- `game/src/engine.js` — movement ranges, forecasts, resolution, XP, AI
- `game/src/render.js` — terrain tiles, unit silhouettes, overlays, panels
- `game/src/main.js` — screens, input, animation, turn flow, demo, shots
- `game/src/audio.js` — WebAudio SFX and music, synthesized
- `game/src/rng.js` — deterministic seeded randomness
- `main.ts` — copies `game/` + `screenshots/` to the output and writes
  `dossier.json` via the kit's `vendor/makefun-game.ts`

## License

MIT — see [LICENSE](LICENSE).
