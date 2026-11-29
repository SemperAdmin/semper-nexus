#!/usr/bin/env python3
"""Semper Nexus local host, Python edition. Standard library only.

WHAT IT DOES
    Serves the Semper Nexus page on http://127.0.0.1:<port> and forwards
    the page's GunnyBot Explain and Ask GunnyBot /api/* calls to https://api.genai.mil. The page
    and the API share one origin, so the browser runs no CORS check, sends no
    preflight and shows no local-network prompt. The page detects the helper
    on its own when it comes from this host. Nothing to type but the key.

WHY PYTHON
    It needs no compiler and nothing installed beyond an approved Python 3.9
    or later, and it is one file a reviewer can read end to end.

RUN
    python semper_nexus_host.py                 page from nexus.app.cloud.gov
    python semper_nexus_host.py --webroot out   page from a local static build
    python semper_nexus_host.py --proxy pndl    another MCEN site
    python semper_nexus_host.py --help

    Leave the window open. Close it, or press Ctrl+C, to stop.

OUTBOUND ROUTES (--proxy, or SEMPER_NEXUS_PROXY)
    auto (default)       quanproxy:8080, quanproxy:8443, pndlproxy:8080,
                         fstrproxy:8080, direct
    quan | pndl | fstr   that site on :8080, then :8443, then direct
    http://host:port     that proxy, then direct
    none                 direct only

    Measured on an MCEN workstation 2026-11-29 with curl.exe against
    api.genai.mil, one run each: quanproxy:8080 0.66 s with NO sign-in,
    direct 5.5 s, quanproxy:8443 9.4 s. So :8080 leads.

    This edition does NOT sign in to a proxy. A proxy that answers 407 is
    reported and skipped.

SECURITY MODEL
    - Listens on 127.0.0.1 only. Never on the network.
    - Forwards two API paths, each with one method. Nothing else.
    - Refuses a request whose Origin is not this host, or which a browser
      marks cross-site. Sends NO CORS headers, so no other website can use
      this forwarder from a visitor's browser.
    - The API key passes through in memory. It is never stored, logged or
      printed. Request and response bodies are never logged.
    - TLS is verified against the Windows certificate store, which is what
      ssl.create_default_context() loads on Windows. No certificate bundle
      ships with this file, and verification is never turned off.
    - A request that may have reached GenAI.mil is never sent twice: a chat
      completion bills credits. Only a failure to OPEN a route moves to the
      next one.
"""

import sys

# Run as a script, Python puts this file's folder (often Downloads) first
# on sys.path, so a planted json.py or ssl.py there would load in place of
# the standard library. Drop that entry before any other import (there
# is deliberately no __future__ import, which would load first). The
# starters also pass -I (isolated mode), which already leaves it out.
if __name__ == "__main__" and not sys.flags.isolated and sys.path:
    del sys.path[0]

import argparse
import http.client
import http.server
import json
import os
import socket
import ssl
import threading
import time
import urllib.parse
import webbrowser

VERSION = "1.1.0"

API_HOST = "api.genai.mil"
SITE_URL = "https://nexus.app.cloud.gov"

# Paths forwarded to the gateway and the one method each accepts. An open
# forwarder on loopback is a hazard, so this list is short on purpose.
ALLOWED_PATHS = {
    "/api/v1/chat/completions": "POST",
    "/api/v1/models": "GET",
}

# Gateway response headers passed back to the page. An explicit list, never a
# blanket copy: a blanket copy would pass Set-Cookie and upstream CORS headers.
FORWARDED_RESPONSE_HEADERS = (
    "x-request-id",
    "X-Stark-Key-Expires-At",
    "X-Stark-Key-Expiring-Soon",
    "X-RateLimit-Limit-Credits-Day",
    "X-RateLimit-Remaining-Credits-Day",
    "X-RateLimit-Reset-Credits-Day",
    "X-RateLimit-Credits-Used",
    "X-RateLimit-Limit-Tokens-Minute",
    "X-RateLimit-Remaining-Tokens-Minute",
    "X-RateLimit-Reset-Tokens-Minute",
    "X-RateLimit-Limit-Requests-Minute",
    "X-RateLimit-Remaining-Requests-Minute",
    "X-RateLimit-Reset-Requests-Minute",
    "Retry-After",
)

