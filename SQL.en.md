# Connect a timetable database

[中文](SQL.md) · [Timetable format](FORMAT.en.md) · [Home](README.en.md)

Run these commands from the project root with Python 3.11 or later. Use `live.py` to follow schedule changes or `build.py` for a fixed offline copy. Both modes give the browser the entire timetable, including JSON extensions. Include only data you may distribute. Keep private databases, credentials and generated pages out of version control.

## SQLite

SQLite needs only the Python standard library. If you already have a database that follows the [SQLite schema](schema.sql), skip the first command and replace `demo.sqlite` with its path.

```sh
python3 schedule_db.py demo.sqlite
python3 live.py --db demo.sqlite
```

Open the [local explorer](http://127.0.0.1:8765/?lang=en). The first command creates a fictional timetable centered on the current week. Add `--date 2030-01-01` for a reproducible example. The generator refuses to overwrite an existing file. To start from a trusted JSON export, use `python3 schedule_db.py my-season.sqlite --data my-schedule.json`.

For an offline copy, run the following command and open `dist/index.html`. SQLite reads use `mode=ro` and `query_only`. The offline file holds a snapshot. Run the build again when you want to replace that copy.

```sh
python3 build.py --db demo.sqlite -o dist/index.html
```

## MySQL and PostgreSQL

### 1. Install the driver and configure the connection

Run `python3 -m pip install -r requirements-live.txt` to install both drivers or use one of the commands below.

| Database | Install the driver | `SCHEDULE_DATABASE_URL` format |
| --- | --- | --- |
| MySQL 8.0.16 or later | `python3 -m pip install 'PyMySQL[rsa]>=1.2.4,<2'` | `mysql://USER:PASSWORD@HOST:3306/DB` |
| PostgreSQL | `python3 -m pip install 'psycopg[binary]>=3.2,<4'` | `postgresql://USER:PASSWORD@HOST:5432/DB` |

Use your secret manager or process environment to set `SCHEDULE_DATABASE_URL`. Replace the uppercase placeholders with your connection details. Percent-encode special characters in the username and password, such as `%40` for `@`. Omit query parameters and fragments. Keep the actual URL out of command-line arguments, browser URLs, source files and logs.

Remote connections use TLS with certificate and hostname verification. Remote PostgreSQL connections require libpq 16 or later. Connections to `localhost`, `127.0.0.1` and `::1` default to plain TCP. For a private CA, set `SCHEDULE_CA_FILE` to the path of the CA certificate file. Setting this variable also requires TLS for local database connections.

### 2. Prepare the timetable

If your tables or views already match the mapping below, skip to step 3. For a new database, run the [MySQL script](schema.mysql.sql) or [PostgreSQL script](schema.postgresql.sql) once in an empty database using your SQL client. Each script creates 12 timetable tables and a `schedule_schema` table with one row containing `version=1`.

Use a separate account that can read these tables and insert timetable data. Set `SCHEDULE_DATABASE_URL` to that account’s connection URL. Run **one** command according to your source.

| Source | Initial import |
| --- | --- |
| Fictional timetable | `python3 remote_db.py --demo` |
| An Explorer SQLite database | `python3 remote_db.py --db demo.sqlite` |
| [Timetable JSON](FORMAT.en.md) | `python3 remote_db.py --data schedule.json` |

The importer requires empty timetable tables. It never creates tables or updates existing rows. Make subsequent changes in your scheduling system and commit related edits together in one transaction.

### 3. Start the read-only server

**Switch `SCHEDULE_DATABASE_URL` to a read-only account** with access limited to the required tables or views. Start the server, then open the [local explorer](http://127.0.0.1:8765/?lang=en).

```sh
python3 live.py --server
```

The Python server reads a consistent snapshot in a single read-only transaction. Database credentials stay on the server. The browser talks to the local explorer.

## How updates work

Open or refresh the page to load the latest committed timetable. By default, the tab checks for changes every 60 seconds while visible. When the data version (`ETag`) changes, an idle search page updates automatically. If you’re viewing flight details, picking a flight or flying a crew schedule, the page offers to apply the update when you’re ready.

Both modes of `live.py` accept `--port` to change the local port (default 8765) and `--refresh` to set the check interval in whole seconds (minimum 5). For example, `python3 live.py --server --port 8780 --refresh 30` serves the explorer on [port 8780](http://127.0.0.1:8780/?lang=en) and checks every 30 seconds. Press Ctrl+C to stop the server.

## Map an existing source

Each database represents one season. If your system uses different names or columns, create read-only views in a separate database or schema. Match the table names, column names, types and meanings in the relevant script. MySQL and PostgreSQL also require a `schedule_schema` table or view. Skip the initial import when the views already expose your timetable.

| Tables | Mapping |
| --- | --- |
| `season` | One row with `id=1`. Supply carrier, tail prefix, epoch and reference Monday. Use YYYY-MM-DD dates |
| `airports`, `country_names` | Three-letter codes, local and English labels and names, longitude and latitude. Supply `icao` for domestic stations only. Set `base_order` and `high_order` to zero-based positions in their respective lists or NULL for nonmembers. Country translations use the source label as key |
| `routes`, `operations` | One row in each table per round trip, sharing a `route_id`. Use a pair such as `DM101/102`. Ground time, minimum turnaround and margin are in minutes |
| `flights`, `legs` | Two flight numbers per round trip. Set `inbound` to 0 for outbound and 1 for return. Store total duration as four-character HHMM text. Order contiguous flight legs by `seq` |
| `variants`, `leg_times` | Supply one set of local and Beijing departure and arrival times per variant and leg. Both clocks refer to the first airport's local departure date. Use `01:00+1` for the next day or `23:55-1` for the previous day |
| `service_days` | One variant per flight and local departure day. Store `local_day` as integer days relative to `epoch` |
| `airframes`, `assignments` | Register each tail and aircraft type. Sequence its round trips chronologically. The assignment day is `base_day = local_day + base_offset`. Minimum turnaround and gap before the next assignment are in minutes. The final gap may be NULL |

Route IDs are sorted into zero-based route positions and assignments are remapped accordingly. If using nested trips, indices in `calendar_json.bridges` must already refer to those positions. Split-dispatch `splitReturns`, `stations` and `providers` are also kept in `calendar_json`, not in `assignments`; map their route indices and assignment days the same way. Extension JSON columns preserve optional fields such as station moves, land outlines, connection details and standard-week rotations. Keep the core timetable in the relational tables.

Use the following query to check an overnight return. In the demo, DM306 leaves one local day after its assignment day.

```sql
SELECT d.flight, d.local_day, d.local_day + v.base_offset AS base_day,
       t.dep_local, t.dep_beijing
FROM service_days AS d
JOIN variants AS v USING (flight, variant)
JOIN leg_times AS t USING (flight, variant)
WHERE d.flight = 'DM306' AND t.seq = 0
ORDER BY d.local_day;
```

For SQLite, Python callers can use `schedule_db.create_database(path, data)` and `schedule_db.load_data(path)`. The loader checks the schema version, foreign keys, contiguous paths, clock counts, assignment dates and common format constraints. Data providers remain responsible for validating feasibility, time zones and crew qualifications.
