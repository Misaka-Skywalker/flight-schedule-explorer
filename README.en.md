# Flight Schedule Explorer

[简体中文](README.md) · **English**

Explore a timetable, trace each aircraft’s flights on a route map, pick a flight at random or spend a day flying a simulated crew schedule. Python packages both the English and Chinese interfaces into one offline HTML file.

## Run the demo

Use Python 3.11 or later. The build uses the standard library and requires no web server or timetable download.

```sh
python3 build.py
```

Open `dist/index.html` in a browser. Chinese is the default. Select **English** in the header to switch languages, or **中文** to switch back. For a direct link, use `index.html?lang=en` or `index.html?lang=zh`.

The demo generates 54 flight numbers for 11 aircraft serving six fictional airports. The schedule covers the current week in Beijing and two weeks on either side. Rebuild the demo or select a sample date if your current date falls outside that window.

| Try this | Steps |
| --- | --- |
| Trace an aircraft | Look up `DM101`, open the flight details and follow the next flight, `DM102`. Use the back button to return. |
| Check a stopover | Look up `DM301` and switch between local and Beijing time. |
| Explore the map | Open the route map, search for `QAA` and select a route to see its flights. |
| Pick a flight | By default, the draw covers departures one to two hours from now, using Beijing time. Filter by duration, aircraft type, origin or destination. |
| Fly a full day | Choose Cloud Bay (QAA), aircraft type 32N, six legs and a same-day return. Fly DM101 through DM106, check off each leg and export the itinerary. |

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
```

## License

[MIT](LICENSE)
