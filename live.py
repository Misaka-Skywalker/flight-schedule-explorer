"""Run Flight Schedule Explorer on loopback without rebuilding the offline HTML."""

import argparse
import json
import secrets
import fleet_plan
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit

import build
import remote_db
import schedule_db
from schedule_feed import ScheduleFeed


def make_feed(db=None, refresh=60):
    if db is None:
        remote_db.driver(remote_db.settings()[0])
        loader, files = remote_db.load_data, ()
    else:
        path = Path(db).absolute()
        if not path.is_file():
            raise ValueError("SQLite database not found")
        files = (path,)

        def loader():
            return schedule_db.load_data(path)
    script = (build.ROOT / "ui/live.js").read_text(encoding="utf-8")
    return ScheduleFeed(build.template(), script, loader, files=files, refresh=refresh)


class Handler(BaseHTTPRequestHandler):
    def valid_host(self):
        return self.headers.get("Host", "").lower() in {
            f"{name}:{self.server.server_port}" for name in ("127.0.0.1", "localhost")
        }

    def plan(self, change=None):
        try:
            doc = fleet_plan.snapshot(self.server.feed, self.server.plan_path, change)
        except fleet_plan.Conflict:
            return self.send_error(409)
        except ValueError:
            return self.send_error(400)
        except Exception:
            return self.send_error(503)
        body = json.dumps(dict(doc, token=self.server.token)).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("Cross-Origin-Resource-Policy", "same-origin")
        self.end_headers()
        self.wfile.write(body)

    def do_POST(self):
        if (not self.valid_host() or self.path != "/api/fleet/plan"
                or self.headers.get("Origin") != "http://" + self.headers["Host"]
                or self.headers.get("X-Plan-Token") != self.server.token
                or self.headers.get("Content-Type") != "application/json"):
            return self.send_error(403)
        try:
            size = int(self.headers.get("Content-Length", "0"))
            if not 0 < size <= 512000:
                return self.send_error(413)
            change = json.loads(self.rfile.read(size))
            if not isinstance(change, dict):
                return self.send_error(400)
        except ValueError:
            return self.send_error(400)
        self.plan(change)

    def do_GET(self):
        if not self.valid_host():
            return self.send_error(403)
        if self.path == "/api/fleet/plan":
            return self.plan()
        path = urlsplit(self.path).path
        if path == "/favicon.ico":
            self.send_response(204)
            self.end_headers()
            return
        if path not in ("/", "/index.html", "/api/schedule"):
            return self.send_error(404)
        self.server.feed.respond(self, api=path == "/api/schedule")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    source = parser.add_mutually_exclusive_group(required=True)
    source.add_argument("--db", type=Path, help="SQLite timetable")
    source.add_argument("--server", action="store_true", help="Read SCHEDULE_DATABASE_URL from the environment")
    parser.add_argument("--port", type=int, default=8765)
    parser.add_argument("--refresh", type=int, default=60, help="Polling interval in seconds (5 to 86400)")
    parser.add_argument("--plan-db", type=Path, help="Separate writable SQLite database for fleet targets")
    args = parser.parse_args()
    if not 0 <= args.port <= 65535:
        parser.error("Invalid port")
    try:
        feed = make_feed(args.db, args.refresh)
        with ThreadingHTTPServer(("127.0.0.1", args.port), Handler) as server:
            server.feed = feed
            server.token = secrets.token_urlsafe(32)
            server.plan_path = args.plan_db or (Path(str(args.db) + ".fleet.sqlite") if args.db else Path("fleet.sqlite"))
            if args.db and (server.plan_path.resolve() == args.db.resolve() or
                            server.plan_path.exists() and server.plan_path.samefile(args.db)):
                parser.error("Use separate timetable and fleet databases")
            print(f"http://127.0.0.1:{server.server_port}/", flush=True)
            server.serve_forever()
    except (ValueError, OSError) as error:
        parser.error(str(error))
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
