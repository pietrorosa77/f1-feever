# F1 Feever

Arcade Formula 1 racing in the browser, seen from above. Pick one of the 11 teams and 22 drivers of the 2026 grid, then race the 26 circuits on a wide road in the rain, at night or both, and fight for a 23-round championship. No account, no download, no sound files: everything is drawn and synthesised by the code.

**[Play F1 Feever](https://pietrorosa77.github.io/f1-feever/)** · **[Back to Pietro's Arcade](https://pietrorosa77.github.io/tank-arena/arcade/)**

F1 Feever is built on the engine of [Turbo Mayhem](https://pietrorosa77.github.io/turbo-mayhem/): the driving, the computer drivers, the camera, the tile-cached renderer, the menus, the pad and touch handling and the look are all that game's. What is new is the racing around them: circuits, tyres, pit stops, weather, grandstands and a season.

## What is in it

- **Championship:** the 23 Grands Prix of the 2026 calendar in order, points for the first ten (25, 18, 15, 12, 10, 8, 6, 4, 2, 1), a drivers' and a constructors' table. The season is saved after every race (**CONTINUE** picks it up).
- **Quick race:** one race on any of the 26 circuits (the 2026 calendar plus Sakhir, Jeddah and Imola from 2025). Nothing is saved.
- **Driving:** the car handles like Turbo Mayhem's open-wheeler: quick to turn in, easy to catch, with a driving aid (on by default) that brakes before a corner you are about to overshoot.
- **Tyres:** SOFT grips the most and wears out first, HARD lasts, MEDIUM is in between. WET tyres are the only ones that grip in the rain and they melt on a dry road. Grass clogs them, sliding and corners wear them.
- **Pit stops:** call the stop (B, Y on a pad, PIT on touch) and the car is taken through the pit lane at the end of the lap and fitted with the tyres you picked (T, X, TYRES). It also mends the car: the more damage, the longer the stop.
- **Rain:** a wet road (about a third less grip), cars that slide, brake later and throw up spray, a rain light on every car and a wet look on the circuit. **Night:** floodlights along the road, headlight beams, brake lights. Both are set in the setup (TIME OF DAY, WEATHER), follow each circuit in AUTO (Singapore, Las Vegas, Qatar, Abu Dhabi, Bahrain and Jeddah race under the lights), and night can be switched in the pause menu. `?night` and `?rain` in the address force them.
- **Slipstream, damage, setup:** staying behind a car gives its wake; knocks slow the car but never break it; wings and suspension trade top speed for grip, and the kerbs for the road.
- **Circuits:** the real layouts, redrawn wider and gentler for an arcade car (see below), with grandstands on the start straight and the corners, a pit lane with a box for every team and, at Suzuka, the bridge.
- **Controls:** keyboard, any standard game pad (with rumble), and touch (a steering bar and buttons: the car accelerates by itself).

| | Keyboard | Game pad | Touch |
|---|---|---|---|
| Accelerate | W / ↑ | RT | automatic |
| Brake, reverse | S / ↓ | LT | BRAKE |
| Steer | A D / ← → | left stick or D-pad | the bar |
| Pit stop | B or Space | Y | PIT |
| Pit tyres | T | X | TYRES |
| Reset the car | R | BACK | RESET |
| Pause | P or Esc | START | ❚❚ |
| Sound, frame rate | M, F | | |

Add `?mute` to the address to keep a page silent without touching the saved settings, and `?fps` for a frame-rate readout.

## The circuits

The layouts come from the open data of [bacinger/f1-circuits](https://github.com/bacinger/f1-circuits) (MIT licence, pinned revision, licence in [`public/circuit-license.txt`](./public/circuit-license.txt)). A real circuit is far too tight for a road as wide as an arcade one, so `scripts/arcade-circuits.mjs` relaxes each of them offline: the centreline is a springy rod that is pulled back to where the survey had it, may not bend tighter than the road needs and may not come near another part of the circuit. The result, in `src/game/arcade.json`, looks like the real circuit and can be driven. The pit lane, the grandstands and the scenery are placed at run time. Each circuit card in the menus links to the circuit's Grand Prix page on formula1.com and to its page in the [circuit guide](https://f1-circuits.com), for the photographs and the history.

```sh
node scripts/import-circuits.mjs    # fetch the survey into src/game/layouts.json (needs Node and curl)
node scripts/arcade-circuits.mjs    # relax it into src/game/arcade.json
```

## The grid

The teams, drivers, numbers, chassis and power units are those on [formula1.com's teams page](https://www.formula1.com/en/teams) on 4 December 2026. The cars and helmets are original cartoon drawings in each team's colours, with no photographs or logos taken from Formula 1, and their speeds are an arcade rating, not data. Official profiles and photographs are on [formula1.com](https://www.formula1.com/en/teams).

Inspired by the top-down view and the race strategy of [Warm Up (1991)](https://it.wikipedia.org/wiki/Warm_Up_(videogioco)); it uses none of its code, graphics or sound. An independent project by Pietro Rosa, not affiliated with Formula 1, the FIA, any team or any driver.

## Development

```sh
npm ci
npm run dev       # the game, with window.__app for poking at it from the console
npm test          # the circuits, the races, the pit stops, the season and the controls
npm run build     # type-check and build into dist/ (it also runs from dist/index.html on disk)
npm run preview
```

TypeScript, Vite and Canvas 2D, with no runtime dependencies. The simulation runs at a fixed 120 steps a second and the picture is interpolated from it; the circuit is painted once into tiles and the cars are pre-drawn sprites, so a frame costs a few milliseconds of script. `?fps` shows how long the game itself took (`cpu` update + render) next to the frame rate. The [Pages workflow](./.github/workflows/pages.yml) tests and builds before it publishes from `main`.

```
src/game     the rules: circuits, cars, races, AI, pit stops, the season (no browser needed)
src/render   the picture: the circuit, the cars, weather, night, the HUD
src/core     input, game pads, touch, audio, storage
src/ui       the screens
```
