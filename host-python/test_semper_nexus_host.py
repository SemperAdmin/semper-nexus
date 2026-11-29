"""Tests for semper_nexus_host.py. Standard library only.

Run:  python -I -m unittest discover -s host-python -p "test_*.py"

The TLS cases need the openssl command to make a throwaway certificate for
localhost. They skip, loudly, where it is missing.
"""

import http.client
import http.server
import json
import os
import shutil
import socket
import ssl
import subprocess
import sys
import tempfile
import threading
import unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import semper_nexus_host as h  # noqa: E402

KEY = "STARK_" + "k" * 64


def quiet(*_a, **_k):
    pass


# ---------------------------------------------------------------- fixtures


class Cert:
    dir = None
    cert = None
    key = None

    @classmethod
    def make(cls):
        if cls.cert:
            return True
        if not shutil.which("openssl"):
            return False
        cls.dir = tempfile.mkdtemp()
        cls.cert = os.path.join(cls.dir, "c.pem")
        cls.key = os.path.join(cls.dir, "k.pem")
        subprocess.run(
            ["openssl", "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "2",
             "-subj", "/CN=localhost", "-addext", "subjectAltName=DNS:localhost",
             "-keyout", cls.key, "-out", cls.cert],
            check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
        )
        return True


def client_ctx():
    return ssl.create_default_context(cafile=Cert.cert)


class Backend:
    """A TLS stand-in for api.genai.mil or the cloud.gov site."""

    def __init__(self, handler_fn):
        self.hits = []
        backend = self

        class H(http.server.BaseHTTPRequestHandler):
            protocol_version = "HTTP/1.1"

            def log_message(self, *a):
                pass

            def _any(self):
                n = int(self.headers.get("Content-Length") or 0)
                body = self.rfile.read(n) if n else b""
                backend.hits.append((self.command, self.path, dict(self.headers), body))
                handler_fn(self, body)

            do_GET = do_POST = _any

        self.srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), H)
        ctx = ssl.create_default_context(ssl.Purpose.CLIENT_AUTH)
        ctx.load_cert_chain(Cert.cert, Cert.key)
        self.srv.socket = ctx.wrap_socket(self.srv.socket, server_side=True)
        self.port = self.srv.server_address[1]
        threading.Thread(target=self.srv.serve_forever, daemon=True).start()

    def close(self):
        self.srv.shutdown()
        self.srv.server_close()


def reply(handler, status, body=b"", headers=()):
    handler.send_response(status)
    for k, v in headers:
        handler.send_header(k, v)
    handler.send_header("Content-Length", str(len(body)))
    handler.end_headers()
    handler.wfile.write(body)


class FakeProxy:
    """HTTP CONNECT proxy. mode: tunnel, refuse, or 407."""

    def __init__(self, mode="tunnel"):
        self.mode = mode
        self.accepts = 0
        self.sock = socket.socket()
        self.sock.bind(("127.0.0.1", 0))
        self.sock.listen(16)
        self.port = self.sock.getsockname()[1]
        threading.Thread(target=self._loop, daemon=True).start()

    def _loop(self):
        while True:
            try:
                c, _ = self.sock.accept()
            except OSError:
                return
            self.accepts += 1
            threading.Thread(target=self._handle, args=(c,), daemon=True).start()

    def _handle(self, c):
        if self.mode == "refuse":
            c.close()
            return
        f = c.makefile("rb")
        line = f.readline().decode()
        while f.readline() not in (b"\r\n", b"\n", b""):
            pass
        if self.mode == "407":
            c.sendall(b"HTTP/1.1 407 Proxy Authentication Required\r\n"
                      b"Proxy-Authenticate: Negotiate\r\nContent-Length: 0\r\n\r\n")
            c.close()
            return
        host, port = line.split()[1].rsplit(":", 1)
        up = socket.create_connection((host, int(port)))
        c.sendall(b"HTTP/1.1 200 Connection established\r\n\r\n")

        def pump(a, b):
            try:
                while True:
                    d = a.recv(65536)
                    if not d:
                        break
                    b.sendall(d)
            except OSError:
                pass
            finally:
                for s in (a, b):
                    try:
                        s.shutdown(socket.SHUT_RDWR)
                    except OSError:
                        pass

        threading.Thread(target=pump, args=(up, c), daemon=True).start()
        pump(c, up)

    def close(self):
        self.sock.close()


