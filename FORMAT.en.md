# Timetable data format

[简体中文](FORMAT.md) · **English** · [Quick start](README.en.md)

Call `demo.make_data()` to get a complete Python dictionary you can serialize as JSON. The fictional dataset covers six airports, 14 aircraft and 30 round trips. The island outlines are schematic.

The generator starts its five-week schedule two weeks before the Monday of the current week in Beijing. The last overnight return can depart on Monday of week six. To reproduce a fixed date, import `date` from `datetime` and call `make_data(date(2030, 1, 1))`.

## Check the sample results

| Action | Expected result |
| --- | --- |
| Look up `DM101` on any day of the reference week | Cloud Bay (QAA) 06:10 to Pine Harbor (QBB) 07:10. Aircraft DM-A01 departs again at 08:10 as DM102. |
| Look up `DM301` and switch time zones | The flight leaves Cloud Bay at 07:30, stops at Southbridge and reaches Dawn Island at 13:35 local time, 11:35 Beijing time. |
| Look up `DM305` on Monday | Arrival is Tuesday at 01:00 local time, Monday at 23:00 Beijing time. Look up the return flight DM306 on Tuesday. |
| Plan six legs from Cloud Bay on a 32N with a same-day return | Flights DM101 through DM106, reporting at 05:10 and finishing at 17:40. |

## Top-level object

| Key | Contents |
| --- | --- |
| `carrier`, `tailPrefix` | A two-letter uppercase carrier code and aircraft registration prefix, e.g. `DM` and `DM-`. Use uppercase letters, digits or hyphens in the registration prefix. Make it distinct from the flight number prefix. |
| `airports` | Three-letter airport codes mapped to display names, e.g. `{"QAA": "云湾"}`. |
| `en` | Optional English airport, full airport and country names. |
| `routes` | Array of round trips. Aircraft assignments refer to a round trip by its zero-based array index. |
| `operations` | Operating parameters keyed by the round-trip flight number pair. |
| `connections` | Interline connection details keyed by the same pair. Use `{}` for no connections. |
| `calendar` | Reference dates, local and Beijing times, aircraft assignments and route map. |

Use trusted structured data. Use plain codes for airports, aircraft and flight numbers. Keep HTML out of these fields. All timetable data travels with the generated page.

### English labels

The optional `en` object maps airport codes to short and full English names. Its country keys match the values in `routes[].country`. Both languages use the same timetable and aircraft assignments.

```json
{
  "en": {
    "airports": {"QAA": "Cloud Bay", "QBB": "Pine Harbor"},
    "names": {"QAA": "Cloud Bay Airport", "QBB": "Pine Harbor Airport"},
    "countries": {"青岚群岛": "Azure Isles"}
  }
}
```

## Round trips

The first entry in `routes` is shown below.

```json
{
  "num": "DM101/102",
  "base": "QAA",
  "dest": "QBB",
  "via": "QAA–QBB",
  "rvia": "QBB–QAA",
  "scope": "domestic",
  "country": "青岚群岛",
  "block": "0100",
  "rblock": "0100",
  "ac": "32N",
  "wide": false,
  "status": "正常运营"
}
```

- `num` separates outbound and return numbers with a slash. Omit the carrier code on the second number. Each one-way number must be unique within the season.
- `via` and `rvia` list all airports in flight order, separated by an en dash (U+2013), e.g. `QAA–QDD–QEE`.
- `scope` accepts `domestic` or `international`. The app uses `calendar.icao` to identify domestic legs of through flights.
- `block` and `rblock` are `HHMM` strings giving the full elapsed time in each direction, including stops. The app derives individual leg durations from Beijing times.
- `operations["DM101/102"]` contains turnaround minutes at the destination (`ground`), minimum turnaround minutes (`turn_min`), the difference (`margin`), whether the station is outside the base network (`nonbase`) and a reference-week rotation array (`rotations`). The demo uses daily aircraft assignments and sets `rotations` to `[]`.

## Dates and times

`calendar.epoch` is day zero and `calendar.standardWeek` is the Monday of the reference week. Both use `YYYY-MM-DD`. Day indices are integers relative to day zero.

`calendar.flights` maps one-way flight numbers to an array of one or more schedule variants. Each variant has four fields in a fixed order.

| Index | Meaning |
| --- | --- |
| 0 | Local departure and arrival times for each leg in order |
| 1 | Local departure day indices at the flight’s origin, sorted ascending with no duplicates |
| 2 | Beijing times corresponding to the local times at index 0 |
| 3 | Integer offset added to the local departure day to find the outbound aircraft assignment day |