# The page's own needs, worked out from the site's index.html: scripts and
# styles are self-hosted (no inline script), fonts are bundled, and the page
# makes live fetches to the Marine Corps, Navy, DoD and DTMO sites and to the
# Render proxy, so connect-src keeps those hosts beside 'self' (this host's
# /api). Images may come from any https site. The site embeds no frames.
# upgrade-insecure-requests is left out: this host serves plain http on
# loopback, and the upgrade would turn its own addresses into https.
CONTENT_SECURITY_POLICY = (
    "default-src 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'self'; "
    "form-action 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; "
    "style-src-elem 'self' 'unsafe-inline'; img-src 'self' data: https:; font-src 'self' data:; "
    "connect-src 'self' https://www.marines.mil https://www.mynavyhr.navy.mil "
    "https://www.secnav.navy.mil https://www.igmc.marines.mil https://www.esd.whs.mil "
    "https://comptroller.war.gov https://www.travel.dod.mil https://usmc-directives-proxy.onrender.com; "
    "worker-src 'self'; frame-src 'none'; manifest-src 'self'"
)

MCEN_SITES = {
    "quan": "quanproxy.mcdsus.mcds.usmc.mil",
    "pndl": "pndlproxy.mcdsus.mcds.usmc.mil",
    "fstr": "fstrproxy.mcdsus.mcds.usmc.mil",
}
SITE_ORDER = ("quan", "pndl", "fstr")
SITE_PORTS = (8080, 8443)

# A fixed default address. The browser keeps saved documents per address,
# so a random port on every run would show an empty library each time.
# src/lib/genai/local-host.ts names the same port to the user.
DEFAULT_PORT = 8767

DEAD_FOR = 300.0  # seconds a route that failed to open is skipped
CONNECT_TIMEOUT = 15.0  # opening one route, proxy CONNECT and TLS included
REQUEST_TIMEOUT = 115.0  # one whole request once the route is open
MAX_REQUEST_BODY = 8 << 20
MAX_MIRROR_CACHE = 128 << 20


# --------------------------------------------------------------------------
# Routes


class Route:
    """One way out: through an HTTP proxy, or direct when proxy is None."""

    def __init__(self, name: str, proxy: "tuple[str, int] | None"):
        self.name = name
        self.proxy = proxy

    def __repr__(self) -> str:
        return "Route(%s)" % self.name


DIRECT = Route("direct", None)


def site_route(site: str, port: int) -> Route:
    host = MCEN_SITES[site]
    return Route("%s:%d" % (host.split(".")[0], port), (host, port))


def parse_proxy_mode(value: "str | None") -> "tuple[str, object]":
    """Return (kind, detail). kind is auto, site, custom or none."""
    v = (value or "").strip()
    low = v.lower()
    if low in ("", "auto"):
        return ("auto", None)
    if low in ("none", "direct"):
        return ("none", None)
    if low in MCEN_SITES:
        return ("site", low)
    u = urllib.parse.urlsplit(v)
    try:
        port = u.port
    except ValueError:
        port = None
    if u.scheme != "http" or not u.hostname or not port:
        raise ValueError(
            "proxy setting %r is not auto, quan, pndl, fstr, none, or http://host:port" % value
        )
    return ("custom", (u.hostname, port))


def describe_mode(mode: "tuple[str, object]") -> str:
    kind, detail = mode
    if kind == "site":
        return str(detail).upper()
    if kind == "custom":
        return "%s:%d" % detail  # type: ignore[str-format]
    return kind


def plan_routes(mode: "tuple[str, object]") -> "list[Route]":
    kind, detail = mode
    if kind == "none":
        return [DIRECT]
    if kind == "custom":
        host, port = detail  # type: ignore[misc]
        return [Route("%s:%d" % (host, port), (host, port)), DIRECT]
    lead = detail if kind == "site" else "quan"
    routes = [site_route(lead, p) for p in SITE_PORTS]  # type: ignore[arg-type]
    if kind == "auto":
        routes += [site_route(s, SITE_PORTS[0]) for s in SITE_ORDER if s != lead]
    return routes + [DIRECT]


class RouteError(Exception):
    """A route could not be OPENED. The only failure safe to retry elsewhere."""

    def __init__(self, route: Route, cause: BaseException):
        super().__init__("%s: %s" % (route.name, cause))
        self.route = route
        self.cause = cause