def start_host(outbound, api_port, webroot=None, site_port=None):
    srv = h.HostServer(0, outbound, webroot=webroot,
                       site_url="https://localhost:%d" % (site_port or api_port),
                       api_host="localhost", api_port=api_port)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv


def call(srv, method, path, body=None, headers=None):
    hdrs = {"Authorization": "Bearer " + KEY, "Content-Type": "application/json"}
    hdrs.update(headers or {})
    hdrs = {k: v for k, v in hdrs.items() if v is not None}
    # A refusal closes the connection with the request body unread. On Windows
    # that can reset the socket before the client reads the 4xx, which is a
    # test-client race, not a host fault (the refusal tests assert the gateway
    # saw nothing). Retry the whole exchange a few times.
    for attempt in range(4):
        c = http.client.HTTPConnection("127.0.0.1", srv.server_address[1], timeout=20)
        try:
            c.request(method, path, body=body, headers=hdrs)
            r = c.getresponse()
            data = r.read()
            return r, data
        except (ConnectionAbortedError, ConnectionResetError, http.client.RemoteDisconnected):
            if attempt == 3:
                raise
        finally:
            c.close()


# ---------------------------------------------------------------- unit


class ProxyModeTests(unittest.TestCase):
    def test_parse(self):
        cases = {"": "auto", "AUTO": "auto", "quan": "QUAN", "PNDL": "PNDL", "fstr": "FSTR",
                 "none": "none", "direct": "none", "http://10.1.2.3:8080": "10.1.2.3:8080"}
        for raw, want in cases.items():
            self.assertEqual(h.describe_mode(h.parse_proxy_mode(raw)), want, raw)
        for bad in ("quantico", "https://x:1", "http://nohost", "ftp://x:1", "http://x"):
            with self.assertRaises(ValueError, msg=bad):
                h.parse_proxy_mode(bad)

    def test_plan(self):
        def names(v):
            return ",".join(r.name for r in h.plan_routes(h.parse_proxy_mode(v)))
        self.assertEqual(names("auto"), "quanproxy:8080,quanproxy:8443,pndlproxy:8080,fstrproxy:8080,direct")
        self.assertEqual(names("pndl"), "pndlproxy:8080,pndlproxy:8443,direct")
        self.assertEqual(names("none"), "direct")
        self.assertEqual(names("http://10.1.2.3:3128"), "10.1.2.3:3128,direct")


class Explain401Tests(unittest.TestCase):
    # The measured locked-key body, 2026-11-29.
    LOCKED = (b'{"error":{"type":"unauthorized","message":"API key locked - visit the unlock URL to '
              b're-enable your key","param":null,"code":null,"unlock_url":'
              b'"https://genai.mil/stark/user-ui/unlock/9a6aca68-5668-4e56-bf9f-e0e32cd7b927"}}')

    def test_tls_eof_is_explained(self):
        for err in (ssl.SSLEOFError(8, "EOF occurred in violation of protocol (_ssl.c:2406)"),
                    ConnectionResetError(10054, "reset")):
            msg = h.explain_failure(err)
            self.assertIn("closed before it finished", msg)
            self.assertIn("government network", msg)
            self.assertNotIn("Could not connect:", msg)

    def test_locked_key_gives_unlock_link(self):
        got = h.explain_401(self.LOCKED)
        for want in ("locked", "CAC", "https://genai.mil/stark/user-ui/unlock/9a6aca68-5668-4e56-bf9f-e0e32cd7b927"):
            self.assertIn(want, got)

    def test_foreign_unlock_link_refused(self):
        for bad in ("https://evil.example/stark/unlock/1", "http://genai.mil/stark/user-ui/unlock/1",
                    "https://genai.mil.evil.example/stark/user-ui/unlock/1",
                    "https://user@genai.mil/stark/user-ui/unlock/1", "https://genai.mil/other/unlock/1"):
            body = json.dumps({"error": {"message": "API key locked", "unlock_url": bad}}).encode()
            got = h.explain_401(body)
            self.assertNotIn(bad, got)
            self.assertNotIn("Open this link", got)
            self.assertIn("API key locked", got)

    def test_no_body_and_control_characters(self):
        self.assertIn("expire and can be locked", h.explain_401(b""))
        got = h.explain_401(json.dumps({"error": {"message": "bad\nkey\x07"}}).encode())
        self.assertNotIn("\n", got)
        self.assertNotIn("\x07", got)