Both sets of times use the **local date of departure at the flight’s origin** as their reference date. Use `HH:MM` for that date, `01:00+1` for the next day and `23:55-1` for the previous day. A one-stop flight has four entries in each time array. Use separate variants for timetable changes and keep their operating dates disjoint.

This example shows one overnight round trip. The outbound flight leaves on day 14 and arrives after local midnight. The return leaves on day 15, with an offset of `-1`. Both flights use the aircraft assigned on day 14.

```json
{
  "DM305": [[["20:30", "01:00+1"], [14], ["20:30", "23:00"], 0]],
  "DM306": [[["02:30", "03:00"], [15], ["00:30", "03:00"], -1]]
}
```

## Aircraft assignments and connections

Each `calendar.airframes` entry has the form `[registration, aircraft_type, sequence]`. The sequence lists round trips chronologically in groups of four values.

1. The zero-based index into `routes`.
2. The outbound aircraft assignment day.
3. Minimum turnaround minutes after returning to base.
4. Minutes from return to the next departure. The final trip may use `null`.

For example, if an aircraft only operates DM101/102 and DM103/104 on day 14, its entry is `["DM-A01", "32N", [0, 14, 60, 60, 1, 14, 60, null]]`. Update the indices whenever you reorder routes. Match both directions by assignment day. Assign each round trip to exactly one aircraft per outbound day. Match each arrival airport to the next departure airport, and check overnight gaps. Missing assignments stop the build. Nested trips inherit their aircraft from the outer trip via `calendar.bridges`. Use `[]` for `calendar.bridges` if there are no nested trips.

The C fleet in the demo uses split dispatch: the outbound stays on one aircraft while its paired return is flown by another. Besides `airframes`, `calendar` accepts three optional fields, all empty by default:

- `calendar.splitReturns`: each item is `[route_index, assignment_day, registration, position, minimum_turnaround, gap]`. The return of that route on that assignment day is flown by `registration` instead of the aircraft flying the outbound. The outbound must still have an `airframes` assignment for that day on a different aircraft, and `registration` must already appear in `airframes`. `position` is the zero-based index at which the return is inserted into `registration`'s sequence. Records for one registration are inserted in array order; `position` must strictly increase and must not exceed the current number of duties. The last two values have the same meaning as items 3 and 4 of the quadruples above; the final gap may be `null`. `TRANSFER` routes cannot use split returns, and one assignment cannot be used for both a split return and a nested `calendar.bridges` trip.
- `calendar.stations`: each item is `[registration, assignment_day, station_at_day_end, midnight_position_beijing]`. The station must be an airport code in `airports`, and the last value is a string. The detail panel shows both as operating notes.
- `calendar.providers`: an object mapping registrations to home base airport codes, shown as the provider base in the detail panel.

Registrations in `stations` and `providers` must match the registration format and may belong to aircraft without any duties yet.

## Airports and map

- `calendar.names` maps airport codes to full names. `calendar.icao` contains only domestic airports and their four-letter codes. The demo uses fictional codes.
- `calendar.geography.coordinates` maps every airport, including intermediate stops, to `[longitude, latitude]` in degrees.
- `calendar.geography.bases` lists base airport codes. `calendar.geography.land` contains polygons, each an ordered array of coordinate pairs along its boundary. Use `[]` for a map with just the grid and routes.
- If no airports move during the season, use `[]` for `calendar.sites` and `{}` for `calendar.geography.sites`.
- The optional `calendar.highAirports` array lists three-letter codes for high-altitude airports that the two-pilot crew planner should exclude. It defaults to an empty list. The planner does not infer airport elevation.

### Optional three-pilot simulation duties

Each entry in `calendar.relayCrew` contains the Beijing departure date, aircraft ID, path label, crew size 3 and four consecutive flight numbers separated by spaces. For example, `["2030-01-02","DM-01","AAA–BBB–CCC–BBB–AAA",3,"DM1 DM2 DM3 DM4"]`. Supply only preselected candidates. Matching duties enter the random pool subject to the actual daily assignment, filters and duty checks. The result and calendar identify three-pilot duties. Omitting the field keeps two-pilot behavior. This is a simulator, not a duty approval system.

### Optional timetable notice

Set `calendar.notice` to an object containing `zh` and `en` strings. The notice appears as plain text on the flight search screen only. Omit it to hide the line. Additional translated statuses include additional services, ferry flights, transfers and special circuits.
