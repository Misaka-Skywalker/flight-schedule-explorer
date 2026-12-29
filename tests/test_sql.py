import sqlite3
import sys
import unittest
from contextlib import chdir, closing
from datetime import date
from pathlib import Path
from tempfile import TemporaryDirectory

import demo
from schedule_db import create_database, load_data


class TimetableDatabaseTests(unittest.TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.path = Path(tmp.name) / "demo #1% 中文.sqlite"
        self.data = demo.make_data(date(2030, 1, 1))

    def edit(self, sql):
        with closing(sqlite3.connect(self.path)) as db, db:
            db.execute(sql)

    def test_round_trip_with_extensions(self):
        self.data["custom"] = {"notes": ["example"]}
        self.data["routes"][0]["custom"] = True
        self.data["operations"]["DM101/102"]["custom"] = 1
        self.data["calendar"]["highAirports"] = ["QBB", "QAA"]
        self.data["calendar"]["geography"]["custom"] = "example"
        self.data["connections"]["DM101/102"] = {"partner": "Demo"}
        create_database(self.path, self.data)
        self.assertEqual(load_data(self.path), self.data)

    def test_without_translations(self):
        self.data.pop("en", None)
        create_database(self.path, self.data)
        self.assertEqual(load_data(self.path), self.data)

    def test_relational_edits_and_snapshot(self):
        create_database(self.path, self.data)
        self.edit("UPDATE airports SET label_en='Test City' WHERE code='QAA'")
        self.edit("UPDATE airframes SET tail='DM-Z99' WHERE tail='DM-A01'")
        before = self.path.read_bytes()
        result = load_data(self.path)
        self.assertEqual(self.path.read_bytes(), before)
        self.assertEqual(result["en"]["airports"]["QAA"], "Test City")
        self.assertEqual(result["calendar"]["airframes"][0][0], "DM-Z99")
        self.assertEqual(result["routes"][24]["via"], "QAA–QDD–QEE")
        self.assertEqual(result["calendar"]["flights"]["DM306"][0][3], -1)

    def test_missing_file_and_overwrite(self):
        with self.assertRaises(FileNotFoundError):
            load_data(self.path)
        self.assertFalse(self.path.exists())
        self.path.write_bytes(b"keep this")
        with self.assertRaises(FileExistsError):
            create_database(self.path, self.data)
        self.assertEqual(self.path.read_bytes(), b"keep this")

    @unittest.skipIf(sys.platform == "win32", "Windows filenames cannot contain colons")
    def test_memory_filename_creates_a_real_file(self):
        with chdir(self.path.parent):
            create_database(":memory:", self.data)
            self.assertEqual(load_data(":memory:"), self.data)
            with self.assertRaises(FileExistsError):
                create_database(":memory:", self.data)

    def test_missing_column(self):
        create_database(self.path, self.data)
        self.edit("ALTER TABLE season RENAME COLUMN extra_json TO wrong_name")
        with self.assertRaisesRegex(ValueError, "schema.sql"):
            load_data(self.path)

    def assert_bad_edit(self, statement):
        create_database(self.path, self.data)
        self.edit(statement)
        with self.assertRaises(ValueError):
            load_data(self.path)

    def test_missing_assignment(self):
        self.assert_bad_edit("DELETE FROM assignments WHERE route_id=0 AND base_day=14")

    def test_missing_return_day(self):
        self.assert_bad_edit("DELETE FROM service_days WHERE flight='DM306' AND local_day=15")

    def test_invalid_block_duration(self):
        self.assert_bad_edit("UPDATE flights SET block_hhmm='0160' WHERE flight='DM101'")

    def test_non_integer_local_day(self):
        self.assert_bad_edit("UPDATE service_days SET local_day=14.5 WHERE flight='DM101' AND local_day=14")

    def test_non_iso_epoch(self):
        self.assert_bad_edit("UPDATE season SET epoch=replace(epoch, '-', '')")

    def test_foreign_keys(self):
        create_database(self.path, self.data)
        self.edit("UPDATE legs SET origin='ZZZ' WHERE flight='DM101'")
        with self.assertRaisesRegex(ValueError, "Broken reference"):
            load_data(self.path)

    def test_missing_clock(self):
        create_database(self.path, self.data)
        self.edit("DELETE FROM leg_times WHERE flight='DM301' AND seq=1")
        with self.assertRaisesRegex(ValueError, "clock count"):
            load_data(self.path)

    def test_unknown_assignment_day(self):
        create_database(self.path, self.data)
        self.edit("UPDATE assignments SET base_day=900 WHERE aircraft_id=0 AND seq=0")
        with self.assertRaisesRegex(ValueError, "No scheduled flight"):
            load_data(self.path)

    def test_duplicate_day_rolls_back(self):
        v = self.data["calendar"]["flights"]["DM101"]
        v.append(v[0])
        with self.assertRaises((ValueError, sqlite3.IntegrityError)):
            create_database(self.path, self.data)
        self.assertFalse(self.path.exists())


if __name__ == "__main__":
    unittest.main()
