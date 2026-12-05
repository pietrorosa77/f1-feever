# F1 Feever

Arcade Formula 1 racing in the browser, seen from above. Pick one of the 11 teams and 22 drivers of the 2026 grid, qualify from the pit lane, then race the 26 circuits on a very wide road in the rain, at night or both, at over 300 km/h, and build a career: season after season, with retirements, new drivers, transfers, new cars and a lap record on every circuit. No account, no download, no sound files: everything is drawn and synthesised by the code.

**[Play F1 Feever](https://pietrorosa77.github.io/f1-feever/)** · **[Back to Pietro's Arcade](https://pietrorosa77.github.io/tank-arena/arcade/)**

F1 Feever is built on the engine of [Turbo Mayhem](https://pietrorosa77.github.io/turbo-mayhem/): the driving, the computer drivers, the camera, the tile-cached renderer, the menus, the pad and touch handling and the look are all that game's. What is new is the racing around them: circuits, qualifying, tyres, pit stops, the rules of a Grand Prix, weather, grandstands and a season.

## What is in it

- **Career:** the 23 Grands Prix of the 2026 calendar in order, points for the first ten (25, 18, 15, 12, 10, 8, 6, 4, 2, 1), and two titles at the end of the season: the drivers' and the **constructors'** (the car builders': a team scores what its two drivers do). Then another season. The career is saved after every race (**CONTINUE** picks it up) and a finished season shows both champions.
- **The winter:** between two seasons the grid changes, in a way that is drawn from the career (the same career always goes the same way). **Drivers retire after the season in which they are 35 or more**: after the first season Alonso, Hamilton, Hülkenberg, Pérez and Bottas are gone, and young drivers with **new, generated names** (23 nationalities, with their own numbers, three-letter codes and helmets) take their seats, with a lot to grow into. Drivers whose contract is over **move to the teams that want them** (the best teams choose first, by the driver's skill, his season and what he may become), the rest sign a new contract, and **the teams build their cars for next season**: the ones that did well build on them, a runaway team is pulled back, and there is luck in it (the news screen shows each car, before and after). Young drivers improve until their mid-twenties, are steady until 31 and then slip. Your own driver is not moved around: when his contract is over (a career starts with three seasons) the teams that have a seat make you an offer, better ones the better you finished, and you choose; and when he retires you choose his successor, among a prodigy, a complete driver and a safe pair of hands.
- **Track records:** every circuit has a **lap record** (the fastest lap of a race) and a **pole record** (the fastest lap of a qualifying session), kept between games. Every lap of every car goes to the book, so a computer driver can take a record too. They start out, set by drivers of the past, just under what the computer drivers do on the usual difficulty (see `src/game/records.ts`). They are shown under each circuit in the menus, on the dashboard in the race (REC, and POLE REC in a session, in gold when it is yours), announced the moment a lap beats them and noted in the results. **RECORDS & HONOURS** on the title screen has the book of the 26 circuits and the hall of fame of the career (champions of every season, your titles, wins and podiums).
- **Quick race:** one race on any of the 26 circuits (the 2026 calendar plus Sakhir, Jeddah and Imola from 2025), with the drivers of 2026. Nothing is saved but the records.
- **Big cars, one very wide road:** the cars are 110 units long and the road is eight and a half of them across, the same everywhere (there is no setting for it), so a pack of cars has room to race. The pit lane is as generous: a fast lane nearly two cars wide, a working lane with a box for every team, and bays half as wide again as a car.
- **Speed:** a flat-out car does about 1,200 units a second, ten of its own lengths: twice as fast as before, on circuits twice as big, so a lap still takes about 50 seconds and the cars handle as they did. The camera pulls back and looks further ahead the faster you go (and a little more when the battery is deployed), thin streaks of air stay in the world and rush past, the edges of the picture close in, and the wind roars. The HUD shows km/h (a flat-out car reads over 300).
- **Driving:** the car handles like Turbo Mayhem's open-wheeler: quick to turn in, easy to catch, with a driving aid (on by default) that brakes before a corner you are about to overshoot.
- **Qualifying:** before every race (unless the setup says SKIP) there is a five-minute session. Your car waits in its bay in the pit lane, nose to the lane, while the traffic monitor counts the cars on the track and in the pits and says how close in time each is to the moment you would be at the pit exit. Pick tyres, go out (the car is fitted with them, drives out of its bay and down the lane), make an out lap, then a timed lap, and come back in: the car reverses into its bay. The out lap is for **warming the tyres**: they leave the garage cold, and cold tyres grip less, so swing the car from side to side on the straights and brake hard now and then, as the real drivers do, until the temperature bar is in the green (the computer drivers weave too). The computer drivers go out as they like, some early, most together at the end. A lap begun before the flag still counts. The grid is the order of the best laps, and a driver with no time starts last. The starting grid screen shows the times.
- **Tyres, their temperature and the compulsory stop:** the tyres decide races. SOFT grips the most and wears out first, HARD lasts, MEDIUM is in between, and over a Grand Prix that shows in the lap times (a soft is up to 1% quicker than a medium, a hard one to 2% slower). The tyres must suit the weather: **WET tyres are the only ones that grip in the rain, and a slick there is 40 to 80% slower over a lap, whatever the compound** (it brakes and pulls away worse, loses top speed and the rear lets go), while a wet on a dry road is 8 to 18% slower and melts. A set wears with the *distance of the race*, not with the laps you run, so a short race and a long one ask for different tyres; grass clogs them, and sliding and corners wear them more. **Temperature:** a tyre only grips inside a window (the green of the TYRE TEMP bar); cold ones (a new set, a gentle lap) give up to a third of their grip and brake worse, too hot ones wear faster and lose some. Corners, sliding, braking and pulling away heat them, the air and a wet road cool them. In every race of two laps or more a stop for tyres is compulsory: finish without one and 30 seconds are added to your time. The computer drivers plan their stop by the tyres they started on, and fit what suits what is left.
- **Pit stops:** call the stop (B, Y on a pad, PIT on touch) and the car is taken through the pit lane at the end of the lap, into the box of its team, and fitted with the tyres you picked (T, X, TYRES; a star marks the set the pit wall advises). It also mends the car: the more damage, the longer the stop. The two cars of a team share one box, so the computer driver whose team-mate is in the pit goes round again. The cars in the lane keep to the limit and follow one another, a car's length and a little more apart; they do not collide.
- **Oil and debris:** a badly damaged car leaves oil behind it, the marshals now and then miss a spill, and a hard crash drops pieces of car on the road. Drive over oil or a piece and you spin (and the piece damages you). The computer drivers steer round what they see; a badge and the map warn you.
- **Active aerodynamics and the battery:** on a straight with the throttle down the wings open by themselves (X: less drag, more top speed, less grip) and close for the brakes and the corners (Z); they stay shut in the rain. The battery charges under braking and when you lift, and the boost key (Space, Shift, RB or BOOST) deploys it for more power. Within a second of the car ahead, from the second lap, OVERTAKE MODE gives a lot more and drains the battery more slowly.
- **Slipstream and trails:** staying behind a car on a straight gives you its wake (more speed and acceleration); every fast car leaves a faint line behind each tip of its rear wing, brighter the faster it goes, blue (violet in Overtake Mode) while it deploys the battery, with a flame at the tail; tyres leave marks on the road.
- **Rain:** a wet road (a third less grip), cars that brake later and throw up spray, a rain light on every car and a wet look on the circuit. **Slicks in the rain are slow and hard to drive:** they have little grip, the rear lets go in the corners (the car spins if you push), pulling away in a bend makes it worse, and the top speed drops, so slow down or stop for WET tyres (the computer drivers on slicks drive a good deal slower and rarely spin). **Showers:** a dry race left to WEATHER: AUTO can, not often (a few races in a hundred, more where it rains more), get a shower in the middle of it: dark clouds, then rain that builds up, and a road that is soaked a few seconds later; the computer drivers stop for wets, a few at a time. **Night:** floodlights along the road, headlight beams, brake lights. Both are set in the setup (TIME OF DAY, WEATHER), follow each circuit in AUTO (Singapore, Las Vegas, Qatar, Abu Dhabi, Bahrain and Jeddah race under the lights), and night can be switched in the pause menu. `?night` and `?rain` in the address force them, and `?shower` gives a dry race a shower soon after the start.
- **Damage, setup:** knocks slow the car but never break it; wings and suspension trade top speed for grip, and the kerbs for the road.
- **Circuits:** the real layouts, redrawn for an arcade car (see below), with grandstands on the start straight and the corners, a pit lane (a fast lane, a working lane with a box for every team, and a bay and a garage door for every driver) on whichever stretch of the start straight has the room for it, and, at Suzuka, the bridge.
- **Controls:** keyboard, any standard game pad (with rumble), and touch (a steering bar and buttons: the car accelerates by itself).

| | Keyboard | Game pad | Touch |
|---|---|---|---|
| Accelerate | W / ↑ | RT | automatic |
| Brake, reverse | S / ↓ | LT | BRAKE |
| Steer | A D / ← → | left stick or D-pad | the bar |
| Boost (battery) | Space / Shift | RB or LB | BOOST |
| Pit stop, or out of the garage | B | Y | PIT |
| Pit tyres | T | X | TYRES |
| End a qualifying session (in the garage, twice) | Enter | A | END SESSION |
| Reset the car | R | BACK | RESET |
| Pause | P or Esc | START | ❚❚ |
| Sound, frame rate | M, F | | |

Add `?mute` to the address to keep a page silent without touching the saved settings, and `?fps` for a frame-rate readout.

## The circuits

The layouts come from the open data of [bacinger/f1-circuits](https://github.com/bacinger/f1-circuits) (MIT licence, pinned revision, licence in [`public/circuit-license.txt`](./public/circuit-license.txt)). A real circuit is far too tight for a road as wide as an arcade one, so `scripts/arcade-circuits.mjs` relaxes each of them offline: the centreline is a springy rod that is pulled back to where the survey had it, may not bend tighter than the road needs and may not come near another part of the circuit. The result, in `src/game/arcade.json`, looks like the real circuit and can be driven. At run time the layouts are made `PACE` (2) times as big (`src/game/data.ts`: the cars are `PACE` times as fast, and every speed, acceleration and distance along the road is made from it, so that a lap takes the time it always did) and the road is drawn in car widths (`ROAD_CARS`). The pit lane, the grandstands and the scenery are placed at run time: the pit lane goes where the start straight has the room for it and its boxes are not squeezed together by a bend (a lane on the inside of a corner is shorter than the road, and the road is wide), on the better side of it, and the garages behind it are as deep as the room allows. Each circuit card in the menus links to the circuit's Grand Prix page on formula1.com and to its page in the [circuit guide](https://f1-circuits.com), for the photographs and the history.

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
npm test          # the circuits, the races, qualifying, the rules of a race, the pit stops, the season, the career, the records and the controls
npm run build     # type-check and build into dist/ (it also runs from dist/index.html on disk)
npm run preview
```

TypeScript, Vite and Canvas 2D, with no runtime dependencies. The simulation runs at a fixed 120 steps a second and the picture is interpolated from it; the circuit is painted once into tiles and the cars are pre-drawn sprites, so a frame costs a few milliseconds of script. `?fps` shows how long the game itself took (`cpu` update + render) next to the frame rate. The [Pages workflow](./.github/workflows/pages.yml) tests and builds before it publishes from `main`.

```
src/game     the rules: circuits, cars, races, qualifying, hazards, AI, pit stops, the season, the career and the records (no browser needed)
src/render   the picture: the circuit, the cars, weather, night, the HUD
src/core     input, game pads, touch, audio, storage
src/ui       the screens
```