class AllRoutesFailed(Exception):
    def __init__(self, tried: "list[str]", last: RouteError):
        super().__init__("no route worked (tried %s): %s" % (", ".join(tried), last))
        self.tried = tried
        self.last = last


class Outbound:
    """Opens TLS connections to a host by the first route that works."""

    def __init__(self, mode, ssl_context=None, clock=time.monotonic, log=print):
        self.mode = mode
        self.ctx = ssl_context or ssl.create_default_context()
        self.clock = clock
        self.log = log
        self._lock = threading.Lock()
        self._dead = {}  # route name -> clock time it may be retried
        self._idle = {}  # (route name, host, port) -> [connections]
        self._last_ok = {}  # host -> route name

    def _ordered(self) -> "list[Route]":
        routes = plan_routes(self.mode)
        now = self.clock()
        with self._lock:
            live = [r for r in routes if self._dead.get(r.name, 0) <= now]
            dead = [r for r in routes if self._dead.get(r.name, 0) > now]
        # A route still cooling down is a last resort, not a refusal.
        return live + dead

    def _open(self, route: Route, host: str, port: int) -> http.client.HTTPSConnection:
        if route.proxy is None:
            conn = http.client.HTTPSConnection(host, port, timeout=CONNECT_TIMEOUT, context=self.ctx)
        else:
            conn = http.client.HTTPSConnection(
                route.proxy[0], route.proxy[1], timeout=CONNECT_TIMEOUT, context=self.ctx
            )
            conn.set_tunnel(host, port)
        try:
            conn.connect()
        except ssl.SSLCertVerificationError:
            # Trust failure, not a dead route. Another route would only hide it.
            conn.close()
            raise
        except (OSError, http.client.HTTPException) as e:
            conn.close()
            raise RouteError(route, e)
        conn.sock.settimeout(REQUEST_TIMEOUT)
        return conn

    def _note_ok(self, route: Route, host: str) -> None:
        with self._lock:
            self._dead.pop(route.name, None)
            changed = self._last_ok.get(host) != route.name
            self._last_ok[host] = route.name
        if changed:
            self.log("%s reached via %s (proxy setting %s)" % (host, route.name, describe_mode(self.mode)))

    def _connect(self, host: str, port: int, reuse: bool):
        tried = []
        last = None
        for route in self._ordered():
            if reuse:
                with self._lock:
                    idle = self._idle.get((route.name, host, port))
                    conn = idle.pop() if idle else None
                if conn is not None:
                    return route, conn, True
            try:
                conn = self._open(route, host, port)
            except RouteError as e:
                self.log("route %s unavailable: %s" % (route.name, e.cause))
                with self._lock:
                    self._dead[route.name] = self.clock() + DEAD_FOR
                tried.append(route.name)
                last = e
                continue
            self._note_ok(route, host)
            return route, conn, False
        raise AllRoutesFailed(tried, last)  # type: ignore[arg-type]

    def request(self, host, method, path, body=None, headers=None, port=443):
        """Send one request. Returns (status, reason, header list, body bytes).

        GET reuses an idle connection. POST always opens a fresh one, so a
        stale pooled connection can never cause a chat request to be sent
        twice.
        """
        reuse = method in ("GET", "HEAD")
        route, conn, pooled = self._connect(host, port, reuse)
        try:
            conn.request(method, path, body=body, headers=headers or {})
            res = conn.getresponse()
            data = res.read()
        except (http.client.RemoteDisconnected, ConnectionResetError, BrokenPipeError):
            conn.close()
            if not pooled:
                raise
            # An idle connection the server had already closed. GET is safe
            # to send again, once, on a fresh connection.
            route, conn, _ = self._connect(host, port, False)
            try:
                conn.request(method, path, body=body, headers=headers or {})
                res = conn.getresponse()
                data = res.read()
            except Exception:
                conn.close()
                raise
        except Exception:
            conn.close()
            raise
        if reuse and not res.will_close:
            with self._lock:
                pool = self._idle.setdefault((route.name, host, port), [])
                if len(pool) < 4:
                    pool.append(conn)
                    conn = None
        if conn is not None:
            conn.close()
        return res.status, res.reason, res.getheaders(), data


def _clean_text(text, limit=300) -> str:
    text = "".join(ch for ch in str(text).strip() if ch >= " " and ch != "\x7f")
    return text[:limit] + "..." if len(text) > limit else text


