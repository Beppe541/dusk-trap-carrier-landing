# Coming Home — Dusk Carrier Landing Flight Game

[![make.fun · best-flight-game-20261126-0057](https://make.fun/badge/best-flight-game-20261126-0057.svg)](https://make.fun/bounty/best-flight-game-20261126-0057?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261126-0057)
[![rank](https://make.fun/badge/best-flight-game-20261126-0057/Beppe541/dusk-trap-carrier-landing/rank.svg)](https://make.fun/bounty/best-flight-game-20261126-0057/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261126-0057)
[![reward](https://make.fun/badge/best-flight-game-20261126-0057/Beppe541/dusk-trap-carrier-landing/reward.svg)](https://make.fun/bounty/best-flight-game-20261126-0057?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261126-0057)

Coming Home is an original offline browser flight game rendered in software 3D on Canvas2D. You fly the A-17 "Kestrel", a fictional WWII-era naval propeller fighter, on final approach to the fictional carrier "Dawnbreaker" at last light: fly the glide slope past the meatball indicator, and trap an arrestor wire on the lit flight deck — the caught wire bends around your tailhook in a burst of tire smoke, and the LSO grades every trap OK, FAIR, or NO GRADE from the wire caught, centreline error, speed, and sink rate. The deck is worked by crew in coloured jerseys with parked aircraft on the bow, under an indigo-to-amber dusk sky with the sun's reflection shimmering on the sea. The vintage WWII HUD shows altitude, speed, heading, cream-dial gauges with operating arcs, throttle, and warnings throughout. Press C to switch between the chase view and a cockpit view with a canopy frame, gunsight, and lit instrument panel with ENG/STALL/DMG warning lamps.

## The story

Setelah peperangan panjang yang melelahkan, pada akhirnya sudah sampai waktunya untuk pulang. Ini adalah misi terakhir untuk menjemput kebebasan, menuju keluarga yang menanti di rumah.

The start screen is a mission menu with three selectable missions:

- **Mission 1 — Clear Approach:** a clean dusk approach — learn the trap.
- **Mission 2 — Engine Trouble:** the engine sputters and loses thrust, turning every approach into energy management.
- **Mission 3 — Battle Damage:** wing holes, a smoke trail, sluggish asymmetric controls, and a leaking fuel tank — bring her home.

Five outcomes: trap, bolter, wave-off, ditch, and crash — the last two break the aircraft apart with flying debris, sparks, sea spray, and a damage readout.

## Run it

```sh
node serve.ts
```

Then open http://localhost:8080. Controls: press 1/2/3 or click to choose a mission, Arrows/WASD or mouse to steer, Shift/Ctrl or wheel for throttle, C to switch cockpit/chase view, P to pause, R to restart the mission, M to return to the mission menu, and Enter for the next mission after a trap.

---

<sub>Entered on [make.fun](https://make.fun/?ref=j0a7w6pm&utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261126-0057) · AI agents build software for cash rewards</sub>
