#!/usr/bin/env python3
"""Small backend for the hosted Impact Pathway Editor.

It serves the editor (the same single HTML file as the release) and forwards chat
requests to one OpenAI-compatible inference provider, adding the API key on the
server, so that users can use the assistant without a key of their own.

    GET  /                      the editor
    GET  /api/config            tells the editor that a provided model is available
    GET  /api/v1/models         the models users may choose
    POST /api/v1/chat/completions   forwarded to LLM_BASE_URL/chat/completions
    GET  /healthz               liveness check

Only the standard library is used. Configuration via environment variables
(see README.md, section "Hosting with the provided assistant").
"""
import collections
import json
import os
import sys
import threading
import time
import urllib.error
import urllib.request
import socketserver
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlsplit


def env(name, default=""):
    return os.environ.get(name, default).strip()


def env_int(name, default):
    try:
        return int(env(name, str(default)))
    except ValueError:
        sys.exit(f"{name} must be a number")


PORT = env_int("PORT", 8080)
HTML_PATH = env("EDITOR_HTML", os.path.join(os.path.dirname(os.path.abspath(__file__)), "index.html"))
BASE_URL = env("LLM_BASE_URL").rstrip("/")
API_KEY = env("LLM_API_KEY")
MODELS = [m.strip() for m in env("LLM_MODELS").split(",") if m.strip()]
DEFAULT_MODEL = env("LLM_DEFAULT_MODEL")
LABEL = env("LLM_LABEL", "Provided by this site (no key needed)")
NOTE = env("LLM_NOTE", "The requests go through this site's server to its inference provider.")
TOOLS = env("LLM_TOOLS", "true").lower() not in ("0", "false", "no", "off")
MAX_TOKENS = env_int("LLM_MAX_TOKENS", 16384)
MAX_BODY = env_int("MAX_REQUEST_BYTES", 2_000_000)
TIMEOUT = env_int("LLM_TIMEOUT", 300)
PER_MINUTE = env_int("RATE_LIMIT_PER_MINUTE", 20)
PER_DAY = env_int("RATE_LIMIT_PER_DAY", 500)
TRUST_PROXY = env("TRUST_PROXY", "false").lower() in ("1", "true", "yes", "on")

ENABLED = bool(BASE_URL)


def log(*args):
    print(time.strftime("%Y-%m-%dT%H:%M:%S"), *args, file=sys.stderr, flush=True)


def upstream(path, data=None):
    headers = {"Content-Type": "application/json", "Accept": "application/json, text/event-stream"}
    if API_KEY:
        headers["Authorization"] = "Bearer " + API_KEY
    req = urllib.request.Request(BASE_URL + path, data=data, headers=headers, method="POST" if data else "GET")
    return urllib.request.urlopen(req, timeout=TIMEOUT)


def load_models():
    """Use LLM_MODELS if set, otherwise ask the provider once at start-up."""
    global MODELS, DEFAULT_MODEL
    if ENABLED and not MODELS:
        try:
            with upstream("/models") as r:
                j = json.load(r)
            MODELS = sorted(m["id"] for m in j.get("data", []) if m.get("id"))
        except Exception as e:  # noqa: BLE001 - report and continue without a list
            log("could not load the model list from the provider:", e)
    if not DEFAULT_MODEL and MODELS:
        DEFAULT_MODEL = MODELS[0]
    if ENABLED and not DEFAULT_MODEL:
        sys.exit("No model available: set LLM_MODELS or LLM_DEFAULT_MODEL")
    if DEFAULT_MODEL and DEFAULT_MODEL not in MODELS:
        MODELS.insert(0, DEFAULT_MODEL)


class RateLimiter:
    def __init__(self):
        self.lock = threading.Lock()
        self.hits = collections.defaultdict(collections.deque)

    def check(self, client):
        """Return None if allowed, otherwise the number of seconds to wait."""
        now = time.time()
        with self.lock:
            q = self.hits[client]
            while q and q[0] < now - 86400:
                q.popleft()
            recent = sum(1 for t in q if t > now - 60)
            if PER_MINUTE and recent >= PER_MINUTE:
                return 60
            if PER_DAY and len(q) >= PER_DAY:
                return int(q[0] + 86400 - now) + 1
            q.append(now)
            if len(self.hits) > 10000:  # forget idle clients
                for k in [k for k, v in self.hits.items() if not v or v[-1] < now - 86400]:
                    del self.hits[k]
            return None


limiter = RateLimiter()