def _trusted_unlock_url(raw) -> str:
    if not isinstance(raw, str):
        return ""
    u = urllib.parse.urlsplit(raw.strip())
    if (u.scheme != "https" or u.netloc != "genai.mil" or not u.path.startswith("/stark/")
            or u.fragment):
        return ""
    return urllib.parse.urlunsplit(u)


def explain_401(body: bytes) -> str:
    """Turn the gateway's 401 body into a message naming the fix.

    STARK keys LOCK and need a CAC unlock, as well as expiring. Measured on
    an MCEN workstation 2026-11-29, a locked key returned:

        {"error":{"type":"unauthorized","message":"API key locked - visit the
         unlock URL to re-enable your key","param":null,"code":null,
         "unlock_url":"https://genai.mil/stark/user-ui/unlock/<uuid>"}}

    The unlock link is passed on only when it points at
    https://genai.mil/stark/, so a tampered body cannot put another link in
    front of the user.
    """
    err = {}
    try:
        parsed = json.loads(body.decode("utf-8", "replace"))
        if isinstance(parsed, dict) and isinstance(parsed.get("error"), dict):
            err = parsed["error"]
    except ValueError:
        pass
    msg = _clean_text(err.get("message") or "")
    unlock = _trusted_unlock_url(err.get("unlock_url"))
    if unlock:
        reason = "GenAI.mil locked this key" + (" (%s)" % msg if msg else "")
        return reason + ". Open this link, sign in with your CAC to unlock the key, then retry: " + unlock
    if msg:
        return ("GenAI.mil refused the key with 401: %s. Check, unlock or reissue the key at "
                "https://genai.mil/stark/user-ui, then enter it again in Semper Nexus and retry." % msg)
    return ("GenAI.mil refused the key with 401. STARK keys expire and can be locked. Check, unlock or "
            "reissue the key at https://genai.mil/stark/user-ui, then enter it again in Semper Nexus and retry.")


def explain_failure(err: BaseException) -> str:
    """Turn a transport failure into something a Marine can act on."""
    prefix = ""
    cause = err
    if isinstance(err, AllRoutesFailed):
        prefix = "No route reached the server (tried %s). Last failure: " % ", ".join(err.tried)
        cause = err.last.cause
    elif isinstance(err, RouteError):
        cause = err.cause
    text = str(cause)
    if isinstance(cause, ssl.SSLCertVerificationError) or "CERTIFICATE_VERIFY_FAILED" in text:
        return prefix + (
            "TLS trust failure. The Windows certificate store is missing a root this connection "
            "needs. Report it: this is a machine configuration problem, not an app problem."
        )
    if " 407" in text or "Proxy Authentication" in text:
        return prefix + (
            "The proxy asked for a Windows sign-in, which this Python host does not do. Start it "
            "with --proxy set to another site (quan, pndl, fstr) or none."
        )
    if isinstance(cause, socket.gaierror):
        return prefix + "The name did not resolve. Confirm you are on the government network."
    if isinstance(cause, (socket.timeout, TimeoutError)):
        return prefix + "No answer within the timeout. Confirm you are on the government network."
    if (isinstance(cause, (ssl.SSLEOFError, ssl.SSLZeroReturnError, ConnectionResetError, ConnectionAbortedError))
            or "EOF occurred in violation of protocol" in text or "UNEXPECTED_EOF" in text):
        return prefix + (
            "The secure connection to GenAI.mil was closed before it finished. GenAI.mil only "
            "answers on the government network, so this usually means this computer is off it, or a "
            "proxy or firewall cut the connection. Connect to the government network (or VPN) and try again."
        )
    return prefix + "Could not connect: " + text


def mirror_cacheable(path: str, ctype: str) -> bool:
    """Keep only files whose name changes when their content does: hashed
    build output (/assets/, /_next/static/) and ?v= versioned files. Pages,
    the service worker and other fixed names are fetched each time, so a
    helper left running across a deploy never serves a stale page."""
    if ctype.lower().startswith("text/html"):
        return False
    parts = urllib.parse.urlsplit(path)
    if "/assets/" in parts.path or parts.path.startswith("/_next/static/"):
        return True
    return any(q.startswith("v=") for q in parts.query.split("&"))


