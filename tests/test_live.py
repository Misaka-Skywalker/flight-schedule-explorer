import io
import json
import os
from pathlib import Path
import sqlite3
import tempfile
import unittest
from contextlib import closing
from unittest.mock import ANY, MagicMock, Mock, patch

import demo
import live
import fleet_plan
import remote_db
import schedule_db
from schedule_feed import ScheduleFeed


def request(feed, previous=None):
    handler = Mock(headers={"If-None-Match": previous}, wfile=io.BytesIO())
    feed.respond(handler, api=True)
    status = handler.send_response.call_args.args[0]
    headers = dict(call.args for call in handler.send_header.call_args_list)
    return status, headers, handler.wfile.getvalue()


class LiveTests(unittest.TestCase):
    def test_plan_tracks_source_without_writing_it(self):
        with tempfile.TemporaryDirectory() as tmp:
            source = Path(tmp) / "source.sqlite"
            plans = Path(tmp) / "plans.sqlite"
            schedule_db.create_database(source, demo.make_data())
            feed = live.make_feed(source)
            before = source.read_bytes()
            initial = fleet_plan.snapshot(feed, plans)
            for invalid in [-1, True, 1.2, 1000000]:
                with self.assertRaises(ValueError):
                    fleet_plan.snapshot(feed, plans, dict(initial, targets={**initial["targets"], "32N": invalid}))
            initial["targets"]["32N"] = 0
            saved = fleet_plan.snapshot(feed, plans, initial)
            self.assertEqual(source.read_bytes(), before)
            with self.assertRaises(fleet_plan.Conflict):
                fleet_plan.snapshot(feed, plans, initial)
            with closing(sqlite3.connect(source)) as db, db:
                db.execute("INSERT INTO airframes SELECT max(aircraft_id)+1,'DM-EXTRA','32N' FROM airframes")
            updated = fleet_plan.snapshot(feed, plans)
            self.assertEqual(updated["active"]["32N"], initial["active"]["32N"] + 1)
            self.assertEqual(updated["targets"]["32N"], 0)
            with self.assertRaises(fleet_plan.Conflict):
                fleet_plan.snapshot(feed, plans, saved)

    def test_sqlite_wal_and_atomic_replacement(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "timetable.sqlite"
            data = demo.make_data()
            schedule_db.create_database(path, data)
            feed = live.make_feed(path, 5)
            self.assertIn(b"startLiveSchedule", feed.page)
            self.assertNotIn(b"Cloud Bay", feed.page)
            with closing(sqlite3.connect(path)) as db:
                db.execute("PRAGMA journal_mode=WAL")
                status, headers, body = request(feed)
                self.assertEqual((status, json.loads(body)), (200, data))
                tag = headers["ETag"]
                self.assertEqual(headers["X-Refresh-Seconds"], "5")
                self.assertEqual(request(feed, tag), (304, ANY, b""))
                db.execute("UPDATE airports SET label_en='Harbor' WHERE code='QAA'")
                self.assertEqual(request(feed, tag)[0], 304)
                db.commit()
                status, headers, body = request(feed, tag)
                self.assertEqual(status, 200)
                self.assertNotEqual(headers["ETag"], tag)
                self.assertEqual(json.loads(body)["en"]["airports"]["QAA"], "Harbor")
            other = path.with_name("other.sqlite")
            schedule_db.create_database(other, data)
            other.replace(path)
            self.assertEqual(request(feed)[1]["ETag"], tag)

    def test_failed_read_is_not_served_as_success(self):
        loader = Mock(side_effect=[{"version": 1}, ValueError("sensitive detail"), {"version": 2}])
        feed = ScheduleFeed("", "", loader)
        self.assertEqual(request(feed)[0], 200)
        status, headers, body = request(feed)
        self.assertEqual(status, 503)
        self.assertNotIn("ETag", headers)
        self.assertNotIn(b"sensitive", body)
        self.assertEqual(json.loads(request(feed)[2]), {"version": 2})

    @patch.dict(os.environ, {}, clear=True)
    def test_server_settings(self):
        for scheme in ("mysql", "postgresql"):
            os.environ["SCHEDULE_DATABASE_URL"] = scheme + "://reader:p%40ss@db.example/season"
            engine, options = remote_db.settings()
            self.assertEqual(engine, scheme)
            if scheme == "mysql":
                self.assertEqual(options["password"], b"p@ss")
                self.assertTrue(options["ssl_verify_identity"])
            else:
                self.assertEqual(options["password"], "p@ss")
                self.assertEqual(options["sslmode"], "verify-full")

    @patch.dict(os.environ, {}, clear=True)
    def test_reject_unknown_options_without_echoing_credentials(self):
        for url in ("", "mysql://u:secret@host/db?x=y", "invalid://u:secret@host/db",
                    "postgresql://u:secret@host:bad/db"):
            os.environ["SCHEDULE_DATABASE_URL"] = url
            with self.assertRaises(remote_db.ConfigurationError) as error:
                remote_db.settings()
            self.assertNotIn("secret", str(error.exception))

    def test_read_only_transactions(self):
        for engine in ("mysql", "postgresql"):
            driver = MagicMock()
            connection = driver.connect.return_value
            cursor = connection.cursor.return_value.__enter__.return_value
            cursor.__iter__ = lambda self: iter([(1,)])
            with patch.object(remote_db, "settings", return_value=(engine, {})), \
                 patch.object(remote_db, "driver", return_value=driver), remote_db.transaction():
                statements = [call.args[0] for call in cursor.execute.call_args_list]
                self.assertIn("READ ONLY", " ".join(statements))
                self.assertIn("REPEATABLE READ", " ".join(statements))
            connection.rollback.assert_called_once()
            connection.commit.assert_not_called()
            connection.close.assert_called_once()

    def test_invalid_refresh_interval(self):
        for invalid in (0, 4, 86401):
            with self.assertRaises(ValueError):
                ScheduleFeed("", "", Mock(), refresh=invalid)


if __name__ == "__main__":
    unittest.main()
