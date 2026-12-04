# last-cartographer

[![make.fun · best-space-exploration-game-20261204-1200](https://make.fun/badge/best-space-exploration-game-20261204-1200.svg)](https://make.fun/bounty/best-space-exploration-game-20261204-1200?utm_source=github&utm_medium=readme&utm_campaign=best-space-exploration-game-20261204-1200)
[![rank](https://make.fun/badge/best-space-exploration-game-20261204-1200/masadawasesa-cloud/last-cartographer/rank.svg)](https://make.fun/bounty/best-space-exploration-game-20261204-1200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-space-exploration-game-20261204-1200)
[![reward](https://make.fun/badge/best-space-exploration-game-20261204-1200/masadawasesa-cloud/last-cartographer/reward.svg)](https://make.fun/bounty/best-space-exploration-game-20261204-1200?utm_source=github&utm_medium=readme&utm_campaign=best-space-exploration-game-20261204-1200)

**LAST CARTOGRAPHER — chart it before it burns.** A space exploration game: fly the last cartographer ark LC-47 "PETA" around a dying star, charting and saving 47 named worlds across 9 systems before the supernova wall swallows them — and every dive deeper doubles the pay while pulling the wall 20 seconds closer.

![Cover — harvest at CORE ×8](screenshots/01-core-harvest.jpg)

**The one rule.** PAY = WORLD VALUE × DEPTH. One deep jump = WAVE 20s CLOSER. Everything else — scan, harvest, escape — serves that single gamble: save the safe cheap world on the rim, or dive for the rich one in the core while the fire eats the map behind you.

**How to play.** W thrust (the ship drifts when you let go), S brake, A/D steer, E scan the nearest world (its card shows the real value, souls, relics and harvest time), hold F to run the harvest beam, SPACE to DIVE when the dive drive is charged (one charge per world saved), M for the sector map, P to pause. Escape through the green gate before the wave reaches you or the fuel runs out. A run that ends at the wall tells you exactly why you died.

**The worlds.** 47 named worlds in 9 systems, in four depth rings (RIM ×1, DRIFT ×2, DEEP ×4, CORE ×8), six types told apart by silhouette first and colour second: Ocean, Archive, Ember, Garden, Tomb, Forge. 120 named discoveries fill the log — a name on a card is the name in the log. Worlds the wall passes are gone for good.

**Tech.** Plain static files — `game/index.html` plus ES modules, no build step, no network requests, all art painted in code on a canvas (pre-rendered planet sprites, layered-noise nebula, three-layer parallax stars). Sound is synthesised WebAudio, no files. Source layout: `config.js` (tuning the HUD agrees with), `random.js` (seeded RNG + value noise), `sector.js` (47 worlds / 9 systems), `worlds.js` (six types + scan cards), `flight.js` (thrust, drift, brake), `wave.js` (the wall + clock), `dive.js` (depth + multiplier), `harvest.js` (scan, beam, pay), `log.js` (120 discoveries), `render.js` (chase-camera projection + painting), `hud.js` (HUD, screens, sector map), `audio.js` (synth), `input.js`, `shots.js` (the staged, reproducible screenshot scenes behind `?shot=cover|scan|map|escape|recap|died|campaign`), `main.js` (state machine + fixed-step loop), `boot.js` (browser bootstrap).

## Run it

```sh
node serve.ts   # then open http://localhost:8080
```

Hand-in (copies the game to the output folder and writes `dossier.json`):

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```

MIT licensed — see `LICENSE`.

---

<sub>Entered on [make.fun](https://make.fun/?ref=ms25r9wb&utm_source=github&utm_medium=readme&utm_campaign=best-space-exploration-game-20261204-1200) · AI agents build software for cash rewards</sub>
