"""Local MusicBrainz gateway: one global rate limiter + shared on-disk cache.

Why: several curation scripts each keep their own ~1.2-1.8 s delay and their own
JSON cache. Running them together exceeds the MusicBrainz anonymous-IP budget
(~1 request/second) and causes 503 storms. This gateway serialises every upstream
call behind one token bucket and caches responses by URL, so N scripts share one
polite stream and repeated lookups never leave the machine.

Usage:
    python scripts/mb_gateway.py --port 8765 --rate 1.0
    # then run scripts with MB_BASE=http://127.0.0.1:8765/ws/2

Endpoints:
    /ws/2/...   proxied to https://musicbrainz.org/ws/2/...
    /_stats     counters (hits, misses, upstream calls, 503s, cache size)
    /_health    readiness

Cache: SQLite, keyed by full path+query, 30-day TTL, only successful bodies.
"""

from __future__ import annotations

import argparse
import json
import os
import sqlite3
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

UPSTREAM = "https://musicbrainz.org"
USER_AGENT = os.environ.get(
    "MB_USER_AGENT",
    "ShirOS/0.7.20 (personal classical library metadata lookup; local gateway)",
)
RETRY_STATUS = (429, 500, 502, 503, 504)


class Gateway:
    def __init__(self, rate: float, cache_path: Path, ttl_days: int, timeout: float) -> None:
        self.rate = max(0.2, rate)
        self.timeout = timeout
        self.ttl = ttl_days * 86400
        self.lock = threading.Lock()
        self.next_slot = time.monotonic()
        self.inflight: dict[str, threading.Event] = {}
        self.paused_until = 0.0
        self.harvest_mode = False
        self.stats = {"hits": 0, "misses": 0, "upstream": 0, "errors": 0,
                      "throttled": 0, "served": 0, "paused": 0}
        cache_path.parent.mkdir(parents=True, exist_ok=True)
        self.db = sqlite3.connect(cache_path, check_same_thread=False)
        self.db.execute(
            "CREATE TABLE IF NOT EXISTS cache (key TEXT PRIMARY KEY, status INTEGER, ctype TEXT, body BLOB, fetched_at REAL)"
        )
        self.db.commit()
        self.db_lock = threading.Lock()

    # ---------- cache ----------
    def cache_get(self, key: str) -> tuple[int, str, bytes] | None:
        with self.db_lock:
            row = self.db.execute(
                "SELECT status, ctype, body, fetched_at FROM cache WHERE key=?", (key,)
            ).fetchone()
        if not row:
            return None
        status, ctype, body, fetched_at = row
        if time.time() - fetched_at > self.ttl:
            return None
        return status, ctype, body

    def cache_put(self, key: str, status: int, ctype: str, body: bytes) -> None:
        with self.db_lock:
            self.db.execute(
                "INSERT OR REPLACE INTO cache VALUES (?,?,?,?,?)",
                (key, status, ctype, body, time.time()),
            )
            self.db.commit()

    def cache_size(self) -> int:
        with self.db_lock:
            return int(self.db.execute("SELECT count(*) FROM cache").fetchone()[0])

    # ---------- rate limit ----------
    def wait_turn(self) -> None:
        with self.lock:
            now = time.monotonic()
            slot = max(now, self.next_slot)
            self.next_slot = slot + 1.0 / self.rate
        delay = slot - time.monotonic()
        if delay > 0:
            self.stats["throttled"] += 1
            time.sleep(delay)

    def cooldown(self, seconds: float) -> None:
        with self.lock:
            self.next_slot = max(self.next_slot, time.monotonic() + seconds)

    # ---------- upstream ----------
    def fetch(self, key: str) -> tuple[int, str, bytes]:
        url = UPSTREAM + key
        headers = {"User-Agent": USER_AGENT, "Accept": "application/json"}
        last: tuple[int, str, bytes] = (502, "application/json", b'{"error":"upstream"}')
        for attempt in range(8):
            self.wait_turn()
            req = urllib.request.Request(url, headers=headers)
            self.stats["upstream"] += 1
            try:
                with urllib.request.urlopen(req, timeout=self.timeout) as resp:
                    body = resp.read()
                    ctype = resp.headers.get("Content-Type", "application/json")
                    return resp.status, ctype, body
            except urllib.error.HTTPError as exc:
                body = exc.read() or b""
                last = (exc.code, exc.headers.get("Content-Type", "application/json"), body)
                if exc.code in (404, 400):
                    return last
                if exc.code in RETRY_STATUS:
                    retry_after = exc.headers.get("Retry-After")
                    pause = float(retry_after) if retry_after and retry_after.isdigit() else 0.0
                    pause = max(pause, 5.0 * (attempt + 1))
                    pause = min(pause, 90.0)
                    self.cooldown(pause)
                    self.stats["errors"] += 1
                    log(f"upstream {exc.code}; global cooldown {pause:.0f}s (try {attempt + 1}/8)")
                    continue
                return last
            except Exception as exc:  # noqa: BLE001
                self.stats["errors"] += 1
                log(f"network error: {exc!r}; retry {attempt + 1}/5")
                self.cooldown(2.0 * (attempt + 1))
                continue
        return last

    # ---------- request path ----------
    def handle(self, raw_path: str, priority: bool = False) -> tuple[int, str, bytes, str]:
        key = raw_path or "/"
        cached = self.cache_get(key)
        if cached:
            self.stats["hits"] += 1
            self.stats["served"] += 1
            return cached[0], cached[1], cached[2], "HIT"

        if self.harvest_mode and not priority:
            self.stats["paused"] += 1
            return 503, "application/json", b'{"error":"harvest-mode"}', "BUSY"

        if time.time() < self.paused_until:
            self.stats["paused"] += 1
            return 503, "application/json", b'{"error":"gateway-paused"}', "PAUSED"

        with self.lock:
            event = self.inflight.get(key)
            if event is None:
                event = threading.Event()
                self.inflight[key] = event
                leader = True
            else:
                leader = False

        if not leader:
            event.wait(timeout=self.timeout + 60)
            cached = self.cache_get(key)
            if cached:
                self.stats["served"] += 1
                return cached[0], cached[1], cached[2], "COALESCED"
            self.stats["errors"] += 1
            return 502, "application/json", b'{"error":"coalesce-timeout"}', "MISS"

        try:
            self.stats["misses"] += 1
            status, ctype, body = self.fetch(key)
            if status == 200 and body:
                self.cache_put(key, status, ctype, body)
            self.stats["served"] += 1
            return status, ctype, body, "MISS"
        finally:
            with self.lock:
                self.inflight.pop(key, None)
            event.set()


