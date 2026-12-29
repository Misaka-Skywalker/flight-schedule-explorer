"""Create or read a Flight Schedule Explorer SQLite timetable (schema v1)."""

import argparse
import json
import sqlite3
from contextlib import closing
from datetime import date
from pathlib import Path

if __package__:
    from . import demo
    from .build import check
else:
    import demo
    from build import check

SCHEMA = Path(__file__).with_name("schema.sql")


def _json(value):
    return json.dumps(value, ensure_ascii=False, allow_nan=False, separators=(",", ":"))


def _extra(obj, keys):
    return {k: v for k, v in obj.items() if k not in keys}


def _insert(db, data):
    cal = data["calendar"]
    geo = cal["geography"]
    extra = _extra(data, {"carrier", "tailPrefix", "airports", "routes", "operations", "calendar"})
    en = data.get("en", {})
    if "en" in extra:
        extra["en"] = _extra(en, {"airports", "names", "countries"})
    meta = _extra(cal, {"epoch", "standardWeek", "flights", "airframes", "names", "icao",
                        "geography", "highAirports"})
    if "highAirports" in cal:
        meta["highAirports"] = []
    db.execute("INSERT INTO season VALUES (1,?,?,?,?,?,?,?)", (
        data["carrier"], data["tailPrefix"], cal["epoch"], cal["standardWeek"],
        _json(extra), _json(meta), _json(_extra(geo, {"coordinates", "bases"}))))
    bases = {code: i for i, code in enumerate(geo["bases"])}
    high = {code: i for i, code in enumerate(cal.get("highAirports", []))}
    for code, label in data["airports"].items():
        db.execute("INSERT INTO airports VALUES (?,?,?,?,?,?,?,?,?,?)", (
            code, label, cal.get("names", {}).get(code), en.get("airports", {}).get(code),
            en.get("names", {}).get(code), cal.get("icao", {}).get(code),
            *geo["coordinates"][code], bases.get(code), high.get(code)))
    db.executemany("INSERT INTO country_names VALUES (?,?)", en.get("countries", {}).items())

    for i, route in enumerate(data["routes"]):
        pair = route["num"]
        fields = {"num", "base", "dest", "scope", "country", "ac", "wide", "status",
                  "via", "rvia", "block", "rblock"}
        db.execute("INSERT INTO routes VALUES (?,?,?,?,?,?,?,?,?,?)", (
            i, pair, route["base"], route["dest"], route["scope"], route["country"],
            route["ac"], int(route["wide"]), route["status"], _json(_extra(route, fields))))
        op = data["operations"][pair]
        db.execute("INSERT INTO operations VALUES (?,?,?,?,?,?,?)", (
            i, op["ground"], op["turn_min"], op["margin"], int(op["nonbase"]), _json(op["rotations"]),
            _json(_extra(op, {"ground", "turn_min", "margin", "nonbase", "rotations"}))))
        outbound, inbound = pair.split("/")
        for back, flight in enumerate((outbound, data["carrier"] + inbound)):
            prefix = "r" if back else ""
            path = route[prefix + "via"].split("–")
            db.execute("INSERT INTO flights VALUES (?,?,?,?)",
                       (flight, i, back, route[prefix + "block"]))
            db.executemany("INSERT INTO legs VALUES (?,?,?,?)",
                           ((flight, j, a, b) for j, (a, b) in enumerate(zip(path, path[1:]))))
            for n, (local, days, bj, offset) in enumerate(cal["flights"][flight]):
                db.execute("INSERT INTO variants VALUES (?,?,?)", (flight, n, offset))
                db.executemany("INSERT INTO leg_times VALUES (?,?,?,?,?,?,?)", (
                    (flight, n, j, *local[j*2:j*2+2], *bj[j*2:j*2+2]) for j in range(len(path)-1)))
                db.executemany("INSERT INTO service_days VALUES (?,?,?)",
                               ((flight, day, n) for day in days))
    for i, (tail, model, sequence) in enumerate(cal["airframes"]):
        db.execute("INSERT INTO airframes VALUES (?,?,?)", (i, tail, model))
        db.executemany("INSERT INTO assignments VALUES (?,?,?,?,?,?)",
                       ((i, j//4, *sequence[j:j+4]) for j in range(0, len(sequence), 4)))


def create_database(path, data):
    """Create a new file exclusively. Never replace an existing timetable."""
    check(data)
    # An absolute filename keeps SQLite from treating ":memory:" as a special database.
    target = Path(path).absolute()
    target.touch(exist_ok=False)
    try:
        with closing(sqlite3.connect(target)) as db, db:
            db.executescript(SCHEMA.read_text(encoding="utf-8"))
            _insert(db, data)
            _read(db)
    except BaseException:
        target.unlink(missing_ok=True)
        raise


def _object(raw):
    value = json.loads(raw)
    if not isinstance(value, dict):
        raise ValueError("Expected a JSON object in the metadata column")
    return value


def _read(db):
    db.row_factory = sqlite3.Row
    if db.execute("PRAGMA user_version").fetchone()[0] != 1:
        raise ValueError("Expected Flight Schedule Explorer schema v1 (see schema.sql)")
    bad_key = db.execute("PRAGMA foreign_key_check").fetchone()
    if bad_key:
        raise ValueError(f"Broken reference in {bad_key[0]} to {bad_key[2]}")
    return read_tables(db)


def _records(cursor):
    names = [item[0] for item in cursor.description]
    for values in cursor:
        yield dict(zip(names, values, strict=True))


def read_tables(db):
    """Decode the same relational model from a transaction on any supported engine."""
    season = next(_records(db.execute("SELECT * FROM season WHERE id=1")), None)
    if season is None:
        raise ValueError("Missing season row")
    data = _object(season["extra_json"])
    cal = _object(season["calendar_json"])
    geo = _object(season["geography_json"])
    data.update(carrier=season["carrier"], tailPrefix=season["tail_prefix"],
                airports={}, routes=[], operations={}, calendar=cal)
    data.setdefault("connections", {})
    cal.update(epoch=season["epoch"], standardWeek=season["standard_week"],
               geography=geo, flights={}, airframes=[], names={}, icao={})
    cal.setdefault("sites", [])
    cal.setdefault("bridges", [])
    geo.setdefault("land", [])
    geo.setdefault("sites", {})
    geo["coordinates"] = {}
    en = data.get("en", {})
    for row in _records(db.execute("SELECT * FROM airports ORDER BY code")):
        code = row["code"]
        data["airports"][code] = row["label"]
        geo["coordinates"][code] = [row["longitude"], row["latitude"]]
        for key in ("name", "icao"):
            if row[key] is not None:
                cal["names" if key == "name" else "icao"][code] = row[key]
        for key, field in (("airports", "label_en"), ("names", "name_en")):
            if row[field] is not None:
                en.setdefault(key, {})[code] = row[field]
    for label, english in db.execute("SELECT label, label_en FROM country_names ORDER BY label"):
        en.setdefault("countries", {})[label] = english
    if en:
        data["en"] = en
    geo["bases"] = [r[0] for r in db.execute(
        "SELECT code FROM airports WHERE base_order IS NOT NULL ORDER BY base_order")]
    high = [r[0] for r in db.execute(
        "SELECT code FROM airports WHERE high_order IS NOT NULL ORDER BY high_order")]
    if high or "highAirports" in cal:
        cal["highAirports"] = high

    routes = {}
    for r in _records(db.execute("SELECT * FROM routes ORDER BY route_id")):
        routes[r["route_id"]] = len(data["routes"])
        route = _object(r["extra_json"])
        route.update(num=r["pair"], base=r["base"], dest=r["dest"], scope=r["scope"],
                     country=r["country"], ac=r["aircraft"], wide=bool(r["wide"]), status=r["status"])
        data["routes"].append(route)
    for r in _records(db.execute("SELECT * FROM operations ORDER BY route_id")):
        route = data["routes"][routes[r["route_id"]]]
        op = _object(r["extra_json"])
        op.update(ground=r["ground"], turn_min=r["turn_min"], margin=r["margin"],
                  nonbase=bool(r["nonbase"]), rotations=json.loads(r["rotations_json"]))
        if not isinstance(op["rotations"], list):
            raise ValueError("Expected an array in rotations_json")
        data["operations"][route["num"]] = op

    paths = {}
    for flight, _, origin, dest in db.execute("SELECT flight,seq,origin,destination FROM legs ORDER BY flight,seq"):
        path = paths.setdefault(flight, [origin])
        if path[-1] != origin:
            raise ValueError(f"Disconnected legs for {flight}")
        path.append(dest)
    route_by_flight = {}
    for flight, rid, back, block in db.execute(
            "SELECT flight,route_id,inbound,block_hhmm FROM flights ORDER BY route_id,inbound"):
        route = data["routes"][routes[rid]]
        pair = route["num"].split("/")
        if len(pair) != 2 or back not in (0, 1):
            raise ValueError(f"Invalid flight pair for {flight}")
        expected = pair[back]
        if flight != (data["carrier"] if back else "") + expected or flight not in paths:
            raise ValueError(f"Unknown flight or missing legs for {flight}")
        route_by_flight[flight] = rid
        prefix = "r" if back else ""
        route[prefix + "via"] = "–".join(paths[flight])
        route[prefix + "block"] = block
    for route in data["routes"]:
        if "via" not in route or "rvia" not in route:
            raise ValueError(f"Missing outbound or return flight for {route['num']}")

    variants = {}
    for flight, n, offset in db.execute("SELECT flight,variant,base_offset FROM variants ORDER BY flight,variant"):
        v = [[], [], [], offset]
        variants[flight, n] = v
        cal["flights"].setdefault(flight, []).append(v)
    for flight, n, _, dep, arr, dep_bj, arr_bj in db.execute(
            "SELECT flight,variant,seq,dep_local,arr_local,dep_beijing,arr_beijing "
            "FROM leg_times ORDER BY flight,variant,seq"):
        v = variants[flight, n]
        v[0].extend((dep, arr))
        v[2].extend((dep_bj, arr_bj))
    operating = set()
    for flight, day, n in db.execute(
            "SELECT flight,local_day,variant FROM service_days ORDER BY flight,local_day"):
        v = variants[flight, n]
        if not isinstance(day, int) or not isinstance(v[3], int):
            raise ValueError(f"Expected integer local_day and base_offset for {flight}")
        v[1].append(day)
        operating.add((route_by_flight[flight], day + v[3]))
    frames = {}
    for key, tail, ac in db.execute("SELECT aircraft_id,tail,aircraft FROM airframes ORDER BY aircraft_id"):
        frames[key] = []
        cal["airframes"].append([tail, ac, frames[key]])
    for key, _, rid, day, minimum, gap in db.execute(
            "SELECT aircraft_id,seq,route_id,base_day,min_turn,gap FROM assignments ORDER BY aircraft_id,seq"):
        if (rid, day) not in operating:
            raise ValueError(f"No scheduled flight for route {rid} on assignment day {day}")
        frames[key].extend((routes[rid], day, minimum, gap))
    check(data)
    return data


def load_data(path):
    """Read a single consistent snapshot without creating or modifying the source."""
    uri = Path(path).resolve(strict=True).as_uri() + "?mode=ro"
    with closing(sqlite3.connect(uri, uri=True)) as db:
        db.execute("PRAGMA query_only=ON")
        db.execute("PRAGMA trusted_schema=OFF")
        db.execute("BEGIN")
        try:
            return _read(db)
        except (IndexError, KeyError) as exc:
            raise ValueError("Missing required SQLite column. Check the table definitions in schema.sql.") from exc


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("path", type=Path, help="New SQLite file")
    source = parser.add_mutually_exclusive_group()
    source.add_argument("--date", type=date.fromisoformat, help="Demo reference day, YYYY-MM-DD")
    source.add_argument("--data", type=Path, help="Trusted timetable JSON (see FORMAT.md)")
    args = parser.parse_args()
    try:
        data = json.loads(args.data.read_text(encoding="utf-8")) if args.data else demo.make_data(args.date)
        create_database(args.path, data)
    except (OSError, ValueError, sqlite3.Error, KeyError, TypeError) as exc:
        parser.error(str(exc))
    print(args.path.resolve())


if __name__ == "__main__":
    main()
