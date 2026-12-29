-- Flight Schedule Explorer v1 for PostgreSQL. Run once in an empty schema.
-- Keep clock and JSON fields as text for the common timetable reader.
CREATE TABLE season (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    carrier TEXT NOT NULL,
    tail_prefix TEXT NOT NULL,
    epoch TEXT NOT NULL,
    standard_week TEXT NOT NULL,
    -- Optional metadata includes land outlines, station moves, bridges
    -- and extension fields. It never contains the core timetable.
    extra_json TEXT NOT NULL DEFAULT '{}',
    calendar_json TEXT NOT NULL DEFAULT '{}',
    geography_json TEXT NOT NULL DEFAULT '{}'
);

CREATE TABLE airports (
    code TEXT PRIMARY KEY NOT NULL CHECK (length(code) = 3),
    label TEXT NOT NULL,
    name TEXT,
    label_en TEXT,
    name_en TEXT,
    icao TEXT,  -- Set only for domestic airports.
    longitude DOUBLE PRECISION NOT NULL CHECK (longitude BETWEEN -180 AND 180),
    latitude DOUBLE PRECISION NOT NULL CHECK (latitude BETWEEN -90 AND 90),
    base_order INTEGER UNIQUE CHECK (base_order >= 0),
    high_order INTEGER UNIQUE CHECK (high_order >= 0)
);

CREATE TABLE country_names (
    label TEXT PRIMARY KEY NOT NULL,
    label_en TEXT NOT NULL
);

CREATE TABLE routes (
    route_id INTEGER PRIMARY KEY CHECK (route_id >= 0),
    pair TEXT NOT NULL UNIQUE,
    base TEXT NOT NULL REFERENCES airports(code),
    dest TEXT NOT NULL REFERENCES airports(code),
    scope TEXT NOT NULL CHECK (scope IN ('domestic','international')),
    country TEXT NOT NULL,
    aircraft TEXT NOT NULL,
    wide INTEGER NOT NULL CHECK (wide IN (0,1)),
    status TEXT NOT NULL,
    extra_json TEXT NOT NULL DEFAULT '{}'
);

CREATE TABLE operations (
    route_id INTEGER PRIMARY KEY REFERENCES routes(route_id),
    ground INTEGER,
    turn_min INTEGER,
    margin INTEGER,
    nonbase INTEGER NOT NULL CHECK (nonbase IN (0,1)),
    rotations_json TEXT NOT NULL DEFAULT '[]',
    extra_json TEXT NOT NULL DEFAULT '{}'
);

CREATE TABLE flights (
    flight TEXT PRIMARY KEY NOT NULL,
    route_id INTEGER NOT NULL REFERENCES routes(route_id),
    inbound INTEGER NOT NULL CHECK (inbound IN (0,1)),
    block_hhmm TEXT NOT NULL CHECK (length(block_hhmm) = 4),
    UNIQUE (route_id, inbound)
);

CREATE TABLE legs (
    flight TEXT NOT NULL REFERENCES flights(flight),
    seq INTEGER NOT NULL CHECK (seq >= 0),
    origin TEXT NOT NULL REFERENCES airports(code),
    destination TEXT NOT NULL REFERENCES airports(code),
    PRIMARY KEY (flight, seq)
);

CREATE TABLE variants (
    flight TEXT NOT NULL REFERENCES flights(flight),
    variant INTEGER NOT NULL CHECK (variant >= 0),
    base_offset INTEGER NOT NULL,
    PRIMARY KEY (flight, variant)
);

CREATE TABLE leg_times (
    flight TEXT NOT NULL,
    variant INTEGER NOT NULL,
    seq INTEGER NOT NULL,
    dep_local TEXT NOT NULL,
    arr_local TEXT NOT NULL,
    dep_beijing TEXT NOT NULL,
    arr_beijing TEXT NOT NULL,
    PRIMARY KEY (flight, variant, seq),
    FOREIGN KEY (flight, variant) REFERENCES variants(flight, variant),
    FOREIGN KEY (flight, seq) REFERENCES legs(flight, seq)
);

CREATE TABLE service_days (
    flight TEXT NOT NULL,
    local_day INTEGER NOT NULL,
    variant INTEGER NOT NULL,
    PRIMARY KEY (flight, local_day),
    FOREIGN KEY (flight, variant) REFERENCES variants(flight, variant)
);

CREATE TABLE airframes (
    aircraft_id INTEGER PRIMARY KEY CHECK (aircraft_id >= 0),
    tail TEXT NOT NULL UNIQUE,
    aircraft TEXT NOT NULL
);

CREATE TABLE assignments (
    aircraft_id INTEGER NOT NULL REFERENCES airframes(aircraft_id),
    seq INTEGER NOT NULL CHECK (seq >= 0),
    route_id INTEGER NOT NULL REFERENCES routes(route_id),
    base_day INTEGER NOT NULL,
    min_turn INTEGER,
    gap INTEGER,
    PRIMARY KEY (aircraft_id, seq),
    UNIQUE (route_id, base_day)
);

CREATE TABLE schedule_schema (
    version INTEGER PRIMARY KEY CHECK (version = 1)
);

INSERT INTO schedule_schema (version) VALUES (1);
