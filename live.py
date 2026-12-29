"""Run Flight Schedule Explorer on loopback without rebuilding the offline HTML."""

import argparse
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
    def do_GET(self):
        if self.headers.get("Host", "").lower() not in {
            f"{name}:{self.server.server_port}" for name in ("127.0.0.1", "localhost")
        }:
            return self.send_error(403)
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
    args = parser.parse_args()
    if not 0 <= args.port <= 65535:
        parser.error("Invalid port")
    try:
        feed = make_feed(args.db, args.refresh)
        with ThreadingHTTPServer(("127.0.0.1", args.port), Handler) as server:
            server.feed = feed
            print(f"http://127.0.0.1:{server.server_port}/", flush=True)
            server.serve_forever()
    except (ValueError, OSError) as error:
        parser.error(str(error))
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
