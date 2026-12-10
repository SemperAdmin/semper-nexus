import path from 'node:path';
import { defineConfig } from 'vite';
import { viteStaticCopy } from 'vite-plugin-static-copy';

// GENAI_ENABLED: build-time switch for GunnyBot (GenAI.mil), a planned
// capability under RMF review. Off unless the environment variable is the
// literal string "true". Every deployed build (GitHub Pages, cloud.gov) runs
// with it unset.
//
// Off (default): lib/genai.js (the GenAI.mil client: key handling, loopback
// helper calls) and lib/gunnybot-ui.js (its UI) are not copied into dist/,
// and no <script> tag for them is written into index.html, so the built site
// holds no GenAI client code. app.js then shows only the "GunnyBot helper not
// yet available" notice. scripts/check-genai-strings.mjs proves it in CI.
// On: both files are copied and their script tags are injected before app.js.
const GENAI_ENABLED = process.env.GENAI_ENABLED === 'true';
const GENAI_FILES = new Set(['genai.js', 'gunnybot-ui.js']);
const GENAI_SCRIPT_TAGS = '<script src="lib/genai.js?v=1"></script>\n<script src="lib/gunnybot-ui.js?v=1"></script>\n';

// Local proxy-server/ for `npm run dev` only. Added to the dev server's page
// (CSP connect-src and a meta tag app.js reads), never to a build.
const DEV_PROXY_ORIGIN = 'http://localhost:3000';

function nexusPagePlugin() {
  let isDevServer = false;
  return {
    name: 'nexus-page',
    configResolved(config) {
      isDevServer = config.command === 'serve' && !config.isPreview;
    },
    transformIndexHtml: {
      order: 'pre',
      handler(html) {
        let out = html;
        if (GENAI_ENABLED) {
          if (!out.includes('<script src="app.js')) {
            throw new Error('nexus-page: app.js script tag not found; cannot place the GenAI scripts');
          }
          out = out.replace('<script src="app.js', `${GENAI_SCRIPT_TAGS}<script src="app.js`);
        }
        if (isDevServer) {
          out = out.replace(
            'https://usmc-directives-proxy.onrender.com;',
            `https://usmc-directives-proxy.onrender.com\n    ${DEV_PROXY_ORIGIN};`
          );
          out = out.replace('<title>', `<meta name="nexus-dev-proxy" content="${DEV_PROXY_ORIGIN}">\n<title>`);
        }
        return out;
      }
    }
  };
}

// static-copy transform: returning null leaves the file out of dist/.
function dropGenAiFiles(content, filename) {
  if (!GENAI_ENABLED && GENAI_FILES.has(path.basename(filename))) {
    return null;
  }
  return content;
}

export default defineConfig({
  // Base path for GitHub Pages deployment (repo name)
  base: '/semper-nexus/',
  root: '.',
  plugins: [
    nexusPagePlugin(),
    viteStaticCopy({
      targets: [
        // vite-plugin-static-copy v4 preserves the full source path under
        // dest; rename.stripBase / rename.name flatten each target back to
        // the layout index.html expects (lib/, vendor/, fonts/).
        // lib/genai.js and lib/gunnybot-ui.js only with GENAI_ENABLED=true.
        { src: 'lib/*', dest: 'lib', rename: { stripBase: 1 }, transform: dropGenAiFiles },
        { src: 'icons/*', dest: 'icons', rename: { stripBase: 1 } },
        { src: 'app.js', dest: '' },
        { src: 'pwa-init.js', dest: '' },
        { src: 'service-worker.js', dest: '' },
        { src: 'semper-tokens.css', dest: '' },
        // The GenAI.mil local helper (host-python/) is deliberately NOT copied
        // into dist/: it is not offered for download until this app has an
        // approval to operate. To re-enable, add the two host-python files
        // here with dest 'downloads', set HELPER_DOWNLOAD_ENABLED in
        // lib/genai.js, and build with GENAI_ENABLED=true.
        // test/genai-local-host.test.mjs guards both.
        // Files browsers and crawlers request at the site root (favicon, apple-touch icons, robots.txt).
        { src: 'site-root/*', dest: '.', rename: { stripBase: 1 } },
        // Self-hosted web-vitals and DOMPurify, sourced from node_modules so
        // package-lock.json stays the single source of truth. Copying from a
        // committed vendor/ directory instead would silently pin production to
        // a stale DOMPurify: a Dependabot security bump lands in node_modules
        // and never reaches the build.
        // A vendor/ copy IS also committed, but only so the app still works
        // when the repository root is served directly (local static servers,
        // a mis-deployed root): safe-html.js fails closed when
        // vendor/purify.min.js 404s, blanking every card and stat box behind
        // the red banner. Builds never read the committed copy - these
        // node_modules paths win. Refresh it after dependency bumps with:
        // npm run update-vendor
        { src: 'node_modules/web-vitals/dist/web-vitals.iife.js', dest: 'vendor', rename: { stripBase: 3 } },
        { src: 'node_modules/dompurify/dist/purify.min.js', dest: 'vendor', rename: { stripBase: 3 } },
        // Self-hosted fontsource fonts (Phase 1.3c - replaces jsdelivr CDN)
        { src: 'node_modules/@fontsource/bebas-neue/files/bebas-neue-latin-400-normal.woff2', dest: 'fonts', rename: { stripBase: 4 } },
        { src: 'node_modules/@fontsource/bebas-neue/files/bebas-neue-latin-400-normal.woff', dest: 'fonts', rename: { stripBase: 4 } },
        { src: 'node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2', dest: 'fonts', rename: { stripBase: 4 } },
        { src: 'node_modules/@fontsource-variable/inter/files/inter-latin-wght-italic.woff2', dest: 'fonts', rename: { stripBase: 4 } },
        { src: 'node_modules/@fontsource-variable/jetbrains-mono/files/jetbrains-mono-latin-wght-normal.woff2', dest: 'fonts', rename: { stripBase: 4 } }
      ]
    })
  ],
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    minify: 'terser',
    terserOptions: {
      compress: {
        drop_console: true,
        dead_code: true,
        unused: true
      },
      mangle: true
    },
    rollupOptions: {
      input: {
        main: './index.html'
      }
    },
    assetsInlineLimit: 4096,
    cssCodeSplit: true,
    sourcemap: false
  },
  server: {
    port: 8000,
    open: true,
    cors: true
  },
  preview: {
    port: 8080,
    open: true
  },
  optimizeDeps: {
    include: []
  }
});
