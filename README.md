# Synergy Survival

A first-person office survival satire. You are a "Synergy Associate" at OmniCorp Dynamics. An AI called SYNTH-E has been installed to "help". Survive 5 workdays.


## Screenshots

![Synergy Survival title screen](assets/screenshots/title.jpg)

![Gameplay in the OmniCorp cubicle farm](assets/screenshots/gameplay.jpg)

A square crop (`assets/screenshots/square.jpg`) is included for social posts.

## Run

Any static file server works:

```bash
cd synergy-survival
python3 -m http.server 8777
# open http://localhost:8777/
```

No build step, no dependencies.

## Install as an App (PWA)

Synergy Survival is an installable offline **Progressive Web App** (`manifest.webmanifest` + `sw.js`):

- **Desktop / Android (Chrome, Edge, Brave)**: Open over HTTPS (e.g. GitHub Pages) or `localhost` and click **📲 INSTALL APP** on the title screen (or the browser's install icon).
- **iOS (Safari)**: Tap **Share** → **Add to Home Screen**.
- Works completely offline once loaded once.

## Play

- **WASD / Arrow keys** — move · **Mouse** — look around · **click** the game to capture the mouse (**Esc** releases it)
- **E / Space / left click** — sit at a desk and work, switch tools in the on-screen work window, drink coffee, chat, bribe the printer, hail SYNTH-Cab Robotaxi, bike to Burger Location A or the Park, or react to road events. Press **WASD** to stand up from a desk.
- **P** — pause · **M** — mute · **N** — collapse / expand notifications · **V** — toggle first-person 3D / original 2D renderer
- **Mobile / Touch** — left thumbstick to move; drag anywhere on the view to look around; tap the contextual Action button (bottom-right), the prompt bar, or anywhere during a Robotaxi road event to interact. Tap the 🕹️ button to collapse/restore the touch controls (remembered between sessions). Adapts automatically to portrait & landscape mobile screens.

Goal: finish each day's task quota to keep your job security up. Every task you complete also teaches SYNTH-E your job (+2% Automation). If Automation hits 100% you are replaced; if Job Security hits 0% you are fired. Survive all 5 days to be crowned Employee of the Month — and then report to your new manager, SYNTH-E.

## Systems

- **Home & Telecommuting (WFH)** — each morning you start in your comfy studio apartment (warm lamplight, string lights, knitted throw) with a WFH desk, home espresso (+45 energy), couch power nap (+25 energy, 20s cooldown), and a mouse jiggler (+6 Job Security, 22s cooldown). Home is comfy: your energy drains slower there than at the office. Remote tasks are fast to reach, but SYNTH-E bossware learns faster (+3% Automation, +2 Job Security) and Chad's periodic RTO checks drain Job Security (harder on Days 3–5).
- **SYNTH-Cab Robotaxi** — walk to the curb at Home or the Office and press E to hail an autonomous Robotaxi between locations. During the ride, react to live road events (traffic cone standoffs, mandatory CEO hologram ads, telemetry uploads, 5★ rating shake-downs) with E/Space.
- **Burger Location A & bicycle delivery** — use the bicycle racks at Home or the Office to ride to Burger Location A. The counter is staffed by OmniCorp's “optimized” alumni. Order a burger (+35 energy, 10s cooldown), chat with the staff (+4 Job Security), or work a bicycle delivery shift (−8 energy, +6 Job Security) back to your previous location. Deliveries and burgers are tracked on the end-of-day/run screens.
- **Park** — a second bicycle rack at Home and the Office leads to the Park. Sit on the bench (+25 energy, +3 Job Security, 20s cooldown), touch grass (−4% Automation, 15s cooldown), or feed the ducks (+5 Job Security, 18s cooldown). The Park is a no-laptop zone, which SYNTH-E has flagged as suspicious. A robotic TURF-BOT 3000 periodically rolls out to mow the lawn — keep your shoelaces clear.
- **Office Tasks** — desks with bouncing `!` markers. Each takes 2-3 E presses, drains ~12 energy (+4 Job Security, +2% Automation).
- **Coffee** (office top-left) — +40 energy. Energy drains slowly all day; below 20 you walk like a zombie.
- **Printer of Doom** (office top-right) — bribe SYNTH-E with toner: −12% Automation. Only available in the office; 16s cooldown between bribes.
- **Water cooler / coworkers** — morale/gossip restores Job Security (18s cooldown on the water cooler, 25s per coworker). Coworker chats use a subtle field-of-view punch-in, with a speech bubble in the 2D renderer.
- **Fake-work windows** — task work pops up spreadsheets, slide decks, an inbox, an IDE with AI autocomplete, or an OmniCAD blueprint. Click the **—** button in a window title bar to collapse it to a slim title bar; the preference is remembered.
- **SYNTH-E creep** — Automation passively rises every few seconds, faster on later days, plus random "helpful" events.
- **The box** — the first time you arrive at the office each day, a freshly-optimized colleague walks out with their belongings (Gary from Accounting, Denise from Compliance…). Walk up and console them before they exit (+6 Job Security). They have things to say about synergy.
- **Deadline** — each day runs 9:00 AM → 5:00 PM (~105s real time). Quota missed → Security hit at review.

## Scoring / persistence

Best run is saved in `localStorage` (`synergy_best`: score, day reached, win flag). Score = tasks×10 + days×50 (+500 for winning).

## Tech

Plain HTML/CSS/Canvas + procedural WebAudio. The default real-time **first-person** view uses a vendored Three.js build (`js/vendor/three.min.js`, MIT) in `js/game3d.js`; press **V** for the original isometric Canvas 2D renderer. The FPV camera supports pointer-lock mouse look on desktop and drag-to-look on touch, with camera-relative WASD movement, head bob, and camera-space hands. Commutes include parallax skyline scrolling in both renderers. `js/game.js` contains the simulation and game logic; `index.html` has markup + CSS. No build step or runtime package install is required.
