# Build from SQLite

[中文](SQL.md) · [Schema](schema.sql) · [Timetable format](FORMAT.en.md)

Run these commands from the project root with Python 3.11 or newer. Only the standard library is required.

```sh
python3 schedule_db.py demo.sqlite
python3 build.py --db demo.sqlite -o dist/index.html
```

Open `dist/index.html` in a browser. The first command creates a fictional timetable centered on the current week. Add `--date 2030-01-01` for a reproducible example. The generator refuses to overwrite an existing file. To start from a trusted JSON export, use a new filename.

```sh
python3 schedule_db.py my-season.sqlite --data my-schedule.json
python3 build.py --db my-season.sqlite -o dist/my-season.html
```

The builder reads one snapshot using SQLite's `mode=ro` and `query_only`. The browser never connects to the database. Rebuild after any change. The HTML contains the entire imported payload, including JSON extensions. Include only data you may distribute and keep private databases and generated pages out of version control.

## Map an existing source

Each file holds one season using version 1 of [schema.sql](schema.sql). For PostgreSQL, MySQL or a different SQLite schema, export the [expected JSON format](FORMAT.en.md) first or run the supplied DDL in a **new** SQLite database and populate its tables as follows. Server drivers are outside the scope of this adapter.

| Tables | Mapping |
| --- | --- |
| `season` | One row with `id=1`. Supply carrier, tail prefix, epoch and reference Monday. Use YYYY-MM-DD dates |
| `airports`, `country_names` | Three-letter codes, local and English labels and names, longitude and latitude. Supply `icao` for domestic stations only. Set `base_order` and `high_order` to zero-based positions in their respective lists or NULL for nonmembers. Country translations use the source label as key |
| `routes`, `operations` | One row in each table per round trip, sharing a `route_id`. Use a pair such as `DM101/102`. Ground time, minimum turnaround and margin are in minutes |
| `flights`, `legs` | Two flight numbers per round trip. Set `inbound` to 0 for outbound and 1 for return. Store total duration as four-character HHMM text. Order contiguous flight legs by `seq` |
| `variants`, `leg_times` | Supply one set of local and Beijing departure and arrival times per variant and leg. Both clocks refer to the first airport's local departure date. Use `01:00+1` for the next day or `23:55-1` for the previous day |
| `service_days` | One variant per flight and local departure day. Store `local_day` as integer days relative to `epoch` |
| `airframes`, `assignments` | Register each tail and aircraft type. Sequence its round trips chronologically. The assignment day is `base_day = local_day + base_offset`. Minimum turnaround and gap before the next assignment are in minutes. The final gap may be NULL |

Route IDs are sorted into zero-based route positions and assignments are remapped accordingly. If using nested trips, indices in `calendar_json.bridges` must already refer to those positions. Extension JSON columns preserve optional fields such as station moves, land outlines, connection details and standard-week rotations. Keep the core timetable in the relational tables.

Check an overnight return in SQLite. In the demo, DM306 leaves one local day after its assignment day.

```sql
SELECT d.flight, d.local_day, d.local_day + v.base_offset AS base_day,
       t.dep_local, t.dep_beijing
FROM service_days AS d
JOIN variants AS v USING (flight, variant)
JOIN leg_times AS t USING (flight, variant)
WHERE d.flight = 'DM306' AND t.seq = 0
ORDER BY d.local_day;
```

Python callers can use `schedule_db.create_database(path, data)` and `schedule_db.load_data(path)`. The loader checks the schema version, foreign keys, contiguous paths, clock counts, assignment dates and common format constraints. Data providers remain responsible for validating feasibility, time zones and crew qualifications.
