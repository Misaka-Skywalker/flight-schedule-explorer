"""Build a portable offline schedule explorer from trusted timetable data."""

import argparse
import json
import re
import sqlite3
from datetime import date
from pathlib import Path
from tempfile import NamedTemporaryFile

if __package__:
    from . import demo
else:
    import demo

ROOT = Path(__file__).resolve().parent
ASSETS = {
    "__FLEET_SCRIPT__": "fleet.js",
    "__FLEET_STYLE__": "fleet.css",
    "__FLEET_PANEL__": "fleet.html",
    "__LANG_STYLE__": "language.css",
    "__LANG_SCRIPT__": "language.js",
    "__ATLAS_STYLE__": "atlas.css",
    "__ATLAS_PANEL__": "atlas.html",
    "__ATLAS_SCRIPT__": "atlas.js",
    "__SIM_STYLE__": "sim.css",
    "__SIM_PANEL__": "sim.html",
    "__SIM_FLIGHTS__": "sim_flights.js",
    "__SIM_CREW__": "sim_crew.js",
    "__SIM_SCRIPT__": "sim.js",
}


def check(data):
    """Catch common import mistakes before rendering. Use only trusted inputs."""
    carrier = data["carrier"]
    if not re.fullmatch("[A-Z]{2}", carrier) or not re.fullmatch("[A-Z0-9-]+", data["tailPrefix"]):
        raise ValueError("Invalid carrier or tail prefix")
    calendar = data["calendar"]
    for key in ("epoch", "standardWeek"):
        value = calendar[key]
        parsed = date.fromisoformat(value)
        if value != parsed.isoformat() or (key == "standardWeek" and parsed.weekday() != 0):
            raise ValueError(f"Invalid {key}: {value} (use YYYY-MM-DD and a Monday for standardWeek)")
    geo = calendar["geography"]
    if not data["routes"] or not calendar["airframes"]:
        raise ValueError("At least one route and one airframe are required")
    for code in data["airports"]:
        if not re.fullmatch("[A-Z]{3}", code) or code not in geo["coordinates"]:
            raise ValueError(f"Invalid or unmapped airport: {code}")
    seen = set()
    scheduled = set()
    for index, route in enumerate(data["routes"]):
        pair = route["num"]
        if not re.fullmatch(carrier + r"\d{1,4}/\d{1,4}", pair) or pair not in data["operations"]:
            raise ValueError(f"Invalid or missing operations for {pair}")
        outbound, inbound = pair.split("/")
        pair_days = set()
        for flight, prefix in [(outbound, ""), (carrier + inbound, "r")]:
            path = route[prefix + "via"].split("–")
            block = route[prefix + "block"]
            if not re.fullmatch(r"[0-9]{2}[0-5][0-9]", block) or block == "0000":
                raise ValueError(f"Invalid block time for {flight}: {block}")
            if len(path) < 2 or not all(c in data["airports"] for c in path):
                raise ValueError(f"Invalid airport sequence for {flight}")
            variants = calendar["flights"].get(flight)
            if not variants or flight in seen:
                raise ValueError(f"Missing timetable or duplicate flight: {flight}")
            seen.add(flight)
            local_days, base_days = set(), set()
            for local, days, beijing, offset in variants:
                if len(local) != 2 * (len(path) - 1) or len(local) != len(beijing):
                    raise ValueError(f"Invalid clock count for {flight}")
                if (not days or type(offset) is not int or any(type(d) is not int for d in days)
                        or days != sorted(set(days))):
                    raise ValueError(f"Invalid day vector for {flight}")
                for day in days:
                    if day in local_days or day + offset in base_days:
                        raise ValueError(f"Duplicate service day for {flight}: {day}")
                    local_days.add(day)
                    base_days.add(day + offset)
                for stamp in local + beijing:
                    if not re.fullmatch(r"(?:[01]\d|2[0-3]):[0-5]\d(?:[+-]\d+)?", stamp):
                        raise ValueError(f"Invalid time for {flight}: {stamp}")
            ends = (route["base"], route["dest"])
            if (path[0], path[-1]) != (ends[::-1] if prefix else ends):
                raise ValueError(f"Route endpoints do not match {flight}")
            if prefix and route.get("group") != "TRANSFER" and base_days != pair_days:
                raise ValueError(f"Unpaired flight for {pair} on assignment day {min(base_days ^ pair_days)}")
            pair_days.update(base_days)
        scheduled.update((index, day) for day in pair_days)
    assigned = set()
    owner, lengths = {}, {}
    for tail, aircraft, trips in calendar["airframes"]:
        if not re.fullmatch("[A-Z0-9-]+", tail) or not tail.startswith(data["tailPrefix"]):
            raise ValueError(f"Invalid aircraft registration: {tail}")
        if not re.fullmatch("[A-Z0-9]+", aircraft) or len(trips) % 4:
            raise ValueError(f"Invalid aircraft or rotation for {tail}")
        if tail in lengths:
            raise ValueError("Duplicate aircraft registration")
        lengths[tail] = len(trips)//4
        for i in range(0, len(trips), 4):
            index, day = trips[i:i + 2]
            if (type(index) is not int or type(day) is not int
                    or (index, day) not in scheduled or (index, day) in assigned):
                raise ValueError(f"Invalid or duplicate assignment: {index}, {day}")
            assigned.add((index, day))
            owner[index, day] = tail
    for record in calendar.get("relayCrew", []):
        if not isinstance(record, list) or len(record) != 5:
            raise ValueError("Expected a dated crew record")
        when, tail, path, pilots, sequence = record
        if (not all(isinstance(v, str) for v in (when, tail, path, sequence))
                or date.fromisoformat(when).isoformat() != when or tail not in lengths
                or type(pilots) is not int or pilots != 3
                or len(sequence.split(" ")) != 4
                or not set(sequence.split(" ")).issubset(seen)):
            raise ValueError("Invalid three-pilot rotation")
    splits = set()
    last = {}
    for index, day, tail, position, minimum, gap in calendar.get("splitReturns", []):
        key = index, day
        if (key not in assigned or tail not in lengths or owner[key] == tail or key in splits
                or type(position) is not int or not last.get(tail, -1) < position <= lengths[tail]
                or type(minimum) is not int or minimum < 0
                or gap is not None and (type(gap) is not int or gap < minimum)
                or data["routes"][index].get("group") == "TRANSFER"):
            raise ValueError(f"Invalid split return: {key}")
        splits.add(key)
        lengths[tail] += 1
        last[tail] = position
    for tail, day, station, night in calendar.get("stations", []):
        if (not isinstance(tail, str) or not re.fullmatch("[A-Z0-9-]+", tail)
                or not tail.startswith(data["tailPrefix"]) or type(day) is not int
                or station not in data["airports"] or not isinstance(night, str)):
            raise ValueError("Invalid operating station")
    for tail, base in calendar.get("providers", {}).items():
        if (not isinstance(tail, str) or not re.fullmatch("[A-Z0-9-]+", tail)
                or not tail.startswith(data["tailPrefix"]) or base not in data["airports"]):
            raise ValueError("Invalid aircraft provider")
    # A nested trip inherits its feeder's airframe instead of a second assignment.
    nested = set()
    for domestic, day, international, start, gap_out, gap_back, minimum in calendar.get("bridges", []):
        key = (international, start)
        if (domestic, day) in splits or (domestic, day) not in assigned or key not in scheduled or key in assigned or key in nested:
            raise ValueError(f"Invalid nested assignment: {key}")
        nested.add(key)
    missing = scheduled - assigned - nested
    if missing:
        index, day = min(missing)
        raise ValueError(f"Missing aircraft assignment for {data['routes'][index]['num']} on day {day}")


