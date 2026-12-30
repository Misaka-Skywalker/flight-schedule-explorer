# Flight Schedule Explorer

[简体中文](README.md) · **English**

Explore a timetable, trace each aircraft’s flights on a route map, pick a flight at random or spend a day flying a simulated crew schedule. Package both languages into one offline HTML file or [connect to SQLite, MySQL or PostgreSQL](SQL.en.md) to follow schedule changes.

## Run the demo

Use Python 3.11 or later. The build uses the standard library and requires no web server or timetable download.

```sh
python3 build.py
```

Open `dist/index.html` in a browser. Chinese is the default. Select **English** in the header to switch languages, or **中文** to switch back. For a direct link, use `index.html?lang=en` or `index.html?lang=zh`.

The demo generates 60 flight numbers for 14 aircraft serving six fictional airports. The schedule covers the current week in Beijing and two weeks on either side. Rebuild the demo or select a sample date if your current date falls outside that window.

| Try this | Steps |
| --- | --- |
| Trace an aircraft | Look up `DM101`, open the flight details and follow the next flight, `DM102`. Use the back button to return. |
| Split dispatch | Look up `DM401` on any date: its paired return `DM402` is flown by another aircraft, while this aircraft's next flight is `DM404`. |
| Check a stopover | Look up `DM301` and switch between local and Beijing time. |
| Explore the map | Open the route map, search for `QAA` and select a route to see its flights. |
| Pick a flight | By default, the draw covers departures one to two hours from now, using Beijing time. Filter by duration, aircraft type, origin or destination. |
| Fly a full day | Choose Cloud Bay (QAA), aircraft type 32N, six legs and a same-day return. Fly DM101 through DM106, check off each leg and export the itinerary. |

Open `index.html?lang=en#fleet` to plan fleet size by aircraft code. Type target counts or paste one Excel column into the first cell. Enter and the up/down arrows move between rows. Escape restores a cell. The difference is the target minus the number of aircraft in the timetable. Filter by type to copy just the visible rows.

Live mode writes targets to a separate SQLite database. The default is `<timetable filename>.fleet.sqlite` beside the SQLite source or `fleet.sqlite` in the working directory for server sources. Use `--plan-db` to choose a distinct writable file per source. The fleet view checks for changes at the `--refresh` interval and warns about conflicts. Timetable connections stay read-only.

In offline HTML, **Save plan** stores all targets in this browser’s localStorage, scoped by page path, carrier and tail prefix. Local file storage support varies by browser. Plans leave the schedule and database unchanged and stay on this device when you share the HTML. Copy the table before clearing site data.

Open `index.html?lang=en#map`, `index.html?lang=en#random` or `index.html?lang=en#crew` to go straight to a view. Export search results as CSV or save a flight or a crew plan as an ICS calendar file. When the browser permits it, the current tab keeps plan settings and progress in `sessionStorage`.

## Use your own timetable

To reproduce a demo around a specific date, run the following command.

```sh
python3 build.py --date 2030-01-01 -o dist/fixed.html
```

Use the [data format guide](FORMAT.en.md) and [demo generator](demo.py) to prepare your data. The commands below write an example JSON file and build an offline page from it.

```sh
python3 -c 'import json, demo; print(json.dumps(demo.make_data(), ensure_ascii=False))' > my-schedule.json
python3 build.py --data my-schedule.json -o dist/custom.html
```

To try the [SQLite workflow](SQL.en.md), create a demo database and build from it.

```sh
python3 schedule_db.py demo.sqlite
python3 build.py --db demo.sqlite
```

Use trusted data that you have permission to share. The builder checks some formats and references and embeds the entire timetable in the HTML. Review routes, aircraft registrations and other fields before sharing the file. The Git ignore rules exclude imports and generated pages by default.

## Connect to a live database

For timetables that change often, run the local server to pick up changes without rebuilding the HTML file. Try it with the SQLite demo above.

```sh
python3 live.py --db demo.sqlite
```

For MySQL or PostgreSQL, follow the [database guide](SQL.en.md) to install the driver, prepare the timetable and set `SCHEDULE_DATABASE_URL` to the connection URL for a read-only account. Then start the server.

```sh
python3 live.py --server
```

Open the [local explorer](http://127.0.0.1:8765/?lang=en). Refresh to see the latest committed data. The visible tab checks for changes every 60 seconds by default. An idle search page updates automatically. When you’re viewing flight details, picking a flight or flying a crew schedule, you choose when to apply an update.

## Simulation limits

**For flight simulation only.** Do not rely on these plans for real operations, dispatch or compliance decisions.

The planner uses Beijing time and assumes two rested pilots with no prior accumulated hours. You can enter previous duty, flight and rest records. It selects consecutive legs on one aircraft, schedules report time 60 minutes before the first departure and release 30 minutes after the last arrival, and allows up to 180 minutes per turnaround. Turnarounds count toward the flight duty period.

See the planner’s rules section for the limits and their scope. The tool cannot verify crew qualifications, airport requirements, historical records, actual delays or airline procedures. Data providers must identify airports to exclude.

## Development and testing

- Static HTML uses `{{中文|English}}`. JavaScript uses `tr(zh, en)`. See [language.js](ui/language.js) for language selection and switching.
- [ui/ui.html](ui/ui.html) contains search, the daily index, flight connections and CSV export. Route map files live in `ui/atlas.*`.
- [sim_flights.js](ui/sim_flights.js) handles flight selection and [sim_crew.js](ui/sim_crew.js) generates duty plans. The simulator interface lives in `ui/sim.js`, `ui/sim.html` and `ui/sim.css`.
- Rebuild after editing templates. The build tests use Python. The browser-independent JavaScript tests require Node.js 20 or later.

```sh
python3 -m unittest discover -s tests
python3 build.py
node tests/check.cjs
```

The optional Playwright tests open the demo offline in Chromium. They cover desktop and mobile layouts, aircraft rotations, map navigation, random selection, crew plans, progress recovery and calendar export.

```sh
npm install --no-save --package-lock=false playwright
npx playwright install chromium
node tests/browser.cjs
node tests/language.cjs
node tests/live.cjs
```

## License

[MIT](LICENSE)
