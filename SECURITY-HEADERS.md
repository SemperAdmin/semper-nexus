# Security Headers

This document describes how browser security headers are set for the USMC Directives Hub (Nexus) and what is and is not available on each host. It reflects the code in `index.html` and `host-python/semper_nexus_host.py`.

## How headers are delivered today

The static site is served by the cloud.gov Staticfile buildpack and by GitHub Pages. **Neither adds security headers.** The application therefore sets what it can with `<meta http-equiv>` tags in `index.html`. The local helper in `host-python/` is the one place where real HTTP response headers are sent.

| Delivery | Where | What it sets |
|---|---|---|
| Meta tags | `index.html` | Content-Security-Policy, X-Content-Type-Options, Permissions-Policy, referrer policy |
| Response headers | `host-python/semper_nexus_host.py` (local helper only) | Content-Security-Policy, X-Content-Type-Options, Referrer-Policy, Cache-Control |
| None | cloud.gov Staticfile, GitHub Pages | No headers are added by the host |

### Meta-tag CSP (`index.html`)

```html
<meta http-equiv="Content-Security-Policy" content="
  default-src 'self';
  script-src 'self';
  style-src 'self' 'unsafe-inline';
  img-src 'self' data: https:;
  connect-src 'self'
    https://www.marines.mil
    https://www.mynavyhr.navy.mil
    https://www.secnav.navy.mil
    https://www.igmc.marines.mil
    https://www.esd.whs.mil
    https://comptroller.war.gov
    https://www.travel.dod.mil
    https://usmc-directives-proxy.onrender.com;
  font-src 'self' data:;
  style-src-elem 'self' 'unsafe-inline';
  object-src 'none';
  base-uri 'self';
  form-action 'self';
  upgrade-insecure-requests;
">
```

The other meta tags in `index.html`:

```html
<meta http-equiv="X-Content-Type-Options" content="nosniff">
<meta name="referrer" content="strict-origin-when-cross-origin">
<meta http-equiv="Permissions-Policy" content="geolocation=(), microphone=(), camera=(), payment=(), usb=()">
```

Notes:

- Scripts load from `'self'` only. There is no third-party script host; Web Vitals is self-hosted in `vendor/`.
- `connect-src` lists the official source sites the app reads, plus the project's own relay on Render (`usmc-directives-proxy.onrender.com`). No public third-party CORS relays are listed or used.
- No local address and no GenAI host is listed. `npm run dev` adds `http://localhost:3000` (a local `proxy-server/`) to the dev server's copy of the page only (`vite.config.js`); production builds never contain it, and CI fails a build that holds a loopback address.
- Browsers ignore some directives and headers when they arrive in a meta tag: `frame-ancestors`, `report-uri`, `sandbox`, and `X-Frame-Options`. `Permissions-Policy` is also honoured only when sent as an HTTP header, so the meta tag is best-effort. Frame protection and the cross-origin isolation headers need a server that can send headers.

### Local helper CSP (`host-python/semper_nexus_host.py`)

The local helper is GunnyBot's planned helper. It is not shipped or offered for download, and the deployed site no longer includes GunnyBot (see the README, `GENAI_ENABLED`). When run from source, it serves the built site on the user's own machine and sends this as a real response header, together with `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, and `Cache-Control: no-store`:

```
default-src 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'self';
form-action 'self'; script-src 'self'; style-src 'self' 'unsafe-inline';
style-src-elem 'self' 'unsafe-inline'; img-src 'self' data: https:; font-src 'self' data:;
connect-src 'self' https://www.marines.mil https://www.mynavyhr.navy.mil
https://www.secnav.navy.mil https://www.igmc.marines.mil https://www.esd.whs.mil
https://comptroller.war.gov https://www.travel.dod.mil https://usmc-directives-proxy.onrender.com;
worker-src 'self'; frame-src 'none'; manifest-src 'self'
```

Because it is a header, `frame-ancestors` takes effect there.

## What is not covered

These need response headers and cannot be set from a meta tag. They are not set on cloud.gov Staticfile or GitHub Pages today:

- `X-Frame-Options` / CSP `frame-ancestors`
- `Strict-Transport-Security`
- `Cross-Origin-Opener-Policy`
- `Cross-Origin-Resource-Policy`

If the site is ever fronted by a server or gateway that can add headers (for example nginx or a reverse proxy), set them there:

```nginx
add_header X-Frame-Options "DENY" always;
add_header X-Content-Type-Options "nosniff" always;
add_header Referrer-Policy "strict-origin-when-cross-origin" always;
add_header Permissions-Policy "geolocation=(), microphone=(), camera=(), payment=(), usb=()" always;
add_header Cross-Origin-Opener-Policy "same-origin" always;
add_header Cross-Origin-Resource-Policy "same-origin" always;
```

When moving the CSP from the meta tag to a header, copy the policy from `index.html` and add `frame-ancestors 'none'`.

## Testing

- Browser DevTools: Network tab, select the main document, check "Response Headers". Meta-tag policies appear under the Elements tab and in console CSP violation messages, not in response headers.
- https://securityheaders.com/ and https://observatory.mozilla.org/ read response headers only, so they will not credit meta tags.

## Maintenance

- Update the CSP in `index.html` (and `CONTENT_SECURITY_POLICY` in the local helper) whenever a new external host is added.
- Run `npm audit` regularly and keep dependencies current.
