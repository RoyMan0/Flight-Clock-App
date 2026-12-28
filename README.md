# ✈ Flight Clock for Mac and Windows

The [Flight Clock](https://github.com/RoyMan0/flight-clock-and-more) on your computer: no Raspberry Pi or LED panel needed. It shows the planes flying over your house, the time and weather, and any of 17 modules (sports, stocks, your calendar, ski reports, Now Playing, and more) in a window, in the menu bar or tray, or on your desktop behind everything else.

<img src="docs/app-flipboard.webp" alt="The app on a Mac desktop: the airport flip board in the 80s bedside clock case" width="100%">

![Flight Clock styles: flip board, e-ink, visualizer, and retro cases](docs/app-styles.png)

It can also look like things the LED panel can't:

- **Screens:** the classic **LED panel**, a vintage **airport flip board** (with the clatter, if you like), or a crisp **colour e-ink** page.
- **Cases:** an **80s bedside clock** in faux wood, a **mid-century desk clock**, a **vintage Mac SE** or an **iMac G3** in all its candy colours. Any screen in any case.
- **An [airport heatmap](#airport-heatmap)** that draws every arrival and departure in high resolution.
- **Music visualizers** for Now Playing, in the style of Winamp and the old iTunes visualizer, with ⏮ ⏯ ⏭ buttons on the clock for Spotify and Apple Music.

> **Want the real thing?** Build the LED version on a Raspberry Pi: parts list and one-command install at **[Flight Clock for Raspberry Pi](https://github.com/RoyMan0/flight-clock-and-more)**. Or have me build one for you ($230–250): [rdhobbs@gmail.com](mailto:rdhobbs@gmail.com?subject=Flight%20Clock%20build).

---

## What it can show

There are 17 modules, the same ones as the Raspberry Pi clock. Turn on the ones you want and set their order and time on screen:

| Module | What it shows |
|---|---|
| **Clock & Weather** | Time, date, temperature, and the next 3 days (or Morning / Afternoon / Evening / Night) with animated weather icons. Weather, air quality, airport delay and ISS alerts. |
| **Overhead Flights** | Planes passing overhead: airline logo, route, delays colour-coded, aircraft type, distance and altitude, or a radar view of everything nearby. Interrupts the rotation when one appears, with an optional chime. |
| **Specific Flight Tracker** | A flight you name, from takeoff to landing: progress, time left, speed, altitude, and what it's flying over. Connecting flights too: add each leg of a trip and it follows them one after the other. |
| **Airport Heatmap** | Every arrival and departure at an airport you pick, building up into a glowing map of the routes planes really fly, coloured by altitude, with the planes in the air now as white dots. [More below](#airport-heatmap). |
| **Sports** | Live and upcoming games for your leagues and teams (NFL, NBA, MLB, NHL, college and soccer), with score alerts. |
| **Stock Ticker** | Prices and daily changes for your stocks and ETFs. |
| **Calendar** | Upcoming events from iCloud, Google or any calendar link, one at a time or as a list, with reminders. |
| **Snow Report** | New snow, base, runs and lifts open, and the forecast for ski resorts anywhere. |
| **Now Playing** | The song on Spotify, Apple Music (on a Mac) or anything that scrobbles to Last.fm, as album art, EQ bars or a full-screen visualizer. |
| **Transit** | Train and bus arrivals for your stops (Chicago, Denver, New York and more). |
| **World Clock** | The time in any cities you pick, coloured by day and night. |
| **World Daylight** | A world map with the day/night line, the sun and the moon. |
| **Breaking News** | AP headlines, from the topics you choose: top news, world, politics, technology, science, sports and more. |
| **Event Countdown** | Days, hours and minutes to your big day. |
| **System Stats** | CPU, graphics, memory, disk and network for this computer and your other computers. |
| **AI Usage** | How much of your Claude and ChatGPT Codex plan limits you've used, and when they reset. |
| **Maze** | Watch it build and solve mazes, or play one yourself from the Display page: against the clock, against the solver, or Pac-Man style with ghosts. |

![Some of the modules on the flip board and e-ink screens: a tracked flight, sports, transit, stocks, world daylight, AI usage, radar, maze and system stats](docs/app-modules.png)

### Airport Heatmap

<img src="docs/airport-heatmap.jpg" alt="The Airport Heatmap of Denver, in the app on the left and on the Raspberry Pi's LED panel on the right" width="100%">

Denver's arrivals and departures in the app, next to the same module on the [Raspberry Pi clock](https://github.com/RoyMan0/flight-clock-and-more). Pick any airport in Settings and the app follows every plane around it and draws its path.

- **Colour is height above the airport.** Arrivals come in blue and purple and turn red as they descend; departures leave red and orange and turn green, then blue, as they climb.
- **Brightness is traffic:** the more planes use a path, the brighter it glows.
- **It starts empty** and records while the app is open. The first flights appear after 10–15 minutes, and a busy airport takes shape in an hour or two. Each time it comes on, a time-lapse replays the build-up.
- You choose the area (30 to 100 miles to each side) and how many days to keep. No key needed; it downloads roughly 100–200 MB a day while it's on.

<img src="docs/airport-heatmap-busy.webp" alt="The heatmap with 900 sample flights: dense glowing arrival and departure routes" width="100%">

<sub>With 900 flights on the map (sample data, not real traffic).</sub>

---

## Download

From the **[latest release](https://github.com/RoyMan0/Flight-Clock-App/releases/latest)**:

| Computer | Download | Needs |
|---|---|---|
| Mac with Apple Silicon (M1 or newer) | `FlightClock-<version>-AppleSilicon.dmg` | macOS 13 Ventura or later |
| Mac with an Intel chip | `FlightClock-<version>-Intel.dmg` | macOS 11 Big Sur or later |
| Windows PC | `FlightClock-Setup-<version>.exe` (or the portable `.zip`) | Windows 10 or 11, 64-bit |

Not sure which Mac you have? Apple menu → **About This Mac**: "Chip: Apple M…" is Apple Silicon.

## Install

### Mac

1. Open the DMG and drag **Flight Clock** onto **Applications**.
2. The first time you open it, macOS blocks it, because the app isn't signed with a paid Apple certificate yet. Click **Done**, then go to **System Settings → Privacy & Security**, scroll down, and click **Open Anyway** next to "Flight Clock was blocked". You only do this once.

### Windows

1. Run the Setup file. Windows says **"Windows protected your PC"** because the app isn't signed with a paid certificate: click **More info → Run anyway**. No admin password is needed.
2. If it asks for the **WebView2 Runtime** (most PCs already have it), install it from the link it shows and start Flight Clock again.

No installer wanted? Unzip the portable `.zip` anywhere and run `Flight Clock.exe`.

## Set up

The first time it opens, a setup page asks for:

- **Your location:** click **Use my Mac's/PC's location**, or type your address. It's how the clock finds planes over you and your weather.
- **Which modules to show.**
- **API keys:** optional and free. Planes overhead and the weather work without any. With a free [Tomorrow.io](https://app.tomorrow.io/signup) key the weather comes from there instead of Open-Meteo, and free [AirLabs](https://airlabs.co/signup) / [FlightAware](https://www.flightaware.com/aeroapi/signup/personal) keys fill in more flight routes.

> **Also have a Pi Flight Clock?** If the app and your Pi use the **same API keys**, they share those keys' allowances, but each one only tracks its own usage, so neither sees the total and together they can use up a monthly limit early. Use **different keys** in the app, or **turn off the modules** you don't need here (for example, Overhead Flights if the Pi already shows them).

Click **Save & Start** and the clock appears.

## Using it

- **The ✈ icon** (menu bar on a Mac, system tray on Windows) opens the menu: show or hide the clock, Settings, show a module now, window mode, position (always on top, or on the desktop behind your windows), and style.
- **Right-click the clock** for the same menu. **Double-click** for full screen. Drag a corner to resize; the case keeps its shape.
- **Settings → Mac App / Windows App:** menu-bar or tray-only mode, open at login, and every style. *Browse all styles* shows every module in every screen and case.
- Every module has its own settings with a **Test** button that shows exactly what it will display.
- When a new version is out, the menu shows **Update Available**. Install it over the old one; your settings are kept (`~/Library/Application Support/Flight Clock` on a Mac, `%APPDATA%\Flight Clock` on Windows).

---

## Help, ideas and tips

**Need help?** Please [open an issue](https://github.com/RoyMan0/flight-clock-and-more/issues) on GitHub (the app and the Pi clock share one issue list). That's the best way to reach me, and the answer helps the next person with the same problem. Say whether it's the Mac or Windows app, what you were doing, and what happened.

Ideas are welcome too, as an issue or with **Issues? Ideas? Contact me!** at the bottom of the app's Settings page.

If you enjoy Flight Clock, tips are always appreciated:

| Venmo | PayPal |
|:---:|:---:|
| <img src="docs/qr-venmo.svg" width="160" alt="Venmo QR code"> | <img src="docs/qr-paypal.svg" width="160" alt="PayPal QR code"> |
| [@roy-hobbs](https://venmo.com/u/roy-hobbs) | [paypal.me/royman0](https://paypal.me/royman0) |

---

## Credits

Flight Clock grew out of **[plane-tracker-rgb-pi](https://github.com/c0wsaysmoo/plane-tracker-rgb-pi)** by **c0wsaysmoo**, which builds on **[its-a-plane-python](https://github.com/ColinWaddell/its-a-plane-python)** by **Colin Waddell**, with forks and ideas from **[a10kiloham](https://github.com/a10kiloham/plane-tracker-rgb-pi)**, **[yashmulgaonkar](https://github.com/yashmulgaonkar/plane-tracker-rgb-pi)** and **[ajplotkin](https://github.com/ajplotkin/plane-tracker-rgb-pi-f24only)**. Thank you all. On top of that I've added the module system and all the modules beyond the clock and flights, the setup wizard and config pages, and this app with its screens, cases and visualizers.

Built with [pywebview](https://pywebview.flowrl.com) and [PyInstaller](https://pyinstaller.org). Weather from [Open-Meteo](https://open-meteo.com) or [Tomorrow.io](https://www.tomorrow.io), aircraft positions from [adsb.fi](https://adsb.fi), [adsb.lol](https://adsb.lol), [OpenSky](https://opensky-network.org) and [Flightradar24](https://www.flightradar24.com).

---

## License

[GPL-3.0](LICENSE), the same license as the original its-a-plane-python this project is built on.

<details>
<summary><strong>For developers</strong></summary>

The modules live in the Pi project, included here as the `core-src` submodule; this repo adds the Mac and Windows shells and the packaging. See [CLAUDE.md](CLAUDE.md) for how it fits together.

```bash
git clone --recurse-submodules https://github.com/RoyMan0/Flight-Clock-App
.venv/bin/python desktop/app.py      # run (uv-managed Python 3.12 in .venv)
packaging/build.sh                   # Mac: both DMGs; Windows builds on GitHub Actions
```
</details>
