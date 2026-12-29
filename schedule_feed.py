"""Serve a static application shell and validated, conditional JSON snapshots."""

import hashlib
import json
from pathlib import Path
from threading import Lock
from time import monotonic


def file_version(paths):
    # SQLite commits can live in a WAL. Replacements can preserve size and mtime.
    def stamp(path):
        stat = path.stat()
        return stat.st_dev, stat.st_ino, stat.st_size, stat.st_mtime_ns, stat.st_ctime_ns

    result = []
    for path in paths:
        result.append(stamp(path))
        try:
            result.append(stamp(Path(str(path) + "-wal")))
        except FileNotFoundError:
            result.append(None)
    return tuple(result)


class ScheduleFeed:
    def __init__(self, page, script, load, *, files=(), refresh=60):
        if not 5 <= refresh <= 86400:
            raise ValueError("Refresh interval must be between 5 and 86400 seconds")
        self.page = page.replace("</head>", f"<script>{script}</script></head>", 1).encode()
        self.load = load
        self.files = files
        self.refresh = refresh
        self.lock = Lock()
        self.current = self.version = None
        self.updated = 0

    def snapshot(self, conditional=False):
        # Share one load between concurrent readers. Only cache polling requests
        # briefly for server databases, since they lack a portable change counter.
        requested = monotonic()
        with self.lock:
            before = file_version(self.files) if self.files else None
            if self.current:
                if self.files and before == self.version:
                    return self.current
                if not self.files and requested - self.updated < (1 if conditional else 0):
                    return self.current
            data = self.load()
            if self.files and file_version(self.files) != before:
                # A replacement or concurrent commit may span two source files.
                before = file_version(self.files)
                data = self.load()
                if file_version(self.files) != before:
                    raise RuntimeError("Timetable changed during load")
            body = json.dumps(data, ensure_ascii=False, allow_nan=False, separators=(",", ":")).encode()
            tag = '"' + hashlib.sha256(body).hexdigest() + '"'
            self.current = (tag, body)
            self.version = before
            self.updated = monotonic()
            return self.current

    def respond(self, handler, *, api):
        status, tag = 200, None
        if api:
            mime = "application/json; charset=utf-8"
            previous = handler.headers.get("If-None-Match")
            try:
                tag, body = self.snapshot(conditional=bool(previous))
                if previous == tag:
                    status, body = 304, b""
            except Exception as error:
                # Driver errors may contain connection details. Do not echo them.
                handler.log_error("Schedule read failed (%s)", type(error).__name__)
                status, body = 503, b'{"error":"Schedule unavailable"}'
        else:
            mime, body = "text/html; charset=utf-8", self.page
        handler.send_response(status)
        handler.send_header("Content-Type", mime)
        if status != 304:
            handler.send_header("Content-Length", str(len(body)))
        handler.send_header("Cache-Control", "private, no-store")
        handler.send_header("X-Content-Type-Options", "nosniff")
        handler.send_header("Cross-Origin-Resource-Policy", "same-origin")
        handler.send_header("Content-Security-Policy", "default-src 'self'; style-src 'self' 'unsafe-inline'; "
                            "script-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; "
                            "object-src 'none'; base-uri 'none'")
        if tag:
            handler.send_header("ETag", tag)
            handler.send_header("X-Schedule-Version", tag)
        handler.send_header("X-Refresh-Seconds", str(self.refresh))
        handler.end_headers()
        if body:
            handler.wfile.write(body)
