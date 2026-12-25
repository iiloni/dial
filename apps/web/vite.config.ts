import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import { tanstackRouter } from '@tanstack/router-plugin/vite';
import react from '@vitejs/plugin-react';
import { type ManifestOptions, VitePWA } from 'vite-plugin-pwa';
import { defineConfig } from 'vitest/config';
import { APP_NAMES, type WebBuild, webBuildSchema } from '../../packages/shared/src/releases.ts';
import { buildChannel } from '../../scripts/build-channel.ts';

const channel = buildChannel(process.env.DIAL_CHANNEL);
const webBuild = webBuildSchema.parse({ id: randomUUID() } satisfies WebBuild);

/** Where a channel's icons are in `public/` (`scripts/generate-brand-assets.ts`). */
const icons = channel === 'stable' ? '' : `/${channel}`;

const manifest = {
  name: APP_NAMES[channel],
  short_name: APP_NAMES[channel],
  description: 'Self-hosted companion for a home coffee bar that works offline.',
  // The light --brand and --background of styles.css (docs/branding.md).
  theme_color: '#853d1e',
  background_color: '#f6f3ed',
  display: 'standalone',
  id: '/',
  start_url: '/',
  icons: [
    { src: `${icons}/pwa-192x192.png`, sizes: '192x192', type: 'image/png' },
    { src: `${icons}/pwa-512x512.png`, sizes: '512x512', type: 'image/png' },
    {
      src: `${icons}/maskable-512x512.png`,
      sizes: '512x512',
      type: 'image/png',
      purpose: 'maskable',
    },
  ],
} satisfies Partial<ManifestOptions>;

/**
 * The largest file the service worker precaches. Workbox would leave out a larger one with only a
 * warning, and the app would not open offline, so `precache-limit` fails the build instead. Split
 * a chunk that grows past it rather than raising this.
 */
const PRECACHE_LIMIT = 2 * 1024 * 1024;

export default defineConfig(({ command }) => ({
  define: {
    'import.meta.env.DIAL_CHANNEL': JSON.stringify(channel),
    'import.meta.env.DIAL_VERSION': JSON.stringify(process.env.DIAL_VERSION ?? ''),
    'import.meta.env.DIAL_WEB_BUILD': JSON.stringify(String(command === 'build')),
    'import.meta.env.DIAL_BUILD_ID': JSON.stringify(webBuild.id),
  },
  plugins: [
    {
      name: 'web-build-metadata',
      generateBundle() {
        this.emitFile({ type: 'asset', fileName: 'build.json', source: JSON.stringify(webBuild) });
      },
    },
    {
      name: 'precache-limit',
      apply: 'build',
      generateBundle(_, bundle) {
        for (const [fileName, output] of Object.entries(bundle)) {
          const size = Buffer.byteLength(output.type === 'chunk' ? output.code : output.source);
          if (/\.(js|css|wasm)$/.test(fileName) && size > PRECACHE_LIMIT) {
            this.error(
              `${fileName} is ${size} bytes, over the ${PRECACHE_LIMIT} the app precaches.`,
            );
          }
        }
      },
    },
    {
      name: 'channel-icons',
      transformIndexHtml: (html) =>
        html.replace(
          /href="\/(favicon\.ico|favicon-mark\.svg|apple-touch-icon\.png)"/g,
          `href="${icons}/$1"`,
        ),
    },
    tanstackRouter({ target: 'react', autoCodeSplitting: true }),
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'prompt',
      // `lib/webUpdates.ts` registers it, so an app that bundles its files never does.
      injectRegister: false,
      strategies: 'injectManifest',
      srcDir: 'src',
      filename: 'sw.ts',
      manifest,
      injectManifest: {
        globPatterns: ['**/*.{js,css,html,svg,png,ico,woff2,wasm,webmanifest}'],
        // The icons of the other channels.
        globIgnores: ['preview', 'dev']
          .filter((folder) => folder !== channel)
          .map((folder) => `${folder}/**`),
        maximumFileSizeToCacheInBytes: PRECACHE_LIMIT,
      },
    }),
  ],
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  optimizeDeps: {
    // Scan the source on every start. The cache outlives the container in its volume, and
    // Vite trusts it while the lockfile is unchanged, so a branch that newly imports an
    // installed package is only caught as pages load: Vite then rebuilds the dependencies,
    // fails their pending requests (504 Outdated Optimize Dep) and reloads every page, and
    // one that misses the reload stays blank. A fresh scan finds them before any page does.
    force: true,
    // Its SQLite worker is a file next to it, found through `import.meta.url`; pre-bundling
    // would move the module away from it.
    exclude: ['@tanstack/browser-db-sqlite-persistence'],
  },
  server: {
    // Set by docker-compose.dev.yml so worktree stacks are reachable from the host
    // and over Tailscale.
    host: process.env.DIAL_DEV_HOST,
    allowedHosts: process.env.DIAL_DEV_ALLOWED_HOSTS?.split(','),
    proxy: {
      '/api': 'http://localhost:3000',
    },
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    // Builds jsdom once per worker instead of once per file, which was most of the run.
    // Each file still gets a fresh module graph and globals.
    pool: 'vmThreads',
    // Worktree stacks often run together; keep test workers within host memory.
    maxWorkers: 2,
  },
}));
