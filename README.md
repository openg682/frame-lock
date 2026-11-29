# FRAME LOCK

A 2-player rage platformer for the hackathon theme **"Out of Sync"**. One player runs; the other is the devil, placing traps while watching the runner **half a second late**.

Built with Phaser 3 + Vite + TypeScript. All art is drawn from shapes and all sound is synthesised with WebAudio, so there are no asset files.

## Play

**▶ Play: [frame-lock.onrender.com](https://frame-lock.onrender.com)**

Open it on two devices (phones, tablets or computers, any network), add the same room name to both, e.g. `https://frame-lock.onrender.com/?room=yourname`, and choose **PLAY ONLINE**. The first device in is the host and picks real-time or turn-based. It's on a free server that sleeps when idle: if the page takes a minute the first time, it's waking up.

## Run it yourself

```bash
npm install
npm run server          # online relay on :8787
npm run dev -- --host   # the game at https://localhost:5173 (and on your LAN)
npm run build           # typecheck + production build
npm start               # production: serves dist/ and the relay on one port ($PORT)
```

### Deploy on Render (free)

The repo includes a [`render.yaml`](render.yaml): one free web service builds the game and runs `npm start`, which serves the page and the online relay from the same address (real HTTPS, so phone tilt works with no certificate warnings). Create a Web Service from this repo (or a Blueprint), or set it up by hand:

- **Build command:** `npm ci --include=dev && npm run build`
- **Start command:** `npm start`
- **Health check path:** `/healthz`

Free services sleep after ~15 minutes without visitors and take about a minute to wake: open the link a few minutes before playing.

**Stopping:** press **ESC** in a game for the menu (resume, quit to title, or stop). **Q** on the title screen or in that menu stops the game and closes both servers (the dev server and the online relay). It only works in the browser on the computer running the servers, so other devices on the Wi-Fi can't shut them down.

## Modes

FRAME LOCK is played **online, on two devices** (phones, tablets or computers on the same Wi-Fi). It's online only on purpose: sharing one screen would let the devil simply look at the runner instead of their half-second-late feed. From the title menu:

- **Play online**: the host picks **real-time** or **turn-based** in the lobby.
- **How to play**: every control, trap and scoring rule on one page.

Each level opens with a short intro card (level name, who runs, who's the devil). **ESC** (or the **II** button on a touchscreen) opens the in-game menu.

(For development, `?local` in the URL brings back the old local split-screen entries in dev builds; the automated tests use it.)

## Phones and tablets

**Install it as an app** for the best phone experience: it opens fullscreen with no address bar (and stays in landscape on Android). On the title screen choose **INSTALL AS AN APP**: Android and desktop Chrome show an install dialog; on iPhone/iPad it shows the steps (Share → Add to Home Screen). In the app, change the room in the lobby (**CHANGE** next to ROOM) since there's no address bar for `?room=`.

Hold the device **sideways** (portrait shows a "turn your phone" screen). The first tap goes fullscreen where the browser allows it.

- **Runner (real-time): tilt left/right to run; tilt up or tap anywhere to jump** (hold for a higher jump). Tilt is analog: a small tilt walks, a bigger tilt runs. Prefer buttons? Switch **CONTROLS: TILT / BUTTONS** in the lobby or the pause menu (**II**), where you can also set **TILT SENSITIVITY** (low / medium / high). Both are remembered.
- **Runner (turn-based):** tap the step buttons (← → ↑ ↖ ↗ wait), UNDO and GO.
- **Devil:** tap a tile to preview the trap, tap it again to place it; tap a card to switch traps.

**Tilt setup** (in the lobby, on touchscreens): tap ENABLE TILT (iPhones ask for motion permission), hold the phone how you'll play and tap CENTER, then tilt right once and up once. That teaches the game which way is right and up on that device (iOS and Android report it with opposite signs) and is remembered. Tilt also re-centres on your grip during every level's intro card.

How it works: the game reads the gravity vector (not the compass), turns it into the screen's own left-right axis using the screen's rotation, so it works held upright like a steering wheel or flat. Tuning in [`src/config.ts`](src/config.ts): `TILT_LEVELS` (per sensitivity: degrees ignored around level, and degrees for full speed: 14° / 9° / 6°), `TILT_JUMP_DEG` (tilt up past 12° to jump), `TILT_CURVE`, `TILT_SMOOTHING`.

If tilt isn't available (motion refused, or the page was opened over plain `http://`), the runner gets on-screen ◀ ▶ buttons instead.

## How it plays

**Runner (keyboard):** A / D or ← / → to run, W / Space / ↑ to jump (hold for higher). Reach the door before the clock runs out.

**Devil (mouse):** click tiles on the devil view to place traps; right-click, the wheel or 1–5 picks the trap. Traps cost energy (it refills) and there's a 1.2 s reload between placements. Traps take a moment to arm; while arming, they're visible only to the devil.

**Traps replay.** Every trap the devil places comes back on the runner's next 2 runs, at the same moment into the run, with the same arming warning. Each run starts clean, then the replays play out. Replays still obey the fairness rules below.

| Trap | Placement | Effect |
| --- | --- | --- |
| Spike | empty tile on a floor | pops up and kills on contact |
| Crumble | floor tile | tile vanishes for a while |
| Fall block | empty tile with room below | drops, crushes, then sits as a temporary block |
| Spring | empty tile on a floor | knocks the runner sideways and takes control away briefly (click the left/right half of the tile to pick the direction) |
| 2-Block | two empty tiles side by side, room below | drops two fall blocks at once; costs the whole energy bar (6), so the devil has to wait for a full refill |

### Out of sync

- **The devil sees the past.** The devil view draws the runner `DEVIL_DELAY_MS` (0.5 s) late, as a pink ghost.
- **The runner sees what the devil sees.** A faint pink echo trails the runner: that's exactly where the devil thinks they are. Use it to fake the devil out.
- **Desync zones** (purple, shimmering): inside them the runner's inputs take effect 150 ms late. A press made inside a zone always fires, late, even after you leave it.
- **Rhythm platforms** blink solid / ghost on a fixed beat (they flicker just before dropping out), sometimes staggered so you have to step in time.

### Level tricks

Every level has its own surprises, in the spirit of classic troll platformers: floors that drop or slide away, steps that crumble under you, platforms that sink, lift or carry you, ceiling crushers that slam down, walls that appear, spikes that spring out of nowhere (or slide, or blink with the platform they sit on), and doors that hop, run back past you, drop to the floor below, or fly back to the start. They look like normal tiles, so **neither player is warned**, but they fire at the same spot every time and reset when the runner dies, so the runner can learn them. They're defined per level in `src/levels.ts` (map letters `a–z` are trick pieces, digits `1–9` are hidden spikes).

| # | Level | What it throws at you |
| --- | --- | --- |
| 1 | FIRST FRAME | false floor before a pit, desync zone, pop-up spikes, door hops up |
| 2 | DOUBLE TAKE | rhythm platform, sinking platform, spike on the landing |
| 3 | CROSSFADE | falling block, desync crossing, door drops to the ground floor, then runs left past you behind a pop-up spike |
| 4 | OUT OF SYNC | staggered rhythm steps under desync, appearing wall, lift, landing spike |
| 5 | LOOSE FLOOR | floor drops away and the hole slides right, ceiling crusher, pop-up spikes, door runs back past the spikes |
| 6 | STAIRWAY | crumbling climb with a spike that pops up on the third step, a platform that lifts away and returns, desync |
| 7 | COPYCAT | rhythm steps (a spike blinks with the third), long lift ride through desync, landing spike, door flies back to the third rhythm step, so ride the lift back |
| 8 | LAST CUT | falling floor, crusher, appearing wall, rhythm + desync, lift, landing spike; jump for the door and it flies back over you while the spike slides forward |
| 9 | AFTERIMAGE | a spike that slides toward you, a sinking stepping stone, two crushers in sequence, a lift that won't wait, a gap that opens under desync |
| 10 | FINAL FRAME | the hole comes to meet you, crusher then spike, staggered rhythm steps under desync, the door drops to the floor then flies back up, a lift you can ride again |

### Turn-based mode

The world freezes while the runner plans the next **5 steps**:

| Key | Step |
| --- | --- |
| A / ← | step left |
| D / → | step right |
| W / ↑ / Space | jump up |
| Q | jump left |
| E | jump right |
| S / ↓ | wait |
| Backspace | undo the last step |
| Enter | play the turn now |

A dotted line previews roughly where the plan goes (it doesn't know about traps or tricks). Rhythm platforms show a row of 5 dots, one per step: green if the platform will be solid during that step, red if not. Once all 5 steps are in, the turn plays after a short beat, or when the 15 s planning time runs out (unplanned steps become waits). Each step lasts 0.3 s, so a turn plays out in 1.5 s, then the world freezes again.

While the runner plans, the devil places traps; they arm while the turn plays, so the devil has to guess where the steps will land. In this mode the devil has no reload between traps, and gets +2 energy per turn instead of refilling over time. The level clock only runs while a turn is playing.

### The devil can't make a level impossible

- at most `MAX_ACTIVE_TRAPS` (3) traps arming or active at once
- no traps within 3 tiles of the spawn or 2 tiles of the door
- no traps on the level's own trick pieces or hidden-spike tiles
- after a trap ends, its tile is locked for `CELL_RETRAP_MS` (2.5 s), so a choke point always reopens
- every trap is temporary

## Online (2 devices)

```bash
npm run server            # relay on :8787   (npm run server:lag adds 150 ms each way)
npm run dev -- --host     # serve the game on your LAN (https)
```

Both players open `https://<host-ip>:5173/?room=<name>` and choose **PLAY ONLINE**. The dev server uses a self-signed certificate (phones only allow tilt on https pages), so each device shows a "not private" warning once: choose *Advanced → proceed*. The relay is reached through the dev server at `/relay`, so it works over https too. The first to join is PLAYER 1 (the host, whose browser runs the simulation); the second mirrors the host's state and streams their inputs. Add `&server=ws://<ip>:8787` if the relay runs elsewhere.

Online, each device gets the full screen for its own role. The runner sees only their own view (traps appear only once active). The devil sees the whole level, every trap, and the runner 0.5 s late, plus real network latency on top (shown as `+Nms net`).

## Music

Original synth themes, composed in code ([`src/systems/Music.ts`](src/systems/Music.ts)): no audio files, no licences. A small step-sequencer schedules WebAudio drums, bass, arpeggios and pads a beat ahead. Themes: **SIGNAL** (menus), **RUN** (runner), **WATCHER** (devil), **DEBRIEF** (between levels). Each level shifts the key and nudges the tempo. **M** (or the menu) turns music on/off, and it's remembered.

The music is out of sync too:

- **Polymeter:** arpeggios loop over 5, 7 or 11 steps against a 16-step beat, so they drift and only realign every few bars.
- **The devil hears the runner late:** the devil's theme carries the runner's drums through a 0.5 s delay, half a beat-and-a-bit behind their own.
- **Desync zones:** the runner's drums slide 0.15 s behind the melody (the same lag as the controls) and the melody wobbles out of tune.
- **Frame dropped:** a spring knock stutters and muffles the mix.
- **Deaths tape-stop the music**: on the devil's side when the devil sees it, half a second late.
- **Turn-based:** the beat drops out while planning and lands back on step 1 when the turn plays; at 100 BPM each planned step is exactly one eighth note.
- **Last 10 seconds:** the tempo picks up.

## Match and scoring

10 levels of 40 × 18 tiles. Players **swap roles after every level**. In local split-screen, each half scrolls to follow its player.

| Event | Points |
| --- | --- |
| Runner clears the level | 500 + 10 per second left |
| Runner killed by a devil trap ("sniped") | 150 to the devil |
| Runner killed by the level itself | 50 to the devil |
| Time runs out | 300 to the devil |

A death counts as the devil's if a devil trap does it, or if it comes within 1.5 s of a devil spring knock or of a devil crumble taking out the floor under the runner. Devil kills show a crosshair and **SNIPED** on both views.

## Debug overlay

Press **F1** (or **`**) for the overlay: devil delay, level clock, phase / desync state, buffer size, live traps, tricks fired, runner and ghost positions, and a line linking the runner to their delayed ghost. While it's open, **[** and **]** change the delay live.

## Tuning

Every number is in [`src/config.ts`](src/config.ts): movement feel (speed, acceleration, jump height, coyote time, jump buffer), devil delay, desync lag, trap costs and timings, the fairness limits, scoring.

## Code layout

```
src/
  config.ts             all tuning values
  levels.ts             handmade levels: tile map, tricks, desync zones, rhythm platforms
  scenes/               Boot (textures), Title (mode menu), HowTo, Online (lobby),
                        Game (simulation), Hud (panels, overlays, intro card),
                        Score (between levels / winner), Menu (ESC) + Stopped
  ui/theme.ts           shared look: fonts, panels, keycaps, pills, menus
  entities/Runner.ts    real-time platformer controller
  systems/RunnerInput.ts  keyboard + per-input delay timeline (desync zones)
  systems/TurnPlan.ts   turn-based mode: the 5-step plan and the path preview
  systems/Tricks.ts     the levels' own surprises (props, hidden spikes, door, rhythm)
  systems/Traps.ts      devil traps and the fairness rules
  systems/Devil.ts      devil input, energy, delayed ghost
  systems/DelayBuffer.ts  position history for the delayed views
  systems/Level.ts      tilemap, hazards, door, desync zones
  systems/Match.ts      players, role rotation, scoring
  systems/Sfx.ts        WebAudio sound effects
  systems/Keys.ts       DOM keyboard bus
  net/Net.ts, Snapshot.ts  online client and host → guest snapshots
  ui/                   icons, debug overlay
server/server.mjs       tiny room relay (ws), optional --lag
```
