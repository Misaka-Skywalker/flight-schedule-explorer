import json
import re
import unittest
from datetime import date
from pathlib import Path
from tempfile import TemporaryDirectory

import build
import demo


class DemoTests(unittest.TestCase):
    def setUp(self):
        self.data = demo.make_data(date(2030, 1, 1))

    def test_embedded_round_trip(self):
        self.data["airports"]["QAA"] = "</script> & text"
        html = build.render(self.data)
        self.assertNotIn("</script> & text", html)
        self.assertNotRegex(html, r"__(?:ATLAS|SIM|NETWORK|LANG)_\w+__")
        payload = re.search(r'<script id="payload" type="application/json">(.*?)</script>', html)
        self.assertEqual(json.loads(payload[1]), self.data)
        self.assertEqual(self.data["calendar"]["standardWeek"], "2029-12-31")

    def test_incomplete_path(self):
        self.data["routes"][0]["via"] += "–QCC"
        with self.assertRaisesRegex(ValueError, "clock count"):
            build.render(self.data)

    def test_duplicate_assignment(self):
        flights = self.data["calendar"]["airframes"][0][2]
        flights.extend(flights[:4])
        with self.assertRaisesRegex(ValueError, "duplicate assignment"):
            build.render(self.data)

    def test_missing_station(self):
        del self.data["calendar"]["geography"]["coordinates"]["QAA"]
        with self.assertRaisesRegex(ValueError, "airport"):
            build.render(self.data)

    def test_invalid_carrier(self):
        self.data["carrier"] = '<script>'
        with self.assertRaisesRegex(ValueError, "carrier"):
            build.render(self.data)

    def test_nested_assignment(self):
        calendar = self.data["calendar"]
        trips = calendar["airframes"][0][2]
        outer, day, _, _, inner, start = trips[:6]
        del trips[4:8]
        calendar["bridges"] = [[outer, day, inner, start, 60, 60, 60]]
        build.check(self.data)
        calendar["bridges"][0][1] = 999
        with self.assertRaisesRegex(ValueError, "nested assignment"):
            build.check(self.data)

    def test_write_separate_page(self):
        with TemporaryDirectory() as tmp:
            source = Path(tmp) / "source"
            page = Path(tmp) / "index.html"
            source.write_bytes(b"source")
            page.hardlink_to(source)
            build.write_page(page, "hello")
            self.assertEqual(source.read_bytes(), b"source")
            self.assertEqual(page.read_bytes(), b"hello")

    def test_refuse_misnamed_database(self):
        with TemporaryDirectory() as tmp:
            page = Path(tmp) / "index.html"
            header = b"SQLite format 3\0"
            page.write_bytes(header)
            with self.assertRaisesRegex(ValueError, "SQLite"):
                build.write_page(page, "hello")
            self.assertEqual(page.read_bytes(), header)


if __name__ == "__main__":
    unittest.main()