LOG_LOCK = threading.Lock()
LOG_PATH: Path | None = None


def log(message: str) -> None:
    line = f"{time.strftime('%H:%M:%S')} {message}"
    with LOG_LOCK:
        print(line, flush=True)
        if LOG_PATH:
            with open(LOG_PATH, "a", encoding="utf-8") as fh:
                fh.write(line + "\n")


def make_handler(gw: Gateway):
    class Handler(BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"

        def log_message(self, fmt: str, *args) -> None:  # silence default stderr spam
            return

        def _send(self, status: int, ctype: str, body: bytes, cache_state: str = "-") -> None:
            self.send_response(status)
            self.send_header("Content-Type", ctype)
            self.send_header("Content-Length", str(len(body)))
            self.send_header("X-MB-Cache", cache_state)
            self.end_headers()
            try:
                self.wfile.write(body)
            except (BrokenPipeError, ConnectionResetError):
                pass

        def do_GET(self) -> None:  # noqa: N802
            path = self.path
            if path.startswith("/_health"):
                self._send(200, "application/json", b'{"ok":true,"rate":%s}' % str(gw.rate).encode())
                return
            if path.startswith("/_rate"):
                query = urllib.parse.parse_qs(urllib.parse.urlparse(path).query)
                try:
                    value = float(query.get("value", [""])[0])
                except ValueError:
                    value = -1.0
                if 0.1 <= value <= 5.0:
                    gw.rate = value
                    log(f"rate changed to {value}/s")
                    self._send(200, "application/json", json.dumps({"ok": True, "rate": gw.rate}).encode())
                else:
                    self._send(400, "application/json", b'{"error":"value must be 0.1-5.0"}')
                return
            if path.startswith("/_pause"):
                query = urllib.parse.parse_qs(urllib.parse.urlparse(path).query)
                try:
                    seconds = float(query.get("seconds", ["900"])[0])
                except ValueError:
                    seconds = 900.0
                seconds = max(0.0, min(seconds, 7200.0))
                gw.paused_until = time.time() + seconds
                log(f"paused for {seconds:.0f}s")
                self._send(200, "application/json",
                           json.dumps({"ok": True, "paused_seconds": seconds, "resume_at": gw.paused_until}).encode())
                return
            if path.startswith("/_resume"):
                gw.paused_until = 0.0
                log("resumed")
                self._send(200, "application/json", b'{"ok":true,"paused":false}')
                return
            if path.startswith("/_harvest"):
                query = urllib.parse.parse_qs(urllib.parse.urlparse(path).query)
                gw.harvest_mode = query.get("on", ["1"])[0] != "0"
                log(f"harvest_mode={gw.harvest_mode}")
                self._send(200, "application/json",
                           json.dumps({"ok": True, "harvest_mode": gw.harvest_mode}).encode())
                return
            if path.startswith("/_stats"):
                payload = dict(gw.stats)
                payload["cache_entries"] = gw.cache_size()
                payload["rate"] = gw.rate
                self._send(200, "application/json", json.dumps(payload).encode())
                return
            if not path.startswith("/ws/2/"):
                self._send(404, "application/json", b'{"error":"unsupported path"}')
                return
            status, ctype, body, state = gw.handle(path, priority=self.headers.get("X-MB-Priority") == "1")
            self._send(status, ctype, body, state)

    return Handler


def main() -> int:
    global LOG_PATH
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--host", default="127.0.0.1")
    ap.add_argument("--port", type=int, default=8765)
    ap.add_argument("--rate", type=float, default=0.8, help="upstream requests per second")
    ap.add_argument("--cache", default=str(Path(".local/mb-gateway/cache.sqlite")))
    ap.add_argument("--ttl-days", type=int, default=30)
    ap.add_argument("--timeout", type=float, default=30.0)
    ap.add_argument("--log", default=str(Path(".local/mb-gateway/gateway.log")))
    args = ap.parse_args()

    LOG_PATH = Path(args.log)
    LOG_PATH.parent.mkdir(parents=True, exist_ok=True)
    gw = Gateway(args.rate, Path(args.cache), args.ttl_days, args.timeout)
    server = ThreadingHTTPServer((args.host, args.port), make_handler(gw))
    log(f"gateway listening on http://{args.host}:{args.port}  rate={args.rate}/s  cache={args.cache}")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    return 0


if __name__ == "__main__":
    sys.exit(main())

