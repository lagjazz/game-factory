"""gf web-serve: a browser game's dist for playing on this machine or the LAN.

Every answer says "no-cache", so after a rebuild the browser plays the new game, not an old copy. And the game posts
its stall reports to /__perf (kits/web/core/perf.js): frames that took too long and what changed in them, the
graphics card, the load times. They are appended to PROJECT/perf.log, one JSON line each, so a stall on another
computer can be read here.
"""
from __future__ import annotations

import functools
import json
import time
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

MAX_REPORT = 256 * 1024  # bytes one report may have
MAX_LOG = 8 * 1024 * 1024  # perf.log is started afresh past this


class Handler(SimpleHTTPRequestHandler):
    log_file: Path

    def end_headers(self) -> None:
        self.send_header("Cache-Control", "no-cache")
        super().end_headers()

    def do_POST(self) -> None:  # noqa: N802 (http.server's name)
        if self.path.split("?")[0] != "/__perf":
            self.send_error(404)
            return
        size = int(self.headers.get("Content-Length") or 0)
        if size > MAX_REPORT:
            # taken off the wire first, or the sender may see a broken pipe instead of the answer
            left = min(size, 40 * MAX_REPORT)
            while left > 0 and (got := self.rfile.read(min(left, 65536))):
                left -= len(got)
            self.send_error(413)
            return
        try:
            report = json.loads(self.rfile.read(size))
        except (ValueError, UnicodeDecodeError):
            self.send_error(400)
            return
        line = json.dumps({"at": time.strftime("%Y-%m-%d %H:%M:%S"), "from": self.client_address[0], "report": report})
        if self.log_file.exists() and self.log_file.stat().st_size > MAX_LOG:
            self.log_file.replace(self.log_file.with_suffix(".log.old"))
        with self.log_file.open("a", encoding="utf-8") as f:
            f.write(line + "\n")
        self.send_response(204)
        self.end_headers()

    def log_message(self, fmt: str, *args) -> None:  # only the reports and errors, not every file
        if "/__perf" in str(args[0] if args else "") or (len(args) > 1 and str(args[1]).startswith(("4", "5"))):
            super().log_message(fmt, *args)


def make_server(project: Path, host: str, port: int) -> ThreadingHTTPServer:
    handler = functools.partial(Handler, directory=str(project / "dist"))
    Handler.log_file = project / "perf.log"
    return ThreadingHTTPServer((host, port), handler)
