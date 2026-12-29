-- Flight Schedule Explorer v1 for MySQL 8.0.16 or later. Use an empty database.
-- Keep clock and JSON fields as text for the common timetable reader.
CREATE TABLE season (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    carrier TEXT NOT NULL,
    tail_prefix TEXT NOT NULL,
    epoch TEXT NOT NULL,
    standard_week TEXT NOT NULL,
    -- Optional metadata includes land outlines, station moves, bridges
    -- and extension fields. It never contains the core timetable.
    extra_json LONGTEXT NOT NULL DEFAULT ('{}'),
    calendar_json LONGTEXT NOT NULL DEFAULT ('{}'),
    geography_json LONGTEXT NOT NULL DEFAULT ('{}')
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE airports (
    code VARCHAR(3) PRIMARY KEY NOT NULL CHECK (CHAR_LENGTH(code) = 3),
    label TEXT NOT NULL,
    name TEXT,
    label_en TEXT,
    name_en TEXT,
    icao TEXT,  -- Set only for domestic airports.
    longitude DOUBLE NOT NULL CHECK (longitude BETWEEN -180 AND 180),
    latitude DOUBLE NOT NULL CHECK (latitude BETWEEN -90 AND 90),
    base_order INTEGER UNIQUE CHECK (base_order >= 0),
    high_order INTEGER UNIQUE CHECK (high_order >= 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE country_names (
    label VARCHAR(191) PRIMARY KEY NOT NULL,
    label_en TEXT NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE routes (
    route_id INTEGER PRIMARY KEY CHECK (route_id >= 0),
    pair VARCHAR(16) NOT NULL UNIQUE,
    base VARCHAR(3) NOT NULL,
    dest VARCHAR(3) NOT NULL,
    scope TEXT NOT NULL CHECK (scope IN ('domestic','international')),
    country TEXT NOT NULL,
    aircraft TEXT NOT NULL,
    wide INTEGER NOT NULL CHECK (wide IN (0,1)),
    status TEXT NOT NULL,
    extra_json LONGTEXT NOT NULL DEFAULT ('{}'),
    FOREIGN KEY (base) REFERENCES airports(code),
    FOREIGN KEY (dest) REFERENCES airports(code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE operations (
    route_id INTEGER PRIMARY KEY,
    ground INTEGER,
    turn_min INTEGER,
    margin INTEGER,
    nonbase INTEGER NOT NULL CHECK (nonbase IN (0,1)),
    rotations_json LONGTEXT NOT NULL DEFAULT ('[]'),
    extra_json LONGTEXT NOT NULL DEFAULT ('{}'),
    FOREIGN KEY (route_id) REFERENCES routes(route_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE flights (
    flight VARCHAR(8) PRIMARY KEY NOT NULL,
    route_id INTEGER NOT NULL,
    inbound INTEGER NOT NULL CHECK (inbound IN (0,1)),
    block_hhmm TEXT NOT NULL CHECK (CHAR_LENGTH(block_hhmm) = 4),
    UNIQUE (route_id, inbound),
    FOREIGN KEY (route_id) REFERENCES routes(route_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE legs (
    flight VARCHAR(8) NOT NULL,
    seq INTEGER NOT NULL CHECK (seq >= 0),
    origin VARCHAR(3) NOT NULL,
    destination VARCHAR(3) NOT NULL,
    PRIMARY KEY (flight, seq),
    FOREIGN KEY (flight) REFERENCES flights(flight),
    FOREIGN KEY (origin) REFERENCES airports(code),
    FOREIGN KEY (destination) REFERENCES airports(code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE variants (
    flight VARCHAR(8) NOT NULL,
    variant INTEGER NOT NULL CHECK (variant >= 0),
    base_offset INTEGER NOT NULL,
    PRIMARY KEY (flight, variant),
    FOREIGN KEY (flight) REFERENCES flights(flight)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE leg_times (
    flight VARCHAR(8) NOT NULL,
    variant INTEGER NOT NULL,
    seq INTEGER NOT NULL,
    dep_local TEXT NOT NULL,
    arr_local TEXT NOT NULL,
    dep_beijing TEXT NOT NULL,
    arr_beijing TEXT NOT NULL,
    PRIMARY KEY (flight, variant, seq),
    FOREIGN KEY (flight, variant) REFERENCES variants(flight, variant),
    FOREIGN KEY (flight, seq) REFERENCES legs(flight, seq)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE service_days (
    flight VARCHAR(8) NOT NULL,
    local_day INTEGER NOT NULL,
    variant INTEGER NOT NULL,
    PRIMARY KEY (flight, local_day),
    FOREIGN KEY (flight, variant) REFERENCES variants(flight, variant)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE airframes (
    aircraft_id INTEGER PRIMARY KEY CHECK (aircraft_id >= 0),
    tail VARCHAR(128) NOT NULL UNIQUE,
    aircraft TEXT NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE assignments (
    aircraft_id INTEGER NOT NULL,
    seq INTEGER NOT NULL CHECK (seq >= 0),
    route_id INTEGER NOT NULL,
    base_day INTEGER NOT NULL,
    min_turn INTEGER,
    gap INTEGER,
    PRIMARY KEY (aircraft_id, seq),
    UNIQUE (route_id, base_day),
    FOREIGN KEY (aircraft_id) REFERENCES airframes(aircraft_id),
    FOREIGN KEY (route_id) REFERENCES routes(route_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE schedule_schema (
    version INTEGER PRIMARY KEY CHECK (version = 1)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

INSERT INTO schedule_schema (version) VALUES (1);
