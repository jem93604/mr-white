/// <reference types="vitest/config" />
import { createHash } from 'node:crypto';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { defineConfig, type Plugin } from 'vitest/config';
import react from '@vitejs/plugin-react';

async function collectFiles(dir: string, prefix = ''): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      files.push(...(await collectFiles(path.join(dir, entry.name), rel)));
    } else if (entry.isFile() && rel !== 'sw.js') {
      files.push(rel);
    }
  }
  return files.sort();
}

/**
 * Generates dist/sw.js at the end of a production build so every emitted JS, CSS,
 * font, SVG, and icon asset is precached for offline PWA use on iOS/Android.
 */
function offlineServiceWorkerPlugin(): Plugin {
  let outDir = 'dist';
  return {
    name: 'offline-service-worker',
    apply: 'build',
    configResolved(config) {
      outDir = path.resolve(config.root, config.build.outDir);
    },
    async closeBundle() {
      const files = await collectFiles(outDir);
      const hash = createHash('sha256');
      for (const file of files) {
        hash.update(file);
        hash.update(await readFile(path.join(outDir, file)));
      }
      const cacheName = `mr-white-${hash.digest('hex').slice(0, 12)}`;
      const precacheUrls = ['./', ...files.map((file) => `./${file}`)];

      const swSource = `const CACHE_NAME = ${JSON.stringify(cacheName)};
const PRECACHE_URLS = ${JSON.stringify(precacheUrls, null, 2)};

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(PRECACHE_URLS))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Online traffic must never come from the offline precache.
  if (url.pathname.includes('/api/') || url.pathname.includes('/hubs/')) return;

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response.ok) {
            if (response.type === 'basic') {
              const copy = response.clone();
              caches
                .open(CACHE_NAME)
                .then((cache) => cache.put('./index.html', copy))
                .catch(() => {});
            }
            return response;
          }
          return caches.match('./index.html').then((cached) => cached || response);
        })
        .catch(() => caches.match('./index.html').then((cached) => cached || Response.error())),
    );
    return;
  }

  event.respondWith(
    caches.match(request, { ignoreSearch: true }).then((cached) => cached || fetch(request)),
  );
});
`;
      await writeFile(path.join(outDir, 'sw.js'), swSource, 'utf8');
    },
  };
}

// Local development forwards online traffic to the .NET server so the browser
// sees same-origin requests and no CORS setup is needed.
const devProxyTarget = process.env.VITE_DEV_PROXY_TARGET || 'http://localhost:5080';

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), offlineServiceWorkerPlugin()],
  // Relative asset paths so the static build also works from file:// or a sub-path.
  base: './',
  build: {
    outDir: 'dist',
    emptyOutDir: true,
  },
  server: {
    proxy: {
      '/api': {
        target: devProxyTarget,
        changeOrigin: true,
      },
      '/hubs': {
        target: devProxyTarget,
        changeOrigin: true,
        ws: true,
      },
    },
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
});
