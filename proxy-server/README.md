# USMC Directives Hub - Proxy Server

This proxy server solves CORS issues when fetching ALNAV and SECNAV/OPNAV directives from Navy websites.

## Why is this needed?

Navy websites block cross-origin requests (CORS) from browser-based applications. This proxy server:
- Runs on your server (no CORS restrictions)
- Fetches the Navy websites server-side
- Returns the data with proper CORS headers to your frontend

## Installation

```bash
cd proxy-server
npm install
```

## Running Locally

```bash
npm start
```

The server will run on `http://localhost:3000`

## CORS allowlist

Browser fetches succeed only from an origin on the allowlist. Defaults live in
`DEFAULT_ALLOWED_ORIGINS` in `server.js`. Add a new origin without a code
deploy by setting the `ALLOWED_ORIGINS` env var on the host to a
comma-separated list. The two sets merge and deduplicate at boot.

```
ALLOWED_ORIGINS=https://new-frontend.example.gov,https://staging.example.gov
```

A blocked origin gets a normal response body with no
`Access-Control-Allow-Origin` header, and the browser discards it. The failure
appears in the client console as `TypeError: Failed to fetch` with no status
code.

### Verifying a deploy is current

`GET /api/health` returns the running commit and the live allowlist. Use it to
confirm the host picked up the latest push:

```bash
curl -s https://usmc-directives-proxy.onrender.com/api/health | jq
curl -sD - -o /dev/null -H "Origin: https://nexus.app.cloud.gov" \
  https://usmc-directives-proxy.onrender.com/api/health | grep -i allow-origin
```

An absent `access-control-allow-origin` on the second command means the host is
running code older than the allowlist entry.

## Endpoints

### Health Check
```
GET /health
```
Returns `status`, `timestamp`, `commit` (from `RENDER_GIT_COMMIT`), and
`corsAllowlist`.

### ALNAV Messages
```
GET /api/alnav/:year
Example: GET /api/alnav/2025
```

### SECNAV/OPNAV Directives
```
GET /api/navy-directives
```

### NAVMC Forms and DoD Issuances
```
GET /api/navmc-forms?page=1&pageSize=100
GET /api/dodi?page=1&pageSize=100
```

### When a source site fails

The feed routes (`/api/navmc-forms`, `/api/dodi`, `/api/navy-directives`)
report what happened at the source. They never reuse the source's status as
their own.

| Response | Meaning |
|---|---|
| `503`, `"upstream": "unreachable"` | The source did not answer: DNS failure, refused connection, or timeout. |
| `502`, `"upstream": "refused"` | The source answered with a 4xx, or its firewall returned a "Request Rejected" page. `upstreamStatus` carries the source's status when there is one. |
| `502`, `"upstream": "failed"` | The source answered with a 5xx. |

`/api/navmc-forms` keeps its last good copy. If a refresh fails, it serves that
copy with `"stale": true` and the real `cacheAgeMs`. After a failed refresh it
waits five minutes before trying the source again, and a `503` carries a
`Retry-After` header. The copy lives in memory, so a restart or deploy during
an outage leaves nothing to serve until the source returns.

### Generic Proxy (Restricted to Navy domains)
```
GET /api/proxy?url=<encoded-url>
Example: GET /api/proxy?url=https://www.mynavyhr.navy.mil/...
```

## Deployment Options

### Option 1: Deploy to Render.com (Free)

1. Create account at https://render.com
2. Click "New +" → "Web Service"
3. Connect your GitHub repository
4. Configure:
   - **Root Directory**: `proxy-server`
   - **Build Command**: `npm install`
   - **Start Command**: `npm start`
   - **Environment**: Node
5. Click "Create Web Service"

Your proxy will be available at: `https://your-app-name.onrender.com`

`render.yaml` declares the same build and start commands, and it applies only
to Blueprint-managed services. A service created through the dashboard uses the
dashboard values, so the two drift apart silently. A Build Command of
`npm run build` fails with `Missing script: "build"` unless the no-op `build`
script in `package.json` is present.

The live service is `usmc-directives-proxy`, serving
`https://usmc-directives-proxy.onrender.com`. The frontend `CUSTOM_PROXY_URL`
in `app.js` and the `connect-src` CSP directive in `index.html` both reference
this exact hostname. Changing the Render service name changes the hostname and
breaks both. Update all three together.

### Option 2: Deploy to Railway.app (Free)

1. Create account at https://railway.app
2. Click "New Project" → "Deploy from GitHub repo"
3. Select your repository
4. Add these settings:
   - **Root Directory**: `proxy-server`
   - **Start Command**: `npm start`
5. Deploy

### Option 3: Run on Your Own Server

If you have access to a server (especially on a military network):

```bash
# Install Node.js 20.19 or later
# Clone repository
git clone https://github.com/Nexus/semper-nexus.git
cd semper-nexus/proxy-server
npm install

# Run with PM2 for production
npm install -g pm2
pm2 start server.js --name usmc-proxy
pm2 startup
pm2 save

# Configure reverse proxy (nginx/apache) if needed
```

## Update Frontend to Use Proxy

After deploying, update `app.js` to use your proxy URL:

```javascript
// At the top of app.js, add:
const PROXY_URL = 'https://your-proxy-url.onrender.com';

// Update ALNAV fetch function:
async function fetchAlnavPage(url) {
  const year = url.match(/ALNAV-(\d{4})/)?.[1] || '2025';
  const proxyUrl = `${PROXY_URL}/api/alnav/${year}`;

  const response = await fetch(proxyUrl);
  const text = await response.text();

  const parser = new DOMParser();
  const doc = parser.parseFromString(text, 'text/html');
  return parseAlnavLinks(doc, url);
}

// Update SECNAV fetch function:
async function fetchSecnavPage(url) {
  const proxyUrl = `${PROXY_URL}/api/navy-directives`;

  const response = await fetch(proxyUrl);
  const text = await response.text();

  const parser = new DOMParser();
  const doc = parser.parseFromString(text, 'text/html');
  return parseSecnavLinks(doc, url);
}
```

## Security Notes

- The proxy only allows whitelisted Navy domains
- No sensitive data is logged
- Rate limiting should be added for production
- Consider adding authentication if deployed publicly

## Troubleshooting

### SSL Certificate Errors
Some Navy sites have SSL issues. The proxy disables SSL verification - this is acceptable for internal use but should be reviewed for production.

### Timeout Errors
Navy sites can be slow. The timeout is set to 30 seconds. Increase if needed:
```javascript
timeout: 60000 // 60 seconds
```

### Authentication Required
If Navy sites require CAC authentication, this proxy must be deployed on a military network with proper access.