# --------------------------------------------------------------------------
# HTTP server


class HostServer(http.server.ThreadingHTTPServer):
    daemon_threads = True
    # On Windows SO_REUSEADDR lets a second program bind a port that is
    # already listening, and requests then go to either one. Claim the port
    # exclusively there instead. Elsewhere it only allows reuse of a port
    # left in TIME_WAIT, which is harmless.
    allow_reuse_address = os.name != "nt"

    def server_bind(self):
        if os.name == "nt" and hasattr(socket, "SO_EXCLUSIVEADDRUSE"):
            self.socket.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        super().server_bind()

    def __init__(self, port, outbound, webroot=None, site_url=SITE_URL, api_host=API_HOST, api_port=443):
        self.outbound = outbound
        self.webroot = webroot
        site = urllib.parse.urlsplit(site_url)
        if site.scheme != "https" or not site.hostname:
            raise ValueError("--site must be an https:// URL")
        self.site_host = site.hostname
        self.site_port = site.port or 443
        self.api_host = api_host
        self.api_port = api_port
        self.mirror_cache = {}
        self.mirror_cache_bytes = 0
        self.cache_lock = threading.Lock()
        # Loopback ONLY. 0.0.0.0 would publish this forwarder to the network.
        super().__init__(("127.0.0.1", port), Handler)
        self.origin = "http://127.0.0.1:%d" % self.server_address[1]


