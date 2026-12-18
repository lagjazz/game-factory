"""gf web-serve: the game's files, no stale copies, and the browser's stall reports written to the project."""
from __future__ import annotations

import json
import threading
import urllib.request

import pytest

from factory.workers import web_serve


@pytest.fixture()
def served(tmp_path):
    dist = tmp_path / "dist"
    dist.mkdir()
    (dist / "index.html").write_text("<html>hi</html>")
    server = web_serve.make_server(tmp_path, "127.0.0.1", 0)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    yield tmp_path, f"http://127.0.0.1:{server.server_address[1]}"
    server.shutdown()


def post(url, body: bytes):
    req = urllib.request.Request(url, data=body, method="POST", headers={"Content-Type": "application/json"})
    try:
        return urllib.request.urlopen(req).status
    except urllib.error.HTTPError as e:
        return e.code


def test_files_come_fresh(served):
    _, url = served
    r = urllib.request.urlopen(url + "/")
    assert r.read() == b"<html>hi</html>"
    assert r.headers["Cache-Control"] == "no-cache"  # a rebuilt game is the one played, not the browser's old copy


def test_a_stall_report_lands_in_perf_log(served):
    project, url = served
    assert post(url + "/__perf", json.dumps({"ua": "Win", "long": [[1.2, 900]]}).encode()) == 204
    line = json.loads((project / "perf.log").read_text().splitlines()[-1])
    assert line["report"]["long"] == [[1.2, 900]] and line["from"] == "127.0.0.1" and "at" in line


def test_bad_or_huge_reports_are_refused(served):
    project, url = served
    assert post(url + "/__perf", b"not json") == 400
    assert post(url + "/__perf", b"[" + b"1," * 300_000 + b"1]") == 413
    assert post(url + "/elsewhere", b"{}") == 404
    assert not (project / "perf.log").exists()
