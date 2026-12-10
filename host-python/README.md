# Semper Nexus local host, Python edition

One file, `semper_nexus_host.py`. It uses only Python's standard library, so it needs nothing installed beyond Python 3.9 or later.

It serves Semper Nexus on `http://127.0.0.1:8767` and forwards the page's GunnyBot Explain and Ask GunnyBot calls to `https://api.genai.mil`. The page and the API share one address. That means the browser does no cross-site (CORS) check, and the page finds the helper by itself. GenAI.mil refuses calls made straight from a browser, which is why the helper exists.

## Run it on a Marine Corps network (MCEN) workstation

1. GunnyBot is disabled and absent from every deployed build until the app is approved for official use (POA&M 05). The deployed site holds no GenAI client and offers no helper files (`GENAI_ENABLED` build flag, see the top-level README; `HELPER_DOWNLOAD_ENABLED` in `lib/genai.js`). These steps apply to running the helper from a source checkout, or once downloads are re-enabled. Save `semper_nexus_host.py` and `start_semper_nexus_host.bat` in your Downloads folder.
2. Double-click `start_semper_nexus_host.bat`. It finds Python, Anaconda included, and starts the helper.
   Or, in PowerShell, in the folder where you saved the script, run:
   ```powershell
   py -I semper_nexus_host.py
   ```
   If `py` is not found, use `python` instead.
3. A browser tab opens on `http://127.0.0.1:8767`. Use Semper Nexus in that tab.
4. Paste your STARK key under Ask about these results, then use Explain or Ask.
5. Leave the window open. Closing it, or pressing Ctrl+C, stops the helper.

By default the page is fetched from `nexus.app.cloud.gov` through the same proxy, and kept in memory while the helper runs. The deployed site is built without GunnyBot, so that page shows only the "not yet available" notice. To evaluate GunnyBot, serve a local build made with the flag: run `GENAI_ENABLED=true npx vite build --base=/` and pass `--webroot dist`. No build copies the script or starter into `dist/` while downloads are disabled.

The browser keeps saved filters and cached data separately for each address. What you saved at the cloud.gov address does not show in the helper's tab.

GenAI.mil is authorized for CUI and PII, including names, SSNs and DoD ID numbers. It is not authorized for PHI. Do not enter PHI. Before sending text that looks like an SSN or EDIPI, the page asks you to confirm, as SemperScribe does. You are responsible for what you submit.

## Outbound routes

| `--proxy` (or `SEMPER_NEXUS_PROXY`) | Routes tried, in order |
|---|---|
| `auto` (default) | `quanproxy:8080`, `quanproxy:8443`, `pndlproxy:8080`, `fstrproxy:8080`, direct |
| `quan`, `pndl`, `fstr` | that site on `:8080`, then `:8443`, then direct |
| `http://host:port` | that proxy, then direct |
| `none` | direct only |

These were measured on an MCEN workstation on 2026-11-29, with `curl.exe` against `api.genai.mil` and one run each:
- `quanproxy:8080`: 0.66 s, and no sign-in needed.
- Direct: 5.5 s.
- `quanproxy:8443`: 9.4 s.

How routing behaves:
- A route that can't be opened is skipped for five minutes.
- A chat request that reached GenAI.mil is never sent a second time.
- The console prints the route that worked.

This edition does not sign in to a proxy. A proxy that asks for a sign-in (HTTP 407) is reported and skipped.

## Security

- **Network:** listens on `127.0.0.1` only. On Windows it claims the port exclusively. It answers only to the address it opened (`http://127.0.0.1:8767`), so a page on another site whose name is rebound to this port gets 421.
- **What it forwards:** two API paths, with one method each: `POST /api/v1/chat/completions` and `GET /api/v1/models`.
- **Who can use it:** it refuses requests from other origins and requests marked cross-site. It never sends CORS headers, so no other website can use it through your browser.
- **Your key:** stays in memory only. It is never stored, logged or printed.
- **Logging:** request and response bodies are never logged.
- **Certificates:** checked against the Windows certificate store. Verification is never turned off.
- **Limits:** request bodies over 8 MB are refused, and the in-memory page cache stops at 128 MB.
- **Page security policy:** the page gets a Content-Security-Policy that allows this host, and the same feed hosts and Render proxy that the site's own policy allows, so the live feeds keep working. Scripts come from this host only.

## Tests

```bash
python -I -m unittest discover -s host-python -p "test_*.py"
npm test
```

The tests that use encrypted connections need the `openssl` command, to make a throwaway certificate. Where `openssl` is missing, those tests are skipped. `npm test` also checks that the port in `lib/genai.js` matches `DEFAULT_PORT` in the script, that the starter is CRLF and ASCII, and that the build config and setup panel ship and link no helper files. CI runs the Python suite on Linux and Windows and a no-helper-in-the-build check (`.github/workflows/python-host.yml`).