class Handler(http.server.SimpleHTTPRequestHandler):
    server: HostServer
    server_version = "SemperNexus-local"
    sys_version = ""
    protocol_version = "HTTP/1.1"

    # Windows maps some extensions from the registry, sometimes wrongly (.js
    # as text/plain). Pin the ones the site uses.
    extensions_map = dict(
        http.server.SimpleHTTPRequestHandler.extensions_map,
        **{
            ".js": "text/javascript",
            ".mjs": "text/javascript",
            ".css": "text/css",
            ".html": "text/html; charset=utf-8",
            ".json": "application/json",
            ".svg": "image/svg+xml",
            ".png": "image/png",
            ".ico": "image/x-icon",
            ".txt": "text/plain; charset=utf-8",
            ".woff": "font/woff",
            ".woff2": "font/woff2",
            ".wasm": "application/wasm",
            ".webmanifest": "application/manifest+json",
            ".mp4": "video/mp4",
            ".pdf": "application/pdf",
        },
    )

    def __init__(self, *args, **kwargs):
        webroot = args[2].webroot if len(args) > 2 else None
        super().__init__(*args, directory=webroot or os.getcwd(), **kwargs)

    # Request and response bodies are never logged. The request line is not
    # either: quiet by default, errors only.
    def log_message(self, format, *args):  # noqa: A002
        pass

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("Content-Security-Policy", CONTENT_SECURITY_POLICY)
        super().end_headers()

    # ---- routing

    def _host_ok(self) -> bool:
        # DNS rebinding guard. A page on another site whose name is rebound to
        # 127.0.0.1 reaches this port with its own name in Host. Only the
        # address this host opened in the browser is served.
        if self.headers.get("Host") == self.server.origin[len("http://"):]:
            return True
        self._write_err(421, "Open this page at %s." % self.server.origin)
        return False

    def do_GET(self):
        if not self._host_ok():
            return
        if self._is_api():
            return self._api()
        if self.server.webroot:
            return super().do_GET()
        return self._mirror(head=False)

    def do_HEAD(self):
        if not self._host_ok():
            return
        if self._is_api():
            return self._write_err(405, "Use GET or POST on API paths.")
        if self.server.webroot:
            return super().do_HEAD()
        return self._mirror(head=True)

    def do_POST(self):
        if not self._host_ok():
            return
        if self._is_api():
            return self._api()
        return self._write_err(405, "Only the API paths accept POST.")

    def list_directory(self, path):
        # No folder listings. A folder without index.html is simply absent.
        self.send_error(404, "Not found")
        return None

    def _is_api(self) -> bool:
        return urllib.parse.urlsplit(self.path).path.startswith("/api/")

    # ---- responses

    def _send(self, code, headers, body: bytes, head=False):
        self.send_response(code)
        for name, value in headers:
            self.send_header(name, value)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        if not head:
            self.wfile.write(body)

    def _write_err(self, code, msg, extra_headers=()):
        # Close after every refusal. A request refused before its body was
        # read leaves that body on the connection, and the next request on
        # a kept-alive connection would be parsed from it.
        self.close_connection = True
        body = json.dumps({"error": msg}).encode("utf-8")
        self._send(code, [("Content-Type", "application/json"), ("Connection", "close")] + list(extra_headers), body)

    # ---- /api

    def _api(self):
        # Origin is set by the browser, not by page script. Same-origin
        # fetches often omit it, so absent is allowed and a foreign value is
        # not. No CORS headers are ever sent: that is the main lock.
        origin = self.headers.get("Origin")
        if origin and origin != self.server.origin:
            return self._write_err(403, "This endpoint serves the local Semper Nexus page only.")
        site = self.headers.get("Sec-Fetch-Site")
        if site and site not in ("same-origin", "none"):
            return self._write_err(403, "Cross-site request refused.")

        path = urllib.parse.urlsplit(self.path).path
        want = ALLOWED_PATHS.get(path)
        if want is None:
            return self._write_err(404, "Path %s is not forwarded by this host." % path)
        if self.command != want:
            return self._write_err(405, "Use %s on this path." % want)

        auth = self.headers.get("Authorization")
        if not auth:
            return self._write_err(401, "No API key was sent. Enter your GenAI.mil key in Semper Nexus.")

        body = b""
        if self.command == "POST":
            if self.headers.get("Transfer-Encoding"):
                return self._write_err(411, "Send a Content-Length.")
            try:
                length = int(self.headers.get("Content-Length") or "0")
            except ValueError:
                return self._write_err(400, "Bad Content-Length.")
            if length < 0 or length > MAX_REQUEST_BODY:
                self.close_connection = True
                return self._write_err(413, "The request is larger than this host forwards.")
            body = self.rfile.read(length)

        headers = {"Authorization": auth, "Accept": "application/json", "Host": self.server.api_host}
        ctype = self.headers.get("Content-Type")
        if ctype:
            headers["Content-Type"] = ctype
        target = self.path[len("/api"):]

        try:
            status, _reason, res_headers, data = self.server.outbound.request(
                self.server.api_host, self.command, target, body if self.command == "POST" else None,
                headers, port=self.server.api_port,
            )
        except (RouteError, AllRoutesFailed, OSError, http.client.HTTPException) as e:
            return self._write_err(502, explain_failure(e))

        lower = {k.lower(): v for k, v in res_headers}
        forwarded = [(n, lower[n.lower()]) for n in FORWARDED_RESPONSE_HEADERS if n.lower() in lower]
        request_id = lower.get("x-request-id")

        def with_id(msg):
            return msg + (" Request ID %s, quote it on a STARK support ticket." % request_id if request_id else "")

        if status == 401:
            return self._write_err(401, with_id(explain_401(data)), forwarded)
        # The fence: off the government network the gateway answers 503 with
        # an HTML block page. Name the cause instead of passing HTML along.
        if status == 503 and "text/html" in lower.get("content-type", ""):
            return self._write_err(503, with_id(
                "GenAI.mil returned its block page. This workstation is not on a government network "
                "right now. Connect to the government network and retry."
            ), forwarded)
        out = list(forwarded)
        if "content-type" in lower:
            out.append(("Content-Type", lower["content-type"]))
        self._send(status, out, data)

    # ---- page from cloud.gov

    def _mirror(self, head: bool):
        """Serve the page from the cloud.gov deployment, fetched through the
        same routes as the API. GET only, one fixed host, no cookies or
        credentials sent, successful answers kept in memory for this run."""
        srv = self.server
        key = self.path
        with srv.cache_lock:
            hit = srv.mirror_cache.get(key)
        if hit is not None:
            return self._send(200, [("Content-Type", hit[0])], hit[1], head)
        try:
            status, _reason, res_headers, data = srv.outbound.request(
                srv.site_host, "GET", self.path, None,
                {"Host": srv.site_host, "Accept-Encoding": "identity", "User-Agent": "SemperNexus-local-host"},
                port=srv.site_port,
            )
        except (RouteError, AllRoutesFailed, OSError, http.client.HTTPException) as e:
            msg = "Could not load the Semper Nexus page from %s. %s" % (srv.site_host, explain_failure(e))
            body = ("<!doctype html><meta charset=utf-8><title>Semper Nexus</title><p>%s</p>"
                    "<p>Or start the host with --webroot pointing at a static build.</p>"
                    % msg.replace("&", "&amp;").replace("<", "&lt;")).encode("utf-8")
            return self._send(502, [("Content-Type", "text/html; charset=utf-8")], body, head)
        lower = {k.lower(): v for k, v in res_headers}
        ctype = lower.get("content-type", "application/octet-stream")
        out = [("Content-Type", ctype)]
        if status in (301, 302, 303, 307, 308) and "location" in lower:
            loc = urllib.parse.urlsplit(lower["location"])
            if loc.hostname in (None, srv.site_host):
                # Keep the redirect on this origin.
                out.append(("Location", urllib.parse.urlunsplit(("", "", loc.path or "/", loc.query, ""))))
        if status == 200 and mirror_cacheable(self.path, ctype):
            with srv.cache_lock:
                if srv.mirror_cache_bytes + len(data) <= MAX_MIRROR_CACHE:
                    srv.mirror_cache[key] = (ctype, data)
                    srv.mirror_cache_bytes += len(data)
        self._send(status, out, data, head)


