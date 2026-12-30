"""Store targets independently of replaceable, read-only timetable sources."""
from collections import Counter
from contextlib import closing
import hashlib
import json
import sqlite3


class Conflict(Exception):
    pass


def snapshot(feed, path, change=None):
    with closing(sqlite3.connect(path, timeout=10)) as db, db:
        db.execute("BEGIN IMMEDIATE" if change is not None else "BEGIN")
        data = json.loads(feed.snapshot()[1])
        counts = Counter(ac for _, ac, _ in data["calendar"]["airframes"])
        scope = json.dumps([data["carrier"], data["tailPrefix"]])
        db.execute("CREATE TABLE IF NOT EXISTS fleet_targets(scope TEXT PRIMARY KEY, targets TEXT NOT NULL)")
        row = db.execute("SELECT targets FROM fleet_targets WHERE scope=?", (scope,)).fetchone()
        targets = json.loads(row[0]) if row else {}

        def document():
            doc = dict(active=counts, targets={k: targets.get(k, n) for k, n in counts.items()},
                       saved=bool(targets), refresh=feed.refresh)
            doc["revision"] = hashlib.sha256(json.dumps([scope, doc], sort_keys=True).encode()).hexdigest()
            return doc

        if change is not None:
            if change.get("revision") != document()["revision"]:
                raise Conflict
            updated = change.get("targets")
            if (not isinstance(updated, dict) or updated.keys() != counts.keys()
                    or any(type(n) is not int or not 0 <= n <= 999999 for n in updated.values())):
                raise ValueError("Invalid targets")
            targets.update(updated)
            db.execute("INSERT INTO fleet_targets VALUES(?,?) ON CONFLICT(scope) DO UPDATE SET targets=excluded.targets",
                       (scope, json.dumps(targets, sort_keys=True)))
        return document()
