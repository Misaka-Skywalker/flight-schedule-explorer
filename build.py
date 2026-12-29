"""Build a portable offline schedule explorer from trusted timetable data."""

import argparse
import json
import re
from datetime import date
from pathlib import Path

import demo

ROOT = Path(__file__).resolve().parent
ASSETS = {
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
    date.fromisoformat(calendar["epoch"])
    date.fromisoformat(calendar["standardWeek"])
    geo = calendar["geography"]
    if not data["routes"] or not calendar["airframes"]:
        raise ValueError("At least one route and one airframe are required")
    for code in data["airports"]:
        if not re.fullmatch("[A-Z]{3}", code) or code not in geo["coordinates"]:
            raise ValueError(f"Invalid or unmapped airport: {code}")
    seen = set()
    for route in data["routes"]:
        pair = route["num"]
        if not re.fullmatch(carrier + r"\d{1,4}/\d{1,4}", pair) or pair not in data["operations"]:
            raise ValueError(f"Invalid or missing operations for {pair}")
        outbound, inbound = pair.split("/")
        for flight, direction in [(outbound, "via"), (carrier + inbound, "rvia")]:
            path = route[direction].split("–")
            if len(path) < 2 or not all(c in data["airports"] for c in path):
                raise ValueError(f"Invalid airport sequence for {flight}")
            variants = calendar["flights"].get(flight)
            if not variants or flight in seen:
                raise ValueError(f"Missing timetable or duplicate flight: {flight}")
            seen.add(flight)
            for local, days, beijing, offset in variants:
                if len(local) != 2 * (len(path) - 1) or len(local) != len(beijing):
                    raise ValueError(f"Invalid clock count for {flight}")
                if not days or days != sorted(set(days)) or not isinstance(offset, int):
                    raise ValueError(f"Invalid day vector for {flight}")
                for stamp in local + beijing:
                    if not re.fullmatch(r"(?:[01]\d|2[0-3]):[0-5]\d(?:[+-]\d+)?", stamp):
                        raise ValueError(f"Invalid time for {flight}: {stamp}")
    assigned = set()
    for tail, aircraft, trips in calendar["airframes"]:
        if not re.fullmatch("[A-Z0-9-]+", tail) or not tail.startswith(data["tailPrefix"]):
            raise ValueError(f"Invalid aircraft registration: {tail}")
        if not re.fullmatch("[A-Z0-9]+", aircraft) or len(trips) % 4:
            raise ValueError(f"Invalid aircraft or rotation for {tail}")
        for i in range(0, len(trips), 4):
            index, day = trips[i:i + 2]
            if not 0 <= index < len(data["routes"]) or (index, day) in assigned:
                raise ValueError(f"Invalid or duplicate assignment: {index}, {day}")
            assigned.add((index, day))


def render(data):
    check(data)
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


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    source = parser.add_mutually_exclusive_group()
    source.add_argument("--data", type=Path, help="Trusted JSON timetable (see FORMAT.md)")
    source.add_argument("--date", type=date.fromisoformat, help="Demo reference date, YYYY-MM-DD")
    parser.add_argument("-o", "--output", type=Path, default=ROOT / "dist" / "index.html")
    args = parser.parse_args()
    if args.output.suffix.lower() != ".html":
        parser.error("Choose an .html output path")
    if args.output.resolve().is_relative_to(ROOT / "ui"):
        parser.error("Refusing to overwrite a UI template")
    data = json.loads(args.data.read_text(encoding="utf-8")) if args.data else demo.make_data(args.date)
    html = render(data)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(html, encoding="utf-8")
    print(args.output.resolve())


if __name__ == "__main__":
    main()