# --------------------------------------------------------------------------
# Entry point


def bind_server(port, explicit, outbound, **kwargs):
    """Listen on port. An explicit --port that is taken is an error; the
    default port falls back to a free one. Returns (server, fell_back)."""
    try:
        return HostServer(port, outbound, **kwargs), False
    except OSError:
        if explicit or port == 0:
            raise
        return HostServer(0, outbound, **kwargs), True


def default_webroot() -> "str | None":
    here = os.path.dirname(os.path.abspath(__file__))
    for name in ("out", "webroot"):
        p = os.path.join(here, name)
        if os.path.isfile(os.path.join(p, "index.html")):
            return p
    return None


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description="Semper Nexus local host (Python, standard library only).")
    ap.add_argument("--port", type=int, default=None,
                    help="loopback port (default %d, 0 picks a free one)" % DEFAULT_PORT)
    ap.add_argument("--no-open", action="store_true", help="do not open a browser")
    ap.add_argument("--proxy", default=os.environ.get("SEMPER_NEXUS_PROXY", "auto"),
                    help="auto (default), quan, pndl, fstr, none, or http://host:port. Also SEMPER_NEXUS_PROXY.")
    ap.add_argument("--webroot", default=None,
                    help="serve a local static build from this folder. Default: an 'out' or 'webroot' "
                         "folder next to this file, else the page from --site.")
    ap.add_argument("--site", default=SITE_URL, help="where to fetch the page when there is no webroot")
    args = ap.parse_args(argv)

    if sys.version_info < (3, 9):
        print("Python 3.9 or later is required.")
        return 2
    try:
        mode = parse_proxy_mode(args.proxy)
    except ValueError as e:
        print(e)
        return 2
    webroot = args.webroot or default_webroot()
    if webroot and not os.path.isfile(os.path.join(webroot, "index.html")):
        print("No index.html in %s." % webroot)
        return 2

    explicit = args.port is not None
    port = args.port if explicit else DEFAULT_PORT
    try:
        srv, fell_back = bind_server(port, explicit, Outbound(mode), webroot=webroot, site_url=args.site)
    except OSError as e:
        print("Cannot listen on 127.0.0.1:%d: %s" % (port, e))
        return 2
    if fell_back:
        print("Port %d is already in use. If Semper Nexus is already running, close this window and "
              "use that tab instead." % port)
        print("Using a free port for now. Documents saved at http://127.0.0.1:%d will not show in "
              "this tab." % port)
    print("Semper Nexus local host %s (Python %s)" % (VERSION, sys.version.split()[0]))
    print("Semper Nexus is running at " + srv.origin)
    print("Semper Nexus finds the helper by itself when opened from this address.")
    print("Page source: " + (os.path.abspath(webroot) if webroot else args.site + " (fetched through the proxy)"))
    print("Outbound proxy setting: %s. Start with --proxy quan, pndl, fstr, or none to change it."
          % describe_mode(mode))
    print("Leave this window open. Close it, or press Ctrl+C, to stop.")
    sys.stdout.flush()
    if not args.no_open:
        webbrowser.open(srv.origin + "/")
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        srv.server_close()
    return 0


if __name__ == "__main__":
    sys.exit(main())
