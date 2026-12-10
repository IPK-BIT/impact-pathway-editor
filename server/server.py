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
import fnmatch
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
# Both may contain * wildcards ("qwen3.8*"), so that the configuration survives a renamed or
# updated model at the provider. MODELS and DEFAULT_MODEL hold what is currently offered.
MODEL_PATTERNS = [m.strip() for m in env("LLM_MODELS").split(",") if m.strip()]
DEFAULT_PATTERNS = [m.strip() for m in env("LLM_DEFAULT_MODEL").split(",") if m.strip()]
MODELS_REFRESH = env_int("LLM_MODELS_REFRESH", 600)  # seconds; 0 = only at start-up
MODELS, DEFAULT_MODEL = [], ""
models_lock = threading.Lock()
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


def matches(model, pat):
    """Case-insensitive wildcard match. A pattern without "/" also matches the last part of an id
    with a provider prefix, so "qwen3.8*" matches "vllm/Qwen/Qwen3.8-27B"."""
    m, pat = model.lower(), pat.lower()
    return fnmatch.fnmatchcase(m, pat) or ("/" not in pat and fnmatch.fnmatchcase(m.rsplit("/", 1)[-1], pat))


def pick_models(available):
    """Apply LLM_MODELS and LLM_DEFAULT_MODEL to the provider's model list (None = unknown)."""
    if available is None:  # provider not reachable: use the literal names from the configuration
        offered = [m for m in MODEL_PATTERNS + DEFAULT_PATTERNS if "*" not in m and "?" not in m]
    elif MODEL_PATTERNS:   # in the order of LLM_MODELS, each pattern may match several models
        offered = [m for pat in MODEL_PATTERNS for m in available if matches(m, pat)]
    else:
        offered = list(available)
    offered = list(dict.fromkeys(offered))
    if available is not None:  # the default may be any model of the provider, not only LLM_MODELS
        for pat in DEFAULT_PATTERNS:
            extra = [m for m in available if matches(m, pat)]
            offered = [m for m in extra[:1] if m not in offered] + offered
    default = next((m for pat in DEFAULT_PATTERNS for m in offered if matches(m, pat)), offered[0] if offered else "")
    return offered, default


def fetch_available():
    try:
        with upstream("/models") as r:
            j = json.load(r)
        return sorted(m["id"] for m in j.get("data", []) if m.get("id"))
    except Exception as e:  # noqa: BLE001 - report and continue with what we have
        log("could not load the model list from the provider:", e)
        return None


def refresh_models(first=False):
    global MODELS, DEFAULT_MODEL
    available = fetch_available()
    if available is None and not first:
        return  # keep the last known list
    offered, default = pick_models(available)
    with models_lock:
        changed = (offered, default) != (MODELS, DEFAULT_MODEL)
        MODELS, DEFAULT_MODEL = offered, default
    if changed and not first:
        log(f"model list changed · models: {', '.join(MODELS) or '(none)'} · default: {DEFAULT_MODEL or '(none)'}")
    if available is not None and MODEL_PATTERNS:
        for pat in MODEL_PATTERNS + DEFAULT_PATTERNS:
            if not any(matches(m, pat) for m in available):
                log(f"warning: {pat!r} matches no model of the provider")


def load_models():
    if not ENABLED:
        return
    refresh_models(first=True)
    if not DEFAULT_MODEL:
        sys.exit("No model available: the provider's model list could not be read, and LLM_MODELS / LLM_DEFAULT_MODEL name no model")
    if MODELS_REFRESH > 0:
        def loop():
            while True:
                time.sleep(MODELS_REFRESH)
                refresh_models()
        threading.Thread(target=loop, daemon=True).start()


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

        models, default = MODELS, DEFAULT_MODEL
        model = body.get("model") or default
        if model not in models:
            # the editor recognises this code and switches to the current default
            return self.send(400, {"error": {"code": "model_not_offered", "message": f"Model {model!r} is not offered here (any more). Available: {', '.join(models)}", "default": default, "models": models}})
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
