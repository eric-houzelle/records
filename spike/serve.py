"""Local server for the listening page: static files + ratings persistence.

    python serve.py            # http://127.0.0.1:8765
"""
import json
import sys
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent
RATINGS = ROOT / "ratings.json"


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *a, **kw):
        super().__init__(*a, directory=str(ROOT), **kw)

    def log_message(self, fmt, *args):  # quiet
        pass

    def do_GET(self):
        if self.path in ("/", "/index.html"):
            self.path = "/mixer.html"
        if self.path == "/ratings":
            return self._json(json.loads(RATINGS.read_text()) if RATINGS.exists() else {})
        # Only the page and the audio outputs are served.
        if not (self.path.startswith("/out/") or self.path == "/mixer.html"):
            self.send_error(404)
            return
        return super().do_GET()

    def do_POST(self):
        if self.path != "/ratings":
            self.send_error(404)
            return
        n = int(self.headers.get("Content-Length", 0))
        if n > 5_000_000:
            self.send_error(413)
            return
        data = json.loads(self.rfile.read(n))
        tmp = RATINGS.with_suffix(".tmp")
        tmp.write_text(json.dumps(data, indent=1, ensure_ascii=False))
        tmp.replace(RATINGS)
        self._json({"ok": True})

    def _json(self, obj):
        body = json.dumps(obj, ensure_ascii=False).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)


if __name__ == "__main__":
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8765
    print(f"http://127.0.0.1:{port}", flush=True)
    ThreadingHTTPServer(("127.0.0.1", port), Handler).serve_forever()