class BindTests(unittest.TestCase):
    def setUp(self):
        self.busy = socket.socket()
        self.busy.bind(("127.0.0.1", 0))
        self.busy.listen(1)
        self.port = self.busy.getsockname()[1]

    def tearDown(self):
        self.busy.close()

    def outbound(self):
        return h.Outbound(h.parse_proxy_mode("none"), log=quiet)

    def test_default_port_falls_back_when_taken(self):
        srv, fell_back = h.bind_server(self.port, False, self.outbound())
        try:
            self.assertTrue(fell_back)
            self.assertNotEqual(srv.server_address[1], self.port)
        finally:
            srv.server_close()

    def test_explicit_port_taken_is_an_error(self):
        with self.assertRaises(OSError):
            h.bind_server(self.port, True, self.outbound())

    def test_default_port_is_8767(self):
        self.assertEqual(h.DEFAULT_PORT, 8767)

    def test_allowlist_is_chat_and_models_only(self):
        self.assertEqual(
            h.ALLOWED_PATHS,
            {"/api/v1/chat/completions": "POST", "/api/v1/models": "GET"},
        )

    def test_csp_allows_self_and_the_pages_feed_hosts_only(self):
        csp = h.CONTENT_SECURITY_POLICY
        directives = dict(d.strip().split(" ", 1) for d in csp.split(";") if d.strip())
        connect = directives["connect-src"].split()
        self.assertEqual(connect[0], "'self'")
        # Only the sites the page reads feeds from, plus the Render proxy.
        for src in connect[1:]:
            self.assertTrue(src.startswith("https://"), src)
        self.assertIn("https://usmc-directives-proxy.onrender.com", connect)
        self.assertNotIn("http:", csp)
        self.assertNotIn("upgrade-insecure-requests", csp)
        self.assertEqual(directives["script-src"], "'self'")
        self.assertEqual(directives["frame-src"], "'none'")
        self.assertEqual(directives["object-src"], "'none'")
        self.assertNotIn("genai.mil", csp)


# ---------------------------------------------------------------- integration