def render(data):
    check(data)
    return template(data)


def template(data=None):
    """Fill the template with an offline payload or an empty slot for HTTP."""
    ui = ROOT / "ui"
    page = (ui / "ui.html").read_text(encoding="utf-8")
    assets = {k: (ui / v).read_text(encoding="utf-8") for k, v in ASSETS.items()}
    payload = json.dumps(data, ensure_ascii=False, allow_nan=False, separators=(",", ":"))
    assets["__NETWORK_JSON__"] = payload.replace("<", "\\u003c").replace("&", "\\u0026")
    for key, value in assets.items():
        if page.count(key) != 1:
            raise ValueError(f"Missing or repeated template slot: {key}")
        page = page.replace(key, value)
    return page


def write_page(output, html):
    """Replace a complete page without truncating an existing file or hard link."""
    if output.is_symlink() or (output.exists() and not output.is_file()):
        raise ValueError("Expected a regular HTML output file")
    if output.exists():
        with output.open("rb") as old:
            if old.read(16) == b"SQLite format 3\x00":
                raise ValueError("Refusing to overwrite a SQLite database")
    output.parent.mkdir(parents=True, exist_ok=True)
    temp = NamedTemporaryFile("w", encoding="utf-8", dir=output.parent, delete=False)
    staged = Path(temp.name)
    try:
        with temp:
            temp.write(html)
        staged.replace(output)
    finally:
        staged.unlink(missing_ok=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    source = parser.add_mutually_exclusive_group()
    source.add_argument("--data", type=Path, help="Trusted JSON timetable (see FORMAT.md)")
    source.add_argument("--db", type=Path, help="Read-only SQLite timetable (see SQL.en.md)")
    source.add_argument("--date", type=date.fromisoformat, help="Demo reference date, YYYY-MM-DD")
    parser.add_argument("-o", "--output", type=Path, default=ROOT / "dist" / "index.html")
    args = parser.parse_args()
    if args.output.suffix.lower() != ".html":
        parser.error("Choose an .html output path")
    if args.output.resolve().is_relative_to(ROOT / "ui"):
        parser.error("Refusing to overwrite a UI template")
    if args.output.is_symlink() or any(p and args.output.exists() and p.exists()
                                       and p.samefile(args.output) for p in (args.db, args.data)):
        parser.error("Choose a separate output path, not the input file or a symlink")
    try:
        if args.db:
            from schedule_db import load_data
            data = load_data(args.db)
        elif args.data:
            data = json.loads(args.data.read_text(encoding="utf-8"))
        else:
            data = demo.make_data(args.date)
        write_page(args.output, render(data))
    except (OSError, KeyError, TypeError, ValueError, sqlite3.Error) as error:
        parser.error(str(error))
    print(args.output.resolve())


if __name__ == "__main__":
    main()
