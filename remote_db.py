"""Read a server timetable, or explicitly populate an empty exchange schema."""

import argparse
from contextlib import closing, contextmanager
import json
import os
from pathlib import Path
from urllib.parse import unquote, urlsplit

if __package__:
    from . import schedule_db
else:
    import schedule_db


class ConfigurationError(ValueError):
    """Safe to display. Never include a connection string or driver exception."""


def settings():
    try:
        url = urlsplit(os.environ.get("SCHEDULE_DATABASE_URL", ""))
        if (url.scheme not in ("mysql", "postgresql") or not url.hostname or not url.username
                or not url.path.startswith("/") or not url.path[1:] or "/" in url.path[1:]
                or url.query or url.fragment or url.port == 0):
            raise ValueError
        mysql = url.scheme == "mysql"
        options = dict(host=url.hostname, port=url.port or (3306 if mysql else 5432),
                       user=unquote(url.username), password=unquote(url.password or ""),
                       connect_timeout=8)
        database = unquote(url.path[1:])
        if any(c in database for c in ("/", "=", "\x00")):
            raise ValueError
    except ValueError:
        raise ConfigurationError("Set SCHEDULE_DATABASE_URL to a MySQL or PostgreSQL URL (see SQL.en.md).") from None
    ca = os.environ.get("SCHEDULE_CA_FILE") or None
    tls = ca is not None or url.hostname not in ("localhost", "127.0.0.1", "::1")
    if mysql:
        options.update(database=database, charset="utf8mb4", read_timeout=60, write_timeout=60,
                       ssl_disabled=not tls, ssl_verify_identity=tls, ssl_verify_cert=tls, ssl_ca=ca)
        options["password"] = options["password"].encode("utf-8")
    else:
        options.update(dbname=database, sslmode="verify-full" if tls else "disable",
                       options="-c statement_timeout=60000")
        if tls:
            options["sslrootcert"] = ca or "system"
    return url.scheme, options


def driver(engine):
    try:
        if engine == "mysql":
            import pymysql as module
        else:
            import psycopg as module
        return module
    except ImportError:
        raise ConfigurationError("Install the database driver with pip install -r requirements-live.txt.") from None


class Tables:
    """Use DB-API cursors with the existing schema reader and parameterized writer."""

    def __init__(self, cursor):
        self.cursor = cursor

    def execute(self, sql, values=None):
        self.cursor.execute(sql.replace("?", "%s"), values)
        return self.cursor

    def executemany(self, sql, rows):
        self.cursor.executemany(sql.replace("?", "%s"), list(rows))


@contextmanager
def transaction(*, writable=False):
    engine, options = settings()
    with closing(driver(engine).connect(**options)) as connection:
        with connection.cursor() as cursor:
            if engine == "mysql":
                cursor.execute("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ")
                cursor.execute("START TRANSACTION" if writable else
                               "START TRANSACTION WITH CONSISTENT SNAPSHOT, READ ONLY")
            else:
                cursor.execute("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ" +
                               ("" if writable else " READ ONLY"))
            cursor.execute("SELECT version FROM schedule_schema")
            if list(cursor) != [(1,)]:
                raise ValueError("Expected exchange schema v1")
            yield Tables(cursor)
        if writable:
            connection.commit()
        else:
            connection.rollback()


def load_data():
    with transaction() as db:
        return schedule_db.read_tables(db)


def populate(data):
    """Only the separate initialization command can open a write transaction."""
    schedule_db.check(data)
    with transaction(writable=True) as db:
        for name in ("season", "airports", "country_names", "routes", "operations", "flights",
                     "legs", "variants", "leg_times", "service_days", "airframes", "assignments"):
            if db.execute(f"SELECT 1 FROM {name} LIMIT 1").fetchone() is not None:
                raise ValueError("Refusing to populate a nonempty database")
        schedule_db._insert(db, data)
        schedule_db.read_tables(db)


def main():
    parser = argparse.ArgumentParser(description="Load one timetable into pre-created empty tables")
    source = parser.add_mutually_exclusive_group(required=True)
    source.add_argument("--demo", action="store_true")
    source.add_argument("--db", type=Path, help="Source SQLite database")
    source.add_argument("--data", type=Path, help="Source JSON file")
    args = parser.parse_args()
    try:
        if args.demo:
            data = schedule_db.demo.make_data()
        elif args.db:
            data = schedule_db.load_data(args.db)
        else:
            data = json.loads(args.data.read_text(encoding="utf-8"))
        populate(data)
    except ConfigurationError as exc:
        parser.error(str(exc))
    except Exception as exc:
        parser.error(f"Import failed ({type(exc).__name__}). Check the source, permissions and empty v1 schema.")
    print("Timetable loaded.")


if __name__ == "__main__":
    main()