@unittest.skipUnless(Cert.make(), "openssl not found: TLS tests skipped")
class HostTests(unittest.TestCase):
    def setUp(self):
        self.closers = []

    def tearDown(self):
        for c in reversed(self.closers):
            c()

    def backend(self, fn):
        b = Backend(fn)
        self.closers.append(b.close)
        return b

    def proxy(self, mode="tunnel"):
        p = FakeProxy(mode)
        self.closers.append(p.close)
        return p

    def host(self, mode, api_port, **kw):
        out = h.Outbound(h.parse_proxy_mode(mode), ssl_context=client_ctx(), log=quiet)
        self.outbound = out
        srv = start_host(out, api_port, **kw)
        self.closers.append(lambda: (srv.shutdown(), srv.server_close()))
        return srv

    # --- the gate

    def test_gate(self):
        b = self.backend(lambda s, body: reply(s, 200, b"{}"))
        srv = self.host("none", b.port)
        r, _ = call(srv, "POST", "/api/v1/chat/completions", b"{}", {"Origin": "https://evil.example"})
        self.assertEqual(r.status, 403)
        r, _ = call(srv, "POST", "/api/v1/chat/completions", b"{}", {"Sec-Fetch-Site": "cross-site"})
        self.assertEqual(r.status, 403)
        r, _ = call(srv, "POST", "/api/v1/other", b"{}")
        self.assertEqual(r.status, 404)
        r, _ = call(srv, "GET", "/api/v1/chat/completions")
        self.assertEqual(r.status, 405)
        r, _ = call(srv, "POST", "/api/v1/chat/completions", b"{}", {"Authorization": None})
        self.assertEqual(r.status, 401)
        r, _ = call(srv, "OPTIONS", "/api/v1/chat/completions")
        self.assertNotIn("Access-Control-Allow-Origin", r.headers)
        self.assertEqual(b.hits, [], "a refused request reached the gateway")

    def test_refused_post_does_not_poison_a_kept_alive_connection(self):
        b = self.backend(lambda s, body: reply(s, 200, b"{}", [("Content-Type", "application/json")]))
        srv = self.host("none", b.port)
        c = http.client.HTTPConnection("127.0.0.1", srv.server_address[1], timeout=10)
        c.request("POST", "/api/v1/chat/completions", body=b'{"x":1}', headers={"Content-Type": "application/json"})
        try:
            r = c.getresponse()
            r.read()
            self.assertEqual(r.status, 401)
        except (ConnectionAbortedError, ConnectionResetError, http.client.RemoteDisconnected):
            # Windows can reset the socket before the 401 is read, because the
            # refusal closes with the body unread. test_gate covers the 401.
            c.close()
        # http.client reconnects when the server closed; the next request
        # must parse cleanly and reach the gateway once.
        c.request("POST", "/api/v1/chat/completions", body=b"{}",
                  headers={"Authorization": "Bearer " + KEY, "Content-Type": "application/json"})
        r = c.getresponse()
        r.read()
        c.close()
        self.assertEqual(r.status, 200)
        self.assertEqual(len(b.hits), 1)

    def test_rebound_host_name_refused(self):
        # DNS rebinding: another site's name pointed at 127.0.0.1 arrives with
        # that name in Host and its own origin's Sec-Fetch-Site "same-origin".
        b = self.backend(lambda s, body: reply(s, 200, b"{}"))
        srv = self.host("none", b.port)
        port = srv.server_address[1]
        for method, path, body in (("POST", "/api/v1/chat/completions", b"{}"),
                                   ("GET", "/api/v1/models", None),
                                   ("GET", "/", None)):
            r, _ = call(srv, method, path, body, {"Host": "evil.example:%d" % port,
                                                  "Sec-Fetch-Site": "same-origin"})
            self.assertEqual(r.status, 421, method + " " + path)
        r, _ = call(srv, "GET", "/api/v1/models", None, {"Host": "localhost:%d" % port})
        self.assertEqual(r.status, 421)
        self.assertEqual(b.hits, [], "a rebound request reached the gateway")

    def test_same_origin_passes(self):
        b = self.backend(lambda s, body: reply(s, 200, b"{}", [("Content-Type", "application/json")]))
        srv = self.host("none", b.port)
        r, _ = call(srv, "POST", "/api/v1/chat/completions", b"{}", {"Origin": srv.origin})
        self.assertEqual(r.status, 200)

    def test_oversized_body_refused(self):
        b = self.backend(lambda s, body: reply(s, 200, b"{}"))
        srv = self.host("none", b.port)
        c = http.client.HTTPConnection("127.0.0.1", srv.server_address[1], timeout=10)
        c.putrequest("POST", "/api/v1/chat/completions")
        c.putheader("Authorization", "Bearer " + KEY)
        c.putheader("Content-Length", str(h.MAX_REQUEST_BODY + 1))
        c.endheaders()
        self.assertEqual(c.getresponse().status, 413)
        self.assertEqual(b.hits, [])

    # --- forwarding

    def test_forwards_through_proxy_with_header_allowlist(self):
        def fn(s, body):
            reply(s, 200, b'{"choices":[]}', [
                ("Content-Type", "application/json"), ("x-request-id", "req-1"),
                ("X-Stark-Key-Expiring-Soon", "true"), ("Set-Cookie", "a=b"),
                ("Access-Control-Allow-Origin", "*"), ("Server", "gw"),
            ])
        b = self.backend(fn)
        p = self.proxy()
        srv = self.host("http://127.0.0.1:%d" % p.port, b.port)
        r, data = call(srv, "POST", "/api/v1/chat/completions?x=1", b'{"m":1}')
        self.assertEqual(r.status, 200)
        self.assertEqual(json.loads(data), {"choices": []})
        self.assertEqual(r.headers["x-request-id"], "req-1")
        self.assertEqual(r.headers["X-Stark-Key-Expiring-Soon"], "true")
        self.assertIsNone(r.headers.get("Set-Cookie"))
        self.assertIsNone(r.headers.get("Access-Control-Allow-Origin"))
        method, path, hdrs, body = b.hits[0]
        self.assertEqual((method, path, body), ("POST", "/v1/chat/completions?x=1", b'{"m":1}'))
        self.assertEqual(hdrs["Authorization"], "Bearer " + KEY)
        self.assertEqual(p.accepts, 1)

    def test_fails_over_and_remembers_dead_route(self):
        b = self.backend(lambda s, body: reply(s, 200, b"{}"))
        dead = self.proxy("refuse")
        srv = self.host("http://127.0.0.1:%d" % dead.port, b.port)
        t = [1000.0]
        self.outbound.clock = lambda: t[0]
        for _ in range(2):
            r, _ = call(srv, "POST", "/api/v1/chat/completions", b"{}")
            self.assertEqual(r.status, 200)
        self.assertEqual(dead.accepts, 1, "dead route retried inside its cooldown")
        t[0] += h.DEAD_FOR + 1
        call(srv, "POST", "/api/v1/chat/completions", b"{}")
        self.assertEqual(dead.accepts, 2, "dead route not retried after its cooldown")
        self.assertEqual(len(b.hits), 3)

    def test_never_replays_a_delivered_request(self):
        def fn(s, body):
            s.connection.shutdown(socket.SHUT_RDWR)
            s.close_connection = True
        b = self.backend(fn)
        p = self.proxy()
        srv = self.host("http://127.0.0.1:%d" % p.port, b.port)
        r, _ = call(srv, "POST", "/api/v1/chat/completions", b"{}")
        self.assertEqual(r.status, 502)
        self.assertEqual(len(b.hits), 1, "the gateway received the request more than once")

    def test_407_is_explained_and_skipped(self):
        b = self.backend(lambda s, body: reply(s, 200, b"{}"))
        p = self.proxy("407")
        srv = self.host("http://127.0.0.1:%d" % p.port, b.port)
        r, _ = call(srv, "POST", "/api/v1/chat/completions", b"{}")
        self.assertEqual(r.status, 200, "direct should carry it after the 407")
        self.outbound._dead.clear()
        self.outbound.mode = ("custom", ("127.0.0.1", p.port))
        h_plan = h.plan_routes
        try:
            h.plan_routes = lambda m: [h.Route("p", ("127.0.0.1", p.port))]
            r, data = call(srv, "POST", "/api/v1/chat/completions", b"{}")
        finally:
            h.plan_routes = h_plan
        self.assertEqual(r.status, 502)
        self.assertIn("Windows sign-in", json.loads(data)["error"])

    def test_untrusted_certificate_is_not_failed_over(self):
        b = self.backend(lambda s, body: reply(s, 200, b"{}"))
        out = h.Outbound(h.parse_proxy_mode("none"), ssl_context=ssl.create_default_context(), log=quiet)
        srv = start_host(out, b.port)
        self.closers.append(lambda: (srv.shutdown(), srv.server_close()))
        r, data = call(srv, "POST", "/api/v1/chat/completions", b"{}")
        self.assertEqual(r.status, 502)
        self.assertIn("TLS trust failure", json.loads(data)["error"])
        self.assertEqual(b.hits, [])

    def test_401_and_block_page_rewritten_with_request_id(self):
        state = {}

        def fn(s, body):
            if state.get("mode") == 401:
                reply(s, 401, Explain401Tests.LOCKED, [("x-request-id", "req-9"), ("X-Stark-Key-Expires-At", "2027-01-01")])
            else:
                reply(s, 503, b"<html>blocked</html>", [("Content-Type", "text/html"), ("x-request-id", "req-8")])
        b = self.backend(fn)
        srv = self.host("none", b.port)
        state["mode"] = 401
        r, data = call(srv, "POST", "/api/v1/chat/completions", b"{}")
        self.assertEqual(r.status, 401)
        self.assertIn("/stark/user-ui/unlock/9a6aca68", json.loads(data)["error"])
        self.assertIn("req-9", json.loads(data)["error"])
        self.assertEqual(r.headers["X-Stark-Key-Expires-At"], "2027-01-01")
        state["mode"] = 503
        r, data = call(srv, "POST", "/api/v1/chat/completions", b"{}")
        self.assertEqual(r.status, 503)
        self.assertIn("block page", json.loads(data)["error"])
        self.assertIn("req-8", json.loads(data)["error"])

    # --- the page

    def test_local_webroot(self):
        root = tempfile.mkdtemp()
        self.closers.append(lambda: shutil.rmtree(root, ignore_errors=True))
        os.makedirs(os.path.join(root, "privacy"))
        os.makedirs(os.path.join(root, "_next"))
        with open(os.path.join(root, "index.html"), "w") as fh:
            fh.write("<p>home</p>")
        with open(os.path.join(root, "privacy", "index.html"), "w") as fh:
            fh.write("<p>privacy</p>")
        with open(os.path.join(root, "_next", "a.js"), "w") as fh:
            fh.write("1")
        b = self.backend(lambda s, body: reply(s, 200, b"{}"))
        srv = self.host("none", b.port, webroot=root)
        r, data = call(srv, "GET", "/")
        self.assertEqual((r.status, data), (200, b"<p>home</p>"))
        self.assertEqual(r.headers["Cache-Control"], "no-store")
        self.assertIn("connect-src 'self'", r.headers["Content-Security-Policy"])
        r, _ = call(srv, "GET", "/privacy")
        self.assertEqual(r.status, 301)
        r, data = call(srv, "GET", "/privacy/")
        self.assertEqual(data, b"<p>privacy</p>")
        r, _ = call(srv, "GET", "/_next/a.js")
        self.assertTrue(r.headers["Content-Type"].startswith("text/javascript"))
        r, _ = call(srv, "GET", "/_next/")
        self.assertEqual(r.status, 404, "folder listing served")
        r, _ = call(srv, "GET", "/../semper_nexus_host.py")
        self.assertEqual(r.status, 404)
        self.assertEqual(b.hits, [])

    def test_embeddings_are_not_forwarded(self):
        b = self.backend(lambda s, body: reply(s, 200, b"{}"))
        srv = self.host("none", b.port)
        r, _ = call(srv, "POST", "/api/v1/embeddings", b"{}")
        self.assertEqual(r.status, 404)
        self.assertEqual(b.hits, [])

    def test_mirror_serves_a_large_asset_and_keeps_it(self):
        big = b"x" * (9 << 20)  # larger than the biggest generated JSON in the build
        site = self.backend(lambda s, body: reply(s, 200, big, [("Content-Type", "application/json")]))
        api = self.backend(lambda s, body: reply(s, 200, b"{}"))
        p = self.proxy()
        srv = self.host("http://127.0.0.1:%d" % p.port, api.port, site_port=site.port)
        r, data = call(srv, "GET", "/assets/big-3f9a.json", headers={"Authorization": None})
        self.assertEqual((r.status, len(data)), (200, len(big)))
        call(srv, "GET", "/assets/big-3f9a.json", headers={"Authorization": None})
        self.assertEqual(len(site.hits), 1, "large asset not served from memory")

    def test_mirror_keeps_only_versioned_files(self):
        self.assertFalse(h.mirror_cacheable("/", "text/html; charset=utf-8"))
        self.assertFalse(h.mirror_cacheable("/assets/x.html", "text/html"))
        self.assertFalse(h.mirror_cacheable("/service-worker.js", "text/javascript"))
        self.assertFalse(h.mirror_cacheable("/lib/data.js", "text/javascript"))
        self.assertTrue(h.mirror_cacheable("/assets/main-CN6fYquJ.css", "text/css"))
        self.assertTrue(h.mirror_cacheable("/_next/static/chunks/a1b2.js", "text/javascript"))
        self.assertTrue(h.mirror_cacheable("/lib/icons.js?v=4", "text/javascript"))
        self.assertFalse(h.mirror_cacheable("/lib/icons.js?view=1", "text/javascript"))

    def test_mirror(self):
        def fn(s, body):
            if s.path == "/privacy":
                reply(s, 301, b"", [("Location", "https://localhost:%d/privacy/" % site.port)])
            elif s.path == "/":
                reply(s, 200, b"<p>live</p>", [("Content-Type", "text/html"), ("Set-Cookie", "a=b")])
            else:
                reply(s, 404, b"nf", [("Content-Type", "text/plain")])
        site = self.backend(fn)
        api = self.backend(lambda s, body: reply(s, 200, b"{}"))
        p = self.proxy()
        srv = self.host("http://127.0.0.1:%d" % p.port, api.port, site_port=site.port)
        r, data = call(srv, "GET", "/", headers={"Authorization": None})
        self.assertEqual((r.status, data), (200, b"<p>live</p>"))
        self.assertIsNone(r.headers.get("Set-Cookie"))
        self.assertNotIn("Authorization", site.hits[0][2], "credentials sent to the site")
        call(srv, "GET", "/", headers={"Authorization": None})
        self.assertEqual(len(site.hits), 2, "a page must be fetched fresh, not kept across a deploy")
        r, _ = call(srv, "GET", "/privacy", headers={"Authorization": None})
        self.assertEqual((r.status, r.headers["Location"]), (301, "/privacy/"))
        r, _ = call(srv, "GET", "/missing", headers={"Authorization": None})
        self.assertEqual(r.status, 404)


if __name__ == "__main__":
    unittest.main(verbosity=2)