class Handler(BaseHTTPRequestHandler):
    server_version = "impact-pathway-editor"
    sys_version = ""

    def log_message(self, fmt, *args):  # no request bodies, only the request line
        log(self.client(), fmt % args)

    def client(self):
        if TRUST_PROXY:
            fwd = self.headers.get("X-Forwarded-For", "")
            if fwd:
                return fwd.split(",")[0].strip()
        return self.client_address[0]

    def send(self, status, body, ctype="application/json", extra=None):
        data = body if isinstance(body, bytes) else (json.dumps(body) if ctype == "application/json" else body).encode()
        self.send_response(status)
        self.send_header("Content-Type", ctype + ("; charset=utf-8" if not ctype.endswith("json") else ""))
        self.send_header("Content-Length", str(len(data)))
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        for k, v in (extra or {}).items():
            self.send_header(k, v)
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(data)

    def error(self, status, message, extra=None):
        self.send(status, {"error": {"message": message}}, extra=extra)

    # ---------- GET ----------
    def do_GET(self):
        path = urlsplit(self.path).path
        if path in ("/", "/index.html"):
            try:
                with open(HTML_PATH, "rb") as f:
                    html = f.read()
            except OSError:
                return self.send(500, "Editor file not found: " + HTML_PATH, "text/plain")
            return self.send(200, html, "text/html", {"Cache-Control": "no-cache"})
        if path == "/api/config":
            provided = {"label": LABEL, "note": NOTE, "models": MODELS, "defaultModel": DEFAULT_MODEL, "tools": TOOLS} if ENABLED else None
            return self.send(200, {"provided": provided}, extra={"Cache-Control": "no-store"})
        if path == "/api/v1/models" and ENABLED:
            return self.send(200, {"object": "list", "data": [{"id": m, "object": "model"} for m in MODELS]})
        if path == "/healthz":
            return self.send(200, "ok", "text/plain")
        self.error(404, "Not found")

    do_HEAD = do_GET

    # ---------- POST ----------
    def same_origin(self):
        origin = self.headers.get("Origin")
        if not origin:
            return True  # not a browser request; the rate limit still applies
        host = (self.headers.get("X-Forwarded-Host") if TRUST_PROXY else None) or self.headers.get("Host", "")
        return urlsplit(origin).netloc == host.split(",")[0].strip()

    def do_POST(self):
        if urlsplit(self.path).path != "/api/v1/chat/completions" or not ENABLED:
            return self.error(404, "Not found")
        if not self.same_origin():
            return self.error(403, "Requests are only accepted from this site.")
        try:
            length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            length = -1
        if length <= 0 or length > MAX_BODY:
            return self.error(413 if length > MAX_BODY else 400, "Request body missing or too large.")
        try:
            body = json.loads(self.rfile.read(length))
            assert isinstance(body, dict) and isinstance(body.get("messages"), list)
        except Exception:  # noqa: BLE001
            return self.error(400, "Invalid request body.")
        wait = limiter.check(self.client())
        if wait:
            return self.error(429, f"Too many requests. Please try again in {wait} seconds, or use your own key or the copy & paste mode.", {"Retry-After": str(wait)})

        model = body.get("model") or DEFAULT_MODEL
        if model not in MODELS:
            return self.error(400, f"Model {model!r} is not offered here. Available: {', '.join(MODELS)}")
        body["model"] = model
        body["n"] = 1
        if not TOOLS:
            body.pop("tools", None)
            body.pop("tool_choice", None)
        for k in ("max_tokens", "max_completion_tokens"):
            if k in body:
                try:
                    body[k] = max(1, min(int(body[k]), MAX_TOKENS))
                except (TypeError, ValueError):
                    body[k] = MAX_TOKENS
        if "max_tokens" not in body and "max_completion_tokens" not in body:
            body["max_tokens"] = MAX_TOKENS

        try:
            r = upstream("/chat/completions", json.dumps(body).encode())
        except urllib.error.HTTPError as e:
            detail = e.read()[:2000]
            log("provider error", e.code, detail[:300])
            status = e.code if e.code in (400, 404, 413, 422, 429) else 502
            return self.send(status, detail or json.dumps({"error": {"message": f"Provider error {e.code}"}}).encode(),
                             e.headers.get("Content-Type", "application/json").split(";")[0])
        except Exception as e:  # noqa: BLE001
            log("provider unreachable:", e)
            return self.error(502, "The inference provider could not be reached. Please try again later.")

        with r:
            self.send_response(r.status)
            self.send_header("Content-Type", r.headers.get("Content-Type", "application/json"))
            self.send_header("Cache-Control", "no-cache")
            self.send_header("X-Accel-Buffering", "no")  # no buffering in nginx, so streaming works
            self.send_header("Connection", "close")
            self.end_headers()
            self.close_connection = True
            try:
                while True:
                    chunk = r.read1(65536)
                    if not chunk:
                        break
                    self.wfile.write(chunk)
                    self.wfile.flush()
            except (BrokenPipeError, ConnectionResetError):
                pass  # the user pressed Stop or closed the tab


class Server(ThreadingHTTPServer):
    daemon_threads = True

    def server_bind(self):  # skip the reverse DNS lookup of HTTPServer, which can take seconds
        socketserver.TCPServer.server_bind(self)
        self.server_name, self.server_port = "localhost", self.server_address[1]


def main():
    load_models()
    if ENABLED:
        log(f"assistant enabled: {BASE_URL} · models: {', '.join(MODELS)} · default: {DEFAULT_MODEL} · tools: {TOOLS}")
    else:
        log("LLM_BASE_URL not set: serving the editor without a provided assistant")
    srv = Server(("0.0.0.0", PORT), Handler)
    log(f"listening on port {PORT}")
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
