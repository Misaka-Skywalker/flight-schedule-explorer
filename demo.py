"""Generate a fictional timetable with no external files or network calls."""

from datetime import date, datetime, timedelta, timezone


DAY = 24 * 60
BEIJING = timezone(timedelta(hours=8))
# Display name, longitude, latitude and local minutes relative to Beijing.
STATIONS = {
    "QAA": ("云湾", 136.0, 28.0, 0),
    "QBB": ("松港", 140.0, 29.0, 0),
    "QCC": ("北岬", 137.0, 31.5, 0),
    "QDD": ("南桥", 139.0, 25.0, 0),
    "QEE": ("晨屿", 154.0, 22.0, 120),
    "QFF": ("雪原", 119.0, 39.0, -120),
}


def _clock(minutes: int) -> str:
    day, wall = divmod(minutes, DAY)
    hour, minute = divmod(wall, 60)
    return f"{hour:02d}:{minute:02d}" + (f"{day:+d}" if day else "")


def _variant(path, start, blocks, base_days):
    """Return a clock variant plus absolute arrival in outbound-day minutes."""
    local, beijing = [], []
    offset = (start + STATIONS[path[0]][3]) // DAY
    minute = start
    for i, block in enumerate(blocks):
        if i:
            minute += 60  # Intermediate stop.
        for code, instant in ((path[i], minute), (path[i + 1], minute + block)):
            relative = instant - offset * DAY
            local.append(_clock(relative + STATIONS[code][3]))
            beijing.append(_clock(relative))
        minute += block
    return [local, [d + offset for d in base_days], beijing, -offset], minute


def _duration(minutes):
    hours, remainder = divmod(minutes, 60)
    return f"{hours:02d}{remainder:02d}"


def make_data(today: date | None = None) -> dict:
    """Build five weeks centered on the week of the supplied Beijing date."""
    if today is None:
        today = datetime.now(BEIJING).date()
    monday = today - timedelta(days=today.weekday())
    epoch = monday - timedelta(weeks=2)
    home = {"QAA", "QBB", "QCC", "QDD"}
    routes, flights, operations, assignments = [], {}, {}, {}

    def round_trip(number, tail, ac, path, start, blocks, turn, weekdays=range(1, 8)):
        days = [d for d in range(35) if d % 7 + 1 in weekdays]
        flight, reverse = f"DM{number}", f"DM{number + 1}"
        pair = f"{flight}/{number + 1}"
        outbound, arrived = _variant(path, start, blocks, days)
        inbound, end = _variant(path[::-1], arrived + turn, blocks[::-1], days)
        flights[flight] = [outbound]
        flights[reverse] = [inbound]
        domestic = path[-1] in home
        minimum = 90 if ac == "333" else 60
        index = len(routes)
        routes.append({
            "num": pair, "base": path[0], "dest": path[-1],
            "via": "–".join(path), "rvia": "–".join(path[::-1]),
            "scope": "domestic" if domestic else "international",
            "country": "青岚群岛" if domestic else STATIONS[path[-1]][0],
            "block": _duration(arrived - start), "rblock": _duration(end - arrived - turn),
            "ac": ac, "wide": ac == "333", "status": "正常运营",
        })
        operations[pair] = {
            "ground": turn, "turn_min": minimum, "margin": turn - minimum,
            "nonbase": False, "rotations": [],
        }
        for day in days:
            assignments.setdefault((tail, ac), []).append(
                (day * DAY + start, day * DAY + end, index, day, minimum)
            )

    # Each shuttle runs three round trips per day. Stagger the two fleets
    # by half an hour so a default one-hour draw also offers a second choice.
    for fleet, ac in enumerate(("32N", "738")):
        for line, hour in enumerate((6, 7, 18, 19)):
            base = ("QAA", "QBB", "QCC", "QDD")[2 * fleet + line % 2]
            destinations = sorted(home - {base})
            tail = f"DM-A{1 + fleet * 4 + line:02d}"
            for run in range(3):
                number = 101 + fleet * 100 + line * 6 + run * 2
                start = (hour + 4 * run) % 24 * 60 + 10 + fleet * 30
                to = destinations[(run + line // 2) % 3]
                round_trip(number, tail, ac, [base, to], start, [60], 60)

    round_trip(301, "DM-B01", "32N", ["QAA", "QDD", "QEE"], 450, [60, 125], 90)
    round_trip(303, "DM-B02", "333", ["QBB", "QFF"], 645, [180], 90)
    round_trip(305, "DM-B03", "738", ["QBB", "QEE"], 1230, [150], 90, (1, 3, 5))

    # Three stations send a jet to one hub. The returns advance one
    # station per day, closing the circuit after three exchanges.
    ports = ['QAA', 'QBB', 'QCC']
    tails = [f'DM-C{i+1:02d}' for i in range(3)]
    first = len(routes)
    for j, base in enumerate(ports):
        round_trip(401+2*j, tails[j], '223', [base, 'QDD'], 540+j*5, [60], 90)
    airframes = []
    for (tail, ac), duties in assignments.items():
        duties.sort()
        sequence = []
        for i, (_, end, index, day, minimum) in enumerate(duties):
            gap = duties[i + 1][0] - end if i + 1 < len(duties) else None
            if gap is not None and gap < minimum:
                raise ValueError(f"{tail} has only {gap} minutes between duties")
            sequence.extend((index, day, minimum, gap))
        airframes.append([tail, ac, sequence])

    splits, stations = [], []
    for j, tail in enumerate(tails):
        sequence = next(seq for registered, _, seq in airframes if registered == tail)
        sequence.clear()
        for d in range(35):
            start = (j+d) % 3
            end = (start+1) % 3
            sequence.extend([first+start, d, 60, 90+(end-start)*5])
            splits.append([first+end, d, tail, 2*d+1, 60, 1230 if d<34 else None])
            stations.append([tail, d, ports[end], ports[end]])

    # Hand-drawn fictional islands. No cartographic data is required.
    geography = {
        "coordinates": {c: [lon, lat] for c, (_, lon, lat, _) in STATIONS.items()},
        "bases": sorted(home), "sites": {},
        "land": [
            [[132, 30], [135, 34], [139, 33], [141, 30], [144, 29], [141, 26],
             [140, 23], [137, 24], [138, 27], [135, 26], [134, 29]],
            [[151, 22], [153, 25], [156, 23], [157, 20], [154, 19], [153, 21]],
            [[113, 40], [116, 44], [122, 43], [125, 38], [121, 37], [119, 35],
             [117, 38], [114, 37]],
        ],
    }
    labels = dict(zip(STATIONS, ("Cloud Bay", "Pine Harbor", "North Cape", "Southbridge",
                                "Dawn Island", "Snowfield"), strict=True))
    return {
        "en": {
            "airports": labels,
            "names": {code: name + " Airport" for code, name in labels.items()},
            "countries": {"青岚群岛": "Azure Isles", "晨屿": "Dawn Island", "雪原": "Snowfield"},
        },
        "carrier": "DM", "tailPrefix": "DM-",
        "airports": {code: row[0] for code, row in STATIONS.items()},
        "routes": routes, "operations": operations, "connections": {},
        "calendar": {
            "epoch": epoch.isoformat(), "standardWeek": monday.isoformat(),
            "splitReturns": splits, "stations": stations, "providers": dict(zip(tails, ports)),
            "flights": flights, "airframes": airframes, "sites": [], "bridges": [],
            "icao": {code: "X" + code for code in sorted(home)},
            "names": {code: row[0] + "机场" for code, row in STATIONS.items()},
            "geography": geography,
        },
    }
